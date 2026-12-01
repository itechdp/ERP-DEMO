-- ============================================================
-- 99 · Job Work In: received by WEIGHT, pieces optional
-- ============================================================
-- Receive Material for Job Work: WEIGHT (KG) is required on every line; QTY (PCS) may be left blank when Cutting is one of the
-- processes (the customer sends bar by weight; the pieces are only known once it is cut — the Cutting entry records them).
--   · a blank quantity is stored as an ESTIMATE: weight ÷ the product's cut weight per piece (Ø, cutting length and the material's
--     density in Material Master), at least 1 — job_work.qty_estimated = true marks it. The job card waits at Cutting with that
--     estimate; the Cutting entry's OK + rejection replace it (as for every job-work Cutting).
--   · without Cutting (work starts at Forging / Trimming / Heat Treatment) the pieces are what is processed, so QTY stays required
--   · the customer's material is never added to, or taken from, our Raw Material Inventory (unchanged: start_stage skips the raw
--     stock for a batch on the customer's material). Cutting now records the KG of the customer's material it used
--     (stage params weightKg); Job Work → Party Inventory shows Received − Used / Dispatched = Balance per customer, material and size.
-- Job Work Out is not touched. Needs 26, 91. Safe to run twice.

alter table job_work add column if not exists qty_estimated boolean not null default false;

-- the cut weight of one piece of a product, in KG (null when the material has no density or the product no size / length)
create or replace function _product_piece_kg(p products) returns numeric
language sql stable set search_path = public as $$
  select case when coalesce(p.od, 0) > 0 and coalesce(p.cutting_length, 0) > 0 and coalesce(m.density, 0) > 0
              then (pi() / 4 * (p.od / 10.0) ^ 2 * (p.cutting_length / 10.0) * m.density / 1000)::numeric end
    from (select 1) one
    left join material_master m on lower(btrim(m.material)) = lower(btrim(p.material))
   limit 1
$$;

-- p_lines: [{ item_name, material, size_mm, product_id, received_qty (optional with Cutting), received_weight (required) }, …]
create or replace function receive_job_work(p_header jsonb, p_lines jsonb, p_ts timestamptz default now()) returns text[]
language plpgsql security definer set search_path = public as $$
declare
  l         jsonb;
  i         bigint;
  v_job     text;
  v_jobs    text[] := '{}';
  v_receipt text;
  v_wt      numeric;
  v_qty     numeric;
  v_est     boolean;
  v_cut     boolean := coalesce((p_header #>> '{processes,cutting}')::boolean, false);
  prod      products;
  v_piece   numeric;
begin
  perform _require_user();
  perform _require_write('job_work');
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one item.'; end if;
  for l, i in select value, ordinality from jsonb_array_elements(p_lines) with ordinality loop
    if btrim(coalesce(l ->> 'item_name', '')) = '' then raise exception 'Line %: enter the item (e.g. Round Bar).', i; end if;
    v_wt := nullif(l ->> 'received_weight', '')::numeric;
    if not coalesce(v_wt > 0, false) then
      raise exception 'Line %: enter the weight received (KG) — job-work material is kept in KG.', i;
    end if;
    v_qty := nullif(l ->> 'received_qty', '')::numeric;
    v_est := v_qty is null or v_qty = 0;
    if v_est then
      if not v_cut then
        raise exception 'Line %: enter the quantity (PCS) — without Cutting the pieces received are the pieces processed.', i;
      end if;
      select * into prod from products where id = l ->> 'product_id';
      if not found then raise exception 'Line %: choose the product it is made into.', i; end if;
      v_piece := _product_piece_kg(prod);
      if not coalesce(v_piece > 0, false) then
        raise exception 'Line %: enter the quantity (PCS) — % has no cut weight to estimate the pieces from (check its Ø, cutting length and the material''s density in Material Master).', i, prod.name;
      end if;
      v_qty := greatest(1, floor(v_wt / v_piece));
    end if;
    v_job := create_job_work(
      p_header || jsonb_build_object('product_id', l ->> 'product_id', 'received_qty', v_qty,
                                     'received_weight', v_wt, 'item_description', ''),
      p_ts);
    v_receipt := coalesce(v_receipt, v_job);
    update job_work
       set receipt_no    = v_receipt,
           item_name     = btrim(l ->> 'item_name'),
           material      = nullif(btrim(coalesce(l ->> 'material', '')), ''),
           size_mm       = nullif(l ->> 'size_mm', '')::numeric,
           qty_estimated = v_est
     where job_no = v_job;
    v_jobs := v_jobs || v_job;
  end loop;
  return v_jobs;
end $$;
revoke all on function receive_job_work(jsonb, jsonb, timestamptz) from public, anon;
grant execute on function receive_job_work(jsonb, jsonb, timestamptz) to authenticated;
revoke all on function _product_piece_kg(products) from public, anon;

-- the read model: qty_estimated is added at the END (a view can only grow at the end)
create or replace view v_job_work as
select w.job_no, w.challan_no, w.challan_date, w.item_description, w.received_qty, w.received_weight, w.material_source,
       w.do_cutting, w.do_forging, w.do_trimming, w.do_heat_treatment, w.qc_required, w.charge_basis, w.created_at,
       coalesce((select sum(f.qty) from finished_goods f where f.job_no = w.job_no), w.received_qty) as billable_qty,
       mask_num(w.rate, 'sales_rates')                                                              as rate,
       case when can_see_field('sales_rates') then w.process_rates end                              as process_rates,
       mask_num(case w.charge_basis
         when 'piece'   then round(coalesce((select sum(f.qty) from finished_goods f where f.job_no = w.job_no), w.received_qty) * coalesce(w.rate, 0), 2)
         when 'kg'      then round(coalesce(w.received_weight, 0) * coalesce(w.rate, 0), 2)
         when 'process' then round(coalesce((select sum(f.qty) from finished_goods f where f.job_no = w.job_no), w.received_qty) * (
                (case when w.do_cutting        then coalesce((w.process_rates ->> 'cutting')::numeric, 0)       else 0 end) +
                (case when w.do_forging        then coalesce((w.process_rates ->> 'forging')::numeric, 0)       else 0 end) +
                (case when w.do_trimming       then coalesce((w.process_rates ->> 'trimming')::numeric, 0)      else 0 end) +
                (case when w.do_heat_treatment then coalesce((w.process_rates ->> 'heatTreatment')::numeric, 0) else 0 end)), 2)
         end, 'sales_rates')                                                                        as amount,
       w.receipt_no, w.item_name, w.material, w.size_mm,
       w.qty_estimated
  from job_work w
 where is_active_user();
grant select on v_job_work to authenticated;
revoke all on v_job_work from anon;
