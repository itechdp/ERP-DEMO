-- ============================================================
-- 94 · Raw Inventory counted by WEIGHT · stock taken when the job card is made · Rack / Floor on a lot
-- ============================================================
-- Needs 87 and 93 (run 93 first). Runs as ONE transaction: if any step fails, nothing is changed. Safe to run twice.
-- Existing lots, job cards and history are kept as they are.
--
-- 1. RAW MATERIAL INWARD. Total Weight (KG) is the stock figure and is required. Quantity (bars / pieces) is optional — a lot can be
--    received by weight only (0 bars). A lot's status (Available / Low Stock / Consumed) now follows its weight left.
--    Incoming QC rejects by weight (the rejected KG leaves the usable stock, also for a lot without a bar count).
-- 2. RACK and FLOOR / STEP on a lot (optional: Rack 1–3, Floor 1–3), set on the inward and changeable later (set_lot_location).
-- 3. NEW JOB CARD takes its raw material straight away (create_job_with_stock):
--      · the job's Total Weight (KG) is taken from the lots' weight left, oldest lot first (500 KG − 50 KG = 450 KG left)
--      · ONLY the Round Bars Consumed typed on the job card are taken from the bar count (100 bars − 20 = 80 bars left);
--        the Quantity to Cut never uses up bars and is not limited by the bar count
--      · the only stock check is the weight: refused only when the job needs more KG than is in stock
--    At CUTTING the bars / weight entered are compared with what the job card already took: the difference is taken from stock or given
--    back (nothing is taken twice). Job cards made before this change still take their stock at Cutting, as before.
--    Deleting the job card (or rolling Cutting back, 93) gives the bars and KG back.
-- Job Work on the customer's material is untouched: it never uses Raw Inventory.

begin;

-- Patches one line (or a few) inside an existing function. Spaces / line breaks / indentation in the function's text do not have to
-- match exactly (a function saved through the SQL editor may be laid out differently). p_required = false: skip quietly if not found.
create or replace function _patch_fn_94(p_name text, p_from text, p_to text, p_required boolean default true) returns void
language plpgsql as $$
declare
  r     record;
  d     text;
  v_re  text;
  v_hit boolean := false;
begin
  -- p_from as a pattern: regex characters escaped, every run of whitespace matches any run of whitespace
  v_re := regexp_replace(btrim(p_from), '([.^$*+?()\[\]{}|\\])', '\\\1', 'g');
  v_re := regexp_replace(v_re, '\s+', '\\s+', 'g');
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = p_name loop
    d := pg_get_functiondef(r.oid);
    if position(btrim(p_to) in d) > 0 then v_hit := true; continue; end if;     -- already patched
    if d !~ v_re then continue; end if;
    execute regexp_replace(d, v_re, replace(btrim(p_to), '\', '\\'));
    v_hit := true;
  end loop;
  if not v_hit and p_required then
    raise exception 'Could not patch function % — this text was not found in it: %', p_name, left(regexp_replace(btrim(p_from), '\s+', ' ', 'g'), 120);
  end if;
end $$;

-- ============================================================ 1. lots: bars optional, rack / floor
alter table raw_material_lots drop constraint if exists raw_material_lots_inward_qty_check;
do $$ begin
  alter table raw_material_lots add constraint lot_inward_qty_ok check (inward_qty >= 0);
exception when duplicate_object then null; end $$;
alter table raw_material_lots add column if not exists rack  text;
alter table raw_material_lots add column if not exists floor text;

-- the weight left follows the lot: a corrected inward weight moves it by the same KG; bars moved by a stock adjustment / QC block move
-- it by bars × KG per bar (only for a lot that has a bar count). Correcting the bar count of the receipt itself does not move the weight.
create or replace function _lot_weight_follow() returns trigger
language plpgsql as $$
declare
  v_bars int;
  v_d    numeric := 0;
begin
  if tg_op = 'INSERT' then
    if new.available_weight is null then new.available_weight := new.inward_weight; end if;
    return new;
  end if;
  if coalesce(current_setting('app.lot_weight_explicit', true), '') = 'on' then return new; end if;   -- issues / returns set it themselves
  if new.available_weight is distinct from old.available_weight then return new; end if;               -- set on purpose
  if new.inward_weight is distinct from old.inward_weight then v_d := new.inward_weight - old.inward_weight; end if;
  v_bars := (new.available_qty - old.available_qty) - (new.inward_qty - old.inward_qty);              -- bars that really moved
  if v_bars <> 0 and new.inward_qty > 0 then v_d := v_d + v_bars * (new.inward_weight / new.inward_qty); end if;
  if v_d <> 0 then
    new.available_weight := least(new.inward_weight, greatest(0, round(coalesce(old.available_weight, old.inward_weight) + v_d, 3)));
  end if;
  return new;
end $$;

-- ============================================================ 2. inward: quantity optional, weight checked against what is used
select _patch_fn_94('add_inward',
  $f$v_qty := _assert_qty(p_qty, 'Quantity');$f$,
  $f$v_qty := _assert_qty(coalesce(p_qty, 0), 'Quantity', true);           -- bars / pieces are optional (94): the weight is the stock$f$);
select _patch_fn_94('add_inward',
  $f$format('%s PCS %s (OD %smm) received — lot %s%s',
                v_qty, btrim(p_material), trim_scale(p_od), v_id,$f$,
  $f$format('%s KG%s %s (OD %smm) received — lot %s%s',
                trim_scale(v_wt), case when v_qty > 0 then format(' (%s PCS)', v_qty) else '' end, btrim(p_material), trim_scale(p_od), v_id,$f$, false);  -- only the wording of the activity line

select _patch_fn_94('update_inward',
  $f$v_qty := _assert_qty(p_qty, 'Quantity');$f$,
  $f$v_qty := _assert_qty(coalesce(p_qty, 0), 'Quantity', true);           -- bars / pieces are optional (94): the weight is the stock$f$);
select _patch_fn_94('update_inward',
  $f$v_wt := round(p_weight, 3);$f$,
  $f$v_wt := round(p_weight, 3);
  if v_wt < lot.inward_weight - coalesce(lot.available_weight, lot.inward_weight) - 0.0005 then
    raise exception 'Weight cannot be below % KG — that much of lot % is already used or rejected.', trim_scale(round(lot.inward_weight - coalesce(lot.available_weight, lot.inward_weight), 3)), p_lot_id;
  end if;$f$);

-- incoming QC: the rejected KG leaves the usable stock (exactly, also for a lot without a bar count)
select _patch_fn_94('set_lot_qc',
  $f$  if v_avail < 0 then$f$,
  $f$  if coalesce(lot.available_weight, lot.inward_weight) + coalesce(lot.rejected_weight, 0) - coalesce(v_rej, 0) < -0.0005 then
    raise exception 'Production has already taken % KG of lot %, so no more than % KG can be marked rejected.',
      trim_scale(round(lot.inward_weight - coalesce(lot.available_weight, lot.inward_weight) - coalesce(lot.rejected_weight, 0), 3)), p_lot_id,
      trim_scale(round(coalesce(lot.available_weight, lot.inward_weight) + coalesce(lot.rejected_weight, 0), 3));
  end if;
  if v_avail < 0 then$f$);
select _patch_fn_94('set_lot_qc',
  $f$blocked_qty = v_block, available_qty = v_avail,$f$,
  $f$blocked_qty = v_block, available_qty = v_avail,
      available_weight = greatest(0, round(coalesce(lot.available_weight, lot.inward_weight) + coalesce(lot.rejected_weight, 0) - coalesce(v_rej, 0), 3)),$f$);

-- stock adjustments work on bars; a lot received by weight only has none to adjust
select _patch_fn_94('adjust_raw_stock',
  $f$  -- the weight follows the pieces$f$,
  $f$  if lot.inward_qty = 0 then raise exception 'Lot % is counted by weight only (no bars), so its bars cannot be adjusted.', p_lot_id; end if;
  -- the weight follows the pieces$f$);

-- rack / floor of a lot (changeable any time, also after it is used)
create or replace function set_lot_location(p_lot_id text, p_rack text, p_floor text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_user();
  perform _require_write('raw_inventory');
  update raw_material_lots set rack = nullif(btrim(coalesce(p_rack, '')), ''), floor = nullif(btrim(coalesce(p_floor, '')), '') where id = p_lot_id;
  if not found then raise exception 'Lot % does not exist.', p_lot_id; end if;
end $$;
revoke all on function set_lot_location(text, text, text) from public, anon;
grant execute on function set_lot_location(text, text, text) to authenticated;

-- ============================================================ 3. views: status by weight, rack / floor (added at the end)
create or replace view v_lots as
select l.id, l.material, l.material_type, l.od, l.inward_date, case when (select column_visible('raw.heat_no')) then l.heat_no end as heat_no, l.inward_qty, l.inward_weight, l.available_qty,
       l.unit, l.created_at,
       l.material || '|' || trim_scale(l.od)::text                                as material_key,
       coalesce(l.available_weight, l.inward_weight)::numeric                     as available_weight,
       case when l.qc_status = 'Rejected' or (l.inward_qty > 0 and l.available_qty = 0 and l.blocked_qty > 0 and l.blocked_qty >= l.inward_qty) then 'Rejected'
            when coalesce(l.available_weight, l.inward_weight) <= 0.0005         then 'Consumed'
            when coalesce(l.available_weight, l.inward_weight) < l.inward_weight * 0.2 then 'Low Stock'
            else 'Available' end                                                    as status,
       mask_text(l.supplier, 'party_names')      as supplier,
       mask_text(l.invoice_no, 'invoices')       as invoice_no,
       mask_num(l.purchase_rate, 'purchase_rates')  as purchase_rate,
       mask_num(round(coalesce(l.available_weight, l.inward_weight) * l.purchase_rate, 2), 'purchase_rates') as stock_value,
       l.blocked_qty, l.qc_status, l.accepted_weight, l.rejected_weight, l.po_id, l.po_item_id,
       (select po.po_no from purchase_orders po where po.id = l.po_id) as po_no,
       l.rack, l.floor
  from raw_material_lots l
 where is_active_user();
grant select on v_lots to authenticated;
revoke all on v_lots from anon;

create or replace view v_raw_stock as
select l.material, l.od,
       l.material || '|' || trim_scale(l.od)::text                              as material_key,
       count(*) filter (where coalesce(l.available_weight, l.inward_weight) > 0) as open_lots,
       sum(l.inward_qty)::int                                                   as inward_qty,
       sum(l.available_qty)::int                                                as available_qty,
       round(sum(coalesce(l.available_weight, l.inward_weight)), 3)             as available_weight
  from raw_material_lots l
 where is_active_user()
 group by l.material, l.od;

-- the management summary values raw stock by its weight left
do $$
declare d text;
begin
  d := pg_get_viewdef('v_management_summary'::regclass, false);
  if position('l.available_qty::numeric * (l.inward_weight / l.inward_qty::numeric)' in d) > 0 then
    execute 'create or replace view v_management_summary as ' || replace(d, 'l.available_qty::numeric * (l.inward_weight / l.inward_qty::numeric)', 'COALESCE(l.available_weight, l.inward_weight)');
  end if;
end $$;

-- ============================================================ 4. taking stock for a job card
-- bars held back by job cards waiting at Cutting that have NOT taken their stock yet (older job cards; new ones take it at once)
create or replace function _reserved_raw(p_material text, p_od numeric) returns int
language sql stable as $$
  select coalesce(sum(case when r.params ? 'barsPlanned' then coalesce(nullif(r.params ->> 'barsPlanned', '')::int, 0) else r.input_qty end), 0)::int
    from stage_records r join jobs j on j.job_no = r.job_no
   where r.stage = 'cutting' and r.status = 'Pending' and j.material = p_material and j.od = p_od
     and not exists (select 1 from job_work w where w.job_no = j.job_no and w.material_source = 'customer')
     and not exists (select 1 from job_material_issues i where i.job_no = j.job_no)
$$;

-- gives bars / KG of a job back to their lots, newest issue first
create or replace function _return_raw(p_job_no text, p_bars int, p_weight numeric, p_ts timestamptz) returns void
language plpgsql as $$
declare
  i      job_material_issues;
  v_b    int := greatest(coalesce(p_bars, 0), 0);
  v_w    numeric := greatest(coalesce(p_weight, 0), 0);
  v_tb   int;
  v_tw   numeric(12, 3);
begin
  perform set_config('app.lot_weight_explicit', 'on', true);
  for i in select * from job_material_issues where job_no = p_job_no order by id desc for update loop
    exit when v_b = 0 and v_w <= 0.0005;
    v_tb := least(i.qty, v_b);
    v_tw := least(i.weight, v_w);
    continue when v_tb = 0 and v_tw <= 0;
    update raw_material_lots set available_qty = available_qty + v_tb, available_weight = coalesce(available_weight, 0) + v_tw where id = i.lot_id;
    if i.qty - v_tb = 0 and i.weight - v_tw <= 0 then delete from job_material_issues where id = i.id;
    else update job_material_issues set qty = qty - v_tb, weight = weight - v_tw where id = i.id; end if;
    perform _ledger_entry(p_ts, p_job_no, 'Cutting', 'Raw Inventory', v_tb, 0,
      format('Returned to lot %s: %s bars / pieces, %s KG', i.lot_id, v_tb, trim_scale(v_tw)), 'reversal');
    v_b := v_b - v_tb;
    v_w := v_w - v_tw;
  end loop;
  perform set_config('app.lot_weight_explicit', 'off', true);
end $$;

-- brings what a job has taken from raw stock to exactly p_bars / p_weight (NULL = leave as it is): takes more (oldest lot first) or
-- gives back. A job that has taken nothing yet is issued as before (p_default_bars when no bar count is sent, the old rule).
create or replace function _cutting_take(p_job jobs, p_bars int, p_weight numeric, p_default_bars int, p_ts timestamptz) returns void
language plpgsql as $$
declare
  v_b  int;
  v_w  numeric;
  v_db int;
  v_dw numeric;
begin
  if not exists (select 1 from job_material_issues where job_no = p_job.job_no) then
    perform _issue_raw(p_job, coalesce(p_bars, p_default_bars), p_weight, p_ts);
    return;
  end if;
  select coalesce(sum(qty), 0), coalesce(sum(weight), 0) into v_b, v_w from job_material_issues where job_no = p_job.job_no;
  v_db := coalesce(p_bars, v_b) - v_b;
  v_dw := round(coalesce(p_weight, v_w) - v_w, 3);
  if v_db > 0 or v_dw > 0 then perform _issue_raw(p_job, greatest(v_db, 0), greatest(v_dw, 0), p_ts); end if;
  if v_db < 0 or v_dw < 0 then perform _return_raw(p_job.job_no, greatest(-v_db, 0), greatest(-v_dw, 0), p_ts); end if;
end $$;

-- Cutting compares what is entered with what the job card already took
select _patch_fn_94('start_stage',
  $f$perform _issue_raw(j, coalesce(nullif(p_params ->> 'barsConsumed', '')::int, v_qty), nullif(p_params ->> 'weightKg', '')::numeric, v_ts);$f$,
  $f$perform _cutting_take(j, nullif(p_params ->> 'barsConsumed', '')::int, nullif(p_params ->> 'weightKg', '')::numeric, v_qty, v_ts);$f$);

-- New Job Card: make the job card and take its raw material, in one go
create or replace function create_job_with_stock(
  p_product_id     text,
  p_planned_qty    int,
  p_material       text,
  p_od             numeric,
  p_weight         numeric,                     -- Total Weight (KG) this job takes from Raw Inventory
  p_bars           int     default 0,           -- Round Bars Consumed (only these come off the bar count)
  p_cutting_length numeric default null,
  p_customer       text    default null,
  p_due_date       date    default null,
  p_priority       job_priority default 'Normal',
  p_piece_weight_g numeric default null,
  p_die_no         text    default null,
  p_machine_no     text    default null,
  p_ts             timestamptz default now()
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_ts    timestamptz := coalesce(p_ts, now());
  v_job   text;
  j       jobs;
  v_w     numeric;
  v_bars  int := coalesce(p_bars, 0);
  v_avail numeric;
begin
  v_job := create_job(p_product_id, p_planned_qty, p_material, p_od, p_cutting_length, p_customer, p_due_date, p_priority,
                      p_piece_weight_g, p_die_no, p_machine_no, v_ts);
  -- a product that starts after Cutting takes parts from our parts stock instead (create_job already did that)
  if not exists (select 1 from stage_records where job_no = v_job and stage = 'cutting' and status = 'Pending') then return v_job; end if;

  v_w := round(coalesce(p_weight, 0), 3);
  if v_w <= 0 then raise exception 'Enter the total weight (KG) this job card takes from Raw Inventory.'; end if;
  if v_bars < 0 then raise exception 'Round bars consumed cannot be negative.'; end if;
  select coalesce(sum(coalesce(available_weight, inward_weight)), 0) into v_avail from raw_material_lots where material = p_material and od = p_od;
  if v_w > v_avail + 0.0005 then
    raise exception 'Only % KG of % Ø%mm is in Raw Inventory — this job card needs % KG.', trim_scale(round(v_avail, 3)), p_material, trim_scale(p_od), trim_scale(v_w);
  end if;

  select * into j from jobs where job_no = v_job;
  perform _issue_raw(j, v_bars, v_w, v_ts);           -- KG and bars, each oldest lot first; bars are checked against the bar count
  update stage_records set params = params || jsonb_build_object('barsPlanned', v_bars, 'weightPlanned', v_w)
   where job_no = v_job and stage = 'cutting';
  perform _log(v_ts, 'job', format('%s took %s KG and %s bars of %s Ø%smm from Raw Inventory', v_job, trim_scale(v_w), v_bars, p_material, trim_scale(p_od)), v_job);
  return v_job;
end $$;
revoke all on function create_job_with_stock(text, int, text, numeric, numeric, int, numeric, text, date, job_priority, numeric, text, text, timestamptz) from public, anon;
grant execute on function create_job_with_stock(text, int, text, numeric, numeric, int, numeric, text, date, job_priority, numeric, text, text, timestamptz) to authenticated;
revoke all on function _cutting_take(jobs, int, numeric, int, timestamptz), _return_raw(text, int, numeric, timestamptz) from public, anon, authenticated;

-- ============================================================ 5. deleting a job card gives its stock back
-- a job card waiting at Cutting may now hold stock taken when it was made: it can still be deleted, and the stock goes back
create or replace function delete_job(p_job_no text, p_ts timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare
  j       jobs;
  v_parts int;
  v_stage text;
  v_b     int;
  v_w     numeric;
begin
  perform _require_user();
  perform _require_write('cutting');
  select * into j from jobs where job_no = p_job_no for update;
  if not found then raise exception 'Job card % does not exist.', p_job_no; end if;
  if exists (select 1 from stage_records where job_no = p_job_no and status <> 'Pending' and coalesce(params ->> 'auto', '') <> '1')
     or (select count(*) from stage_records where job_no = p_job_no and status = 'Pending') <> 1
     or exists (select 1 from qc_records where job_no = p_job_no)
     or exists (select 1 from hardness_reports where job_no = p_job_no) then
    raise exception 'Job card % cannot be deleted — it has already started in production.', p_job_no;
  end if;
  select coalesce(sum(qty), 0), coalesce(sum(weight), 0) into v_b, v_w from job_material_issues where job_no = p_job_no;
  if v_b > 0 or v_w > 0 then perform _return_raw(p_job_no, v_b, v_w, coalesce(p_ts, now())); end if;
  select coalesce(sum(qty), 0) into v_parts from job_semi_issues where job_no = p_job_no;
  if v_parts > 0 then
    select stage_label(stage::text) into v_stage from stage_records where job_no = p_job_no and status = 'Pending' limit 1;
    update semi_stock_lots l set available_qty = l.available_qty + i.qty from job_semi_issues i where i.lot_id = l.id and i.job_no = p_job_no;
    delete from job_semi_issues where job_no = p_job_no;
    perform _ledger_entry(coalesce(p_ts, now()), p_job_no, coalesce(v_stage, 'Process'), 'Parts stock', v_parts, 0, format('Reversal: job card %s deleted — parts returned to stock', p_job_no), 'reversal');
  end if;
  delete from stage_records where job_no = p_job_no;
  delete from jobs where job_no = p_job_no;
  perform _log(coalesce(p_ts, now()), 'job', format('Job card %s deleted before production started', p_job_no));
end $$;

-- rolling back / deleting through 93: Cutting gives its stock back whether it was taken at Cutting or when the job card was made
create or replace function _undo_stage_completion(p_rec stage_records, p_ts timestamptz) returns void
language plpgsql as $$
declare
  v_die text;
  v_b   int;
  v_w   numeric;
begin
  if p_rec.params ? 'skipped' then return; end if;
  if p_rec.stage = 'forging' and p_rec.status = 'Completed' and p_rec.output_qty > 0 then
    select btrim(die_no) into v_die from jobs where job_no = p_rec.job_no;
    if coalesce(v_die, '') <> '' and exists (select 1 from dies where code = v_die) then
      perform _die_ctx(current_date, format('Forging of %s deleted (rolled back): %s pieces taken off.', p_rec.job_no, p_rec.output_qty), true);
      update dies set pieces = greatest(0, pieces - p_rec.output_qty) where code = v_die;
      perform _die_ctx();
    end if;
  end if;
  if p_rec.stage = 'cutting' then
    select coalesce(sum(qty), 0), coalesce(sum(weight), 0) into v_b, v_w from job_material_issues where job_no = p_rec.job_no;
    if v_b > 0 or v_w > 0 then perform _return_raw(p_rec.job_no, v_b, v_w, p_ts); end if;
  end if;
end $$;
revoke all on function _undo_stage_completion(stage_records, timestamptz) from public, anon, authenticated;

drop function _patch_fn_94(text, text, text, boolean);

commit;
