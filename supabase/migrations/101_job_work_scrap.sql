-- ============================================================
-- 101 · Job Work In: scrap / rejection returned to the customer, bag by bag
-- ============================================================
-- Needs 26 / 91 / 99 (job_work, v_job_work). Safe to run twice. Nothing already recorded is changed.
--
-- A job-work batch of the customer's material gives scrap that goes back with the parts — e.g. on a 1,500 KG order:
--   bag 1  End Piece               40 KG
--   bag 2  Turning Chips / Chhini  35 KG
--   bag 3  Rejection               25 KG      → total scrap 100 KG
-- Each bag is a row of job_work_scrap (heading typed freely or picked from the usual ones). The total is kept on the batch itself
-- (job_work.scrap_weight) for customer-return tracking. Scrap is weight only: it does not touch pieces, stock, Party Inventory, the job
-- card's stages or the quantity ledger.
--  · save_job_work_scrap('JOB-…', [{heading, weight}, …])  replaces the batch's scrap bags with these ([] clears them)
--  · v_job_work gains scrap_weight and scrap_bags ([{no, heading, weight}, …])

-- ------------------------------------------------------------ 1. storage
alter table job_work add column if not exists scrap_weight numeric(12, 3) not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'job_work_scrap_weight_ok') then
    alter table job_work add constraint job_work_scrap_weight_ok check (scrap_weight >= 0);
  end if;
end $$;

create table if not exists job_work_scrap (
  job_no     text not null references job_work (job_no) on delete cascade,
  bag_no     int  not null check (bag_no > 0),
  heading    text not null check (btrim(heading) <> '' and length(heading) <= 80),
  weight     numeric(12, 3) not null check (weight > 0),
  created_at timestamptz not null default now(),
  primary key (job_no, bag_no)
);
alter table job_work_scrap enable row level security;
revoke all on job_work_scrap from anon, authenticated;   -- read through v_job_work, written through save_job_work_scrap

-- ------------------------------------------------------------ 2. the read model (as 99, plus the scrap at the end)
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
       w.qty_estimated,
       w.scrap_weight,
       coalesce((select jsonb_agg(jsonb_build_object('no', s.bag_no, 'heading', s.heading, 'weight', s.weight) order by s.bag_no)
                   from job_work_scrap s where s.job_no = w.job_no), '[]'::jsonb)                   as scrap_bags
  from job_work w
 where is_active_user();
grant select on v_job_work to authenticated;
revoke all on v_job_work from anon;

-- ------------------------------------------------------------ 3. save the scrap bags of one batch
create or replace function save_job_work_scrap(p_job_no text, p_bags jsonb, p_ts timestamptz default now()) returns numeric
language plpgsql security definer set search_path = public as $$
declare
  v_ts    timestamptz := coalesce(p_ts, now());
  w       job_work;
  b       jsonb;
  i       int := 0;
  v_head  text;
  v_wt    numeric;
  v_rows  jsonb := '[]'::jsonb;
  v_total numeric := 0;
begin
  perform _require_user();
  perform _require_write('job_work');
  select * into w from job_work where job_no = p_job_no for update;
  if not found then raise exception 'Job-work batch % was not found.', p_job_no; end if;
  if p_bags is null then p_bags := '[]'::jsonb; end if;
  if jsonb_typeof(p_bags) <> 'array' then raise exception 'Scrap bags must be a list.'; end if;

  for b in select * from jsonb_array_elements(p_bags) loop
    i := i + 1;
    v_head := btrim(coalesce(b ->> 'heading', ''));
    if v_head = '' then raise exception 'Scrap bag %: enter the heading (e.g. End Piece, Rejection).', i; end if;
    if length(v_head) > 80 then raise exception 'Scrap bag %: the heading is too long (80 characters at most).', i; end if;
    begin
      v_wt := round((b ->> 'weight')::numeric, 3);
    exception when others then
      raise exception 'Scrap bag %: the weight must be a number.', i;
    end;
    if v_wt is null or v_wt <= 0 then raise exception 'Scrap bag %: the weight must be more than 0 KG.', i; end if;
    v_rows  := v_rows || jsonb_build_object('no', i, 'heading', v_head, 'weight', v_wt);
    v_total := v_total + v_wt;
  end loop;

  delete from job_work_scrap where job_no = w.job_no;
  insert into job_work_scrap (job_no, bag_no, heading, weight, created_at)
  select w.job_no, (x ->> 'no')::int, x ->> 'heading', (x ->> 'weight')::numeric, v_ts from jsonb_array_elements(v_rows) x;
  update job_work set scrap_weight = round(v_total, 3) where job_no = w.job_no;

  -- only a real change goes in the activity feed
  if v_total <> w.scrap_weight or i > 0 then
    perform _log(v_ts, 'job',
      case when i = 0 then format('%s scrap / rejection cleared', w.job_no)
           else format('%s scrap / rejection — %s bag%s, %s KG in total', w.job_no, i, case when i = 1 then '' else 's' end, trim_scale(round(v_total, 3))) end,
      w.job_no);
  end if;
  return round(v_total, 3);
end $$;
revoke all on function save_job_work_scrap(text, jsonb, timestamptz) from public, anon;
grant execute on function save_job_work_scrap(text, jsonb, timestamptz) to authenticated;
