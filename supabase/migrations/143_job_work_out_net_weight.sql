-- ============================================================
-- 143 · Job Work Out: the net-weight formula (as Dispatch) on each bag / carton / box
-- ============================================================
-- Until now a pack's "Weight (KG)" was typed straight in — whatever it really held. Now, like Dispatch's crates: type the GROSS weight
-- (the pack on the scale, with its bag/crate) and, if the empty bag/crate was weighed on its own, its weight too (the "tare"); the NET
-- weight — what is used everywhere a pack's weight is used (totals, the challan) — is worked out as Gross − Tare.
-- A pack with no gross typed keeps working the old way: its "Weight (KG)" is taken as the net directly (tare 0, gross left blank).
--   · job_work_out_packs.gross_weight / tare_weight   new columns; weight_kg stays the NET weight, unchanged meaning
--   · _jwo_pack(p)   one pack of the payload → net weight, with the gross / tare checked (tare not more than gross, neither negative)
-- Needs 103. Safe to run twice.

alter table job_work_out_packs add column if not exists gross_weight numeric(12, 3);
alter table job_work_out_packs add column if not exists tare_weight  numeric(12, 3) not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'job_work_out_packs_tare_ok') then
    alter table job_work_out_packs add constraint job_work_out_packs_tare_ok
      check (tare_weight >= 0 and (gross_weight is null or gross_weight >= tare_weight));
  end if;
end $$;

create or replace function _jwo_pack(p jsonb) returns jsonb
language plpgsql immutable as $$
declare
  v_type  text  := coalesce(nullif(btrim(p ->> 'pack_type'), ''), 'Bag');
  v_gross numeric;
  v_tare  numeric;
  v_net   numeric;
begin
  begin
    v_gross := nullif(p ->> 'gross_weight', '')::numeric;
    v_tare  := coalesce(nullif(p ->> 'tare_weight', '')::numeric, 0);
  exception when others then
    raise exception '%: the gross and the crate / bag weight must be numbers.', v_type;
  end;
  if v_tare < 0 then raise exception '%: the crate / bag weight cannot be negative.', v_type; end if;
  if v_gross is not null then
    if v_gross < 0 then raise exception '%: the gross weight cannot be negative.', v_type; end if;
    if v_tare > v_gross then raise exception '%: the crate / bag weight (% KG) is more than the gross weight (% KG).', v_type, trim_scale(v_tare), trim_scale(v_gross); end if;
    v_net := round(v_gross - v_tare, 3);
  else
    -- no gross typed: the form's own weight is taken as the net directly, as before
    v_net := nullif(p ->> 'weight_kg', '')::numeric;
    v_tare := 0;
  end if;
  return jsonb_build_object('pack_no', nullif(p ->> 'pack_no', '')::int, 'pack_type', v_type, 'weight_kg', v_net, 'gross_weight', v_gross, 'tare_weight', v_tare);
end $$;
revoke all on function _jwo_pack(jsonb) from public, anon, authenticated;

-- save (new / edit): as 102 + 103, the packs section now goes through _jwo_pack
create or replace function save_job_work_out(p_id bigint, p_payload jsonb, p_user text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_id     bigint := p_id;
  v_no     text   := btrim(coalesce(p_payload ->> 'out_no', ''));
  v_dc     text   := btrim(coalesce(p_payload ->> 'challan_no', ''));
  v_party  boolean := can_see_field('party_names');
  v_cost   boolean := can_see_field('purchase_rates');
  v_due    date    := nullif(p_payload ->> 'due_date', '')::date;
  v_date   date    := coalesce(nullif(p_payload ->> 'out_date', '')::date, current_date);
  v_items  jsonb;
  v_packs  jsonb;
  v_n      int;
  v_total  numeric;
  v_uoms   int;
  v_item   text;
  v_uom    text;
  v_crates int    := _jwo_count(p_payload ->> 'crates_sent', 'Plastic crates sent');
  v_boxes  int    := _jwo_count(p_payload ->> 'boxes_sent', 'Packing boxes sent');
  old      job_work_out;
  v_prev   jsonb;
begin
  perform _require_user();
  perform _require_write('job_work_out');
  if btrim(coalesce(p_payload ->> 'vendor', '')) = '' then raise exception 'Enter who the work is given to.'; end if;
  if v_due is not null and v_due < v_date then raise exception 'The due date cannot be before the date the work was given.'; end if;
  v_items := _jwo_items(p_payload);
  select coalesce(jsonb_agg(_jwo_pack(p)), '[]'::jsonb) into v_packs from jsonb_array_elements(coalesce(p_payload -> 'packs', '[]'::jsonb)) p;

  -- the summary kept on the entry: first item (+ how many more), the total, one unit or MIXED
  v_n := jsonb_array_length(v_items);
  select sum((x ->> 'qty')::numeric), count(distinct x ->> 'uom') into v_total, v_uoms from jsonb_array_elements(v_items) x;
  v_item := (v_items -> 0 ->> 'item') || case when v_n > 1 then format(' + %s more', v_n - 1) else '' end;
  v_uom  := case when v_uoms = 1 then v_items -> 0 ->> 'uom' else 'MIXED' end;

  if v_id is not null then
    select * into old from job_work_out where id = v_id for update;
    if not found then raise exception 'That entry no longer exists.'; end if;
    if v_crates < old.crates_returned then raise exception 'Crates sent (%) cannot be less than the % already returned.', v_crates, old.crates_returned; end if;
    if v_boxes < old.boxes_returned then raise exception 'Boxes sent (%) cannot be less than the % already returned.', v_boxes, old.boxes_returned; end if;
  end if;

  -- entry number (as 57)
  if v_no = '' then
    perform pg_advisory_xact_lock(hashtext('job_work_out_no'));
    select format('JWO-%s-%s', extract(year from current_date)::int, lpad((coalesce(max(substr(out_no, length(format('JWO-%s-', extract(year from current_date)::int)) + 1)::int), 0) + 1)::text, 4, '0'))
      into v_no from job_work_out where out_no ~ ('^JWO-' || extract(year from current_date)::int || '-[0-9]+$');
  end if;
  if exists (select 1 from job_work_out where lower(out_no) = lower(v_no) and id is distinct from p_id) then
    raise exception 'The number % already exists. Use a different number.', v_no;
  end if;

  -- Delivery Challan number: its own series on a new entry left blank; a number another entry has is refused
  -- (an older entry keeps whatever it had, even if two old entries share it, as long as it is not changed)
  if v_dc = '' and v_id is null then
    perform pg_advisory_xact_lock(hashtext('job_work_out_dc_no'));
    v_dc := _next_jwo_dc_no(extract(year from v_date)::int);
  end if;
  if v_dc <> '' and (v_id is null or lower(v_dc) <> lower(old.challan_no))
     and exists (select 1 from job_work_out where lower(challan_no) = lower(v_dc) and id is distinct from v_id) then
    raise exception 'Delivery Challan No. % is already used on another entry. Use a different number.', v_dc;
  end if;

  if v_id is null then
    insert into job_work_out (out_no, out_date, vendor, contact, phone, job_no, item, process, qty, uom, challan_no, due_date, remind_days, charges, remarks, created_by,
                              crates_sent, boxes_sent)
    values (v_no, v_date, btrim(p_payload ->> 'vendor'), btrim(coalesce(p_payload ->> 'contact', '')), btrim(coalesce(p_payload ->> 'phone', '')),
            nullif(btrim(coalesce(p_payload ->> 'job_no', '')), ''), v_item, btrim(coalesce(p_payload ->> 'process', '')), v_total, v_uom, v_dc, v_due,
            coalesce(nullif(p_payload ->> 'remind_days', '')::int, 2), case when v_cost then nullif(p_payload ->> 'charges', '')::numeric end,
            btrim(coalesce(p_payload ->> 'remarks', '')), coalesce(p_user, ''), v_crates, v_boxes)
    returning id into v_id;
  else
    update job_work_out set
           out_no = v_no, out_date = v_date, vendor = case when v_party then btrim(p_payload ->> 'vendor') else vendor end,
           contact = btrim(coalesce(p_payload ->> 'contact', '')), phone = btrim(coalesce(p_payload ->> 'phone', '')),
           -- the job card link is no longer on the form: an entry that had one keeps it unless the app sends another
           job_no = case when p_payload ? 'job_no' then nullif(btrim(coalesce(p_payload ->> 'job_no', '')), '') else job_no end,
           item = v_item, process = btrim(coalesce(p_payload ->> 'process', '')), qty = v_total, uom = v_uom, challan_no = v_dc, due_date = v_due,
           remind_days = coalesce(nullif(p_payload ->> 'remind_days', '')::int, 2),
           charges = case when v_cost then nullif(p_payload ->> 'charges', '')::numeric else charges end,
           remarks = btrim(coalesce(p_payload ->> 'remarks', '')),
           crates_sent = v_crates, boxes_sent = v_boxes, updated_at = now()
     where id = v_id;
  end if;

  -- the items: replaced by the ones on the form; what came back is kept for an item still on the same line with the same name
  select coalesce(jsonb_agg(jsonb_build_object('line', line_no, 'item', item, 'received_qty', received_qty)), '[]'::jsonb)
    into v_prev from job_work_out_items where out_id = v_id;
  delete from job_work_out_items where out_id = v_id;
  insert into job_work_out_items (out_id, line_no, item, qty, uom, pack_no, weight_kg, received_qty)
  select v_id, (x ->> 'line')::int, x ->> 'item', (x ->> 'qty')::numeric, x ->> 'uom', nullif(x ->> 'pack_no', '')::int, nullif(x ->> 'weight_kg', '')::numeric,
         (select (p ->> 'received_qty')::numeric from jsonb_array_elements(v_prev) p
           where (p ->> 'line')::int = (x ->> 'line')::int and lower(p ->> 'item') = lower(x ->> 'item'))
    from jsonb_array_elements(v_items) x;

  delete from job_work_out_packs where out_id = v_id;
  insert into job_work_out_packs (out_id, pack_no, pack_type, weight_kg, gross_weight, tare_weight)
  select v_id, (x ->> 'pack_no')::int, x ->> 'pack_type', nullif(x ->> 'weight_kg', '')::numeric, nullif(x ->> 'gross_weight', '')::numeric, coalesce(nullif(x ->> 'tare_weight', '')::numeric, 0)
    from jsonb_array_elements(v_packs) x;

  update job_work_out set received_qty = case when status = 'Received' then (select sum(coalesce(received_qty, qty)) from job_work_out_items where out_id = v_id) end
   where id = v_id;
  return v_id;
end $$;
revoke all on function save_job_work_out(bigint, jsonb, text) from public, anon;
grant execute on function save_job_work_out(bigint, jsonb, text) to authenticated;

-- the read model: gross and tare alongside the net weight
create or replace view v_job_work_out as
select id, out_no, out_date, mask_text(vendor, 'party_names') as vendor, contact, phone, job_no, item, process, qty, uom, challan_no, due_date, remind_days,
       mask_num(charges, 'purchase_rates') as charges, status, received_on, received_qty, remarks, created_by, created_at, updated_at,
       crates_sent, boxes_sent, crates_returned, boxes_returned, party_return_challan,
       coalesce((select jsonb_agg(jsonb_build_object('line', i.line_no, 'item', i.item, 'qty', i.qty, 'uom', i.uom, 'received_qty', i.received_qty,
                                                     'pack_no', i.pack_no, 'weight_kg', i.weight_kg) order by i.line_no)
                   from job_work_out_items i where i.out_id = j.id), '[]'::jsonb) as items,
       coalesce((select jsonb_agg(jsonb_build_object('pack_no', k.pack_no, 'pack_type', k.pack_type, 'weight_kg', k.weight_kg,
                                                     'gross_weight', k.gross_weight, 'tare_weight', k.tare_weight) order by k.pack_no)
                   from job_work_out_packs k where k.out_id = j.id), '[]'::jsonb) as packs
  from job_work_out j where is_active_user();
grant select on v_job_work_out to authenticated;
revoke all on v_job_work_out from anon;
