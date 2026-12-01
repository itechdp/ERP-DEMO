-- ============================================================
-- 93 · Roll a stage back (delete its entry) · Edit Finished Goods before dispatch
-- ============================================================
-- Needs 59, 83, 87, 90, 92. Runs as ONE transaction: if any step fails, nothing is changed. Safe to run twice.
--
-- 1. rollback_stage(stage, job)  — "Delete" on Cutting, Forging, Trimming, Heat Treatment, CNC, VMC, QC and Finished Goods.
--    Deleting the entry of a stage removes that stage's record and sends the job card BACK to the stage before it in its own route
--    (stages that were skipped — not ticked in Product Master, or skipped at Forging — are passed over), which is opened again so the
--    batch can be re-processed from there:
--      · deleting a Trimming entry  → Trimming's record is removed, Forging is open again (Pending) and the job card is at Forging
--      · deleting a QC entry        → QC (and the Finished Goods lot it made) is removed, the last process before QC is open again
--      · deleting a Finished Goods entry → the FG lot is removed, QC is open again ("QC Pending")
--      · deleting the FIRST stage of a job card (normally Cutting) → the job card itself is deleted; the raw material bars / KG it
--        consumed go back to Raw Inventory (and parts taken from our parts stock go back there)
--    Re-opening Cutting returns the issued bars / KG to Raw Inventory (Cutting issues them again when it is entered again).
--    Re-opening Forging takes its pieces off the die's "Pieces Produced" count again. A Heat Treatment that is opened again needs its
--    approval / furnace again, like any new batch.
--    Entries are rolled back NEWEST FIRST: a stage cannot be deleted while a later stage has already been worked on (delete that one
--    first). Nothing can be deleted once any of the job's goods are packed in a dispatch or dispatched (dispatched history is locked).
--    The quantity ledger is append-only (59): every rollback adds REVERSAL lines, the original lines stay.
-- 2. edit_finished_goods(fg, accepted, …) — correct a Finished Goods lot that is not fully dispatched yet: the accepted (FG) quantity
--    and QC rejection, the rejection reason, notes, inspector and location. The quantity cannot go below what is already packed +
--    dispatched. A changed quantity writes a CORRECTION line on the ledger.
-- 3. edit_stage (90) refuses a job card that is fully dispatched.

begin;

-- ============================================================ helpers
create or replace function _patch_fn_93(p_name text, p_from text, p_to text) returns void
language plpgsql as $$
declare
  r     record;
  d     text;
  v_hit boolean := false;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = p_name loop
    d := pg_get_functiondef(r.oid);
    if position(p_to in d) > 0 then v_hit := true; continue; end if;     -- already patched
    if position(p_from in d) = 0 then continue; end if;
    execute replace(d, p_from, p_to);
    v_hit := true;
  end loop;
  if not v_hit then raise exception 'Could not patch function % (text not found).', p_name; end if;
end $$;

-- the page whose Write level a stage needs
create or replace function _stage_res(p_stage text) returns text
language sql immutable as $$
  select case p_stage when 'heatTreatment' then 'heat_treatment' when 'finishedGoods' then 'finished_goods' else p_stage end
$$;

-- undo what COMPLETING a process stage did outside its own record (the ledger is handled by the caller)
create or replace function _undo_stage_completion(p_rec stage_records, p_ts timestamptz) returns void
language plpgsql as $$
declare
  v_die text;
  i     record;
begin
  if p_rec.params ? 'skipped' then return; end if;
  -- Forging added its pieces to the die named on the job card (68)
  if p_rec.stage = 'forging' and p_rec.status = 'Completed' and p_rec.output_qty > 0 then
    select btrim(die_no) into v_die from jobs where job_no = p_rec.job_no;
    if coalesce(v_die, '') <> '' and exists (select 1 from dies where code = v_die) then
      perform _die_ctx(current_date, format('Forging of %s deleted (rolled back): %s pieces taken off.', p_rec.job_no, p_rec.output_qty), true);
      update dies set pieces = greatest(0, pieces - p_rec.output_qty) where code = v_die;
      perform _die_ctx();
    end if;
  end if;
  -- Cutting issued raw material when it started: the bars and KG go back to their lots
  if p_rec.stage = 'cutting' and p_rec.status <> 'Pending' then
    perform set_config('app.lot_weight_explicit', 'on', true);
    for i in select * from job_material_issues where job_no = p_rec.job_no order by id loop
      update raw_material_lots
         set available_qty    = available_qty + i.qty,
             available_weight = coalesce(available_weight, 0) + i.weight
       where id = i.lot_id;
      perform _ledger_entry(p_ts, p_rec.job_no, 'Cutting', 'Raw Inventory', i.qty, 0,
        format('Reversal: Cutting of %s rolled back — lot %s: %s bars / pieces, %s KG back to Raw Inventory', p_rec.job_no, i.lot_id, i.qty, trim_scale(i.weight)), 'reversal');
    end loop;
    perform set_config('app.lot_weight_explicit', 'off', true);
    delete from job_material_issues where job_no = p_rec.job_no;
  end if;
end $$;

-- ============================================================ 1. rollback_stage
create or replace function rollback_stage(p_stage text, p_job_no text, p_ts timestamptz default now()) returns text   -- the stage the job is at now, or 'deleted'
language plpgsql security definer set search_path = public as $$
declare
  v_ts     timestamptz := coalesce(p_ts, now());
  v_order  text[] := array['cutting', 'forging', 'trimming', 'heatTreatment', 'cnc', 'vmc'];
  v_stage  text := p_stage;
  v_pos    int;
  j        jobs;
  jw       job_work;
  q        qc_records;
  v_has_q  boolean;
  s        stage_records;      -- the entry being deleted (a process stage)
  prev     stage_records;      -- the stage the job goes back to
  d        stage_records;
  v_prev   boolean;
  v_fg_qty int;
  v_to     text;
  v_parts  int;
begin
  perform _require_user();
  if v_stage is null or v_stage not in ('cutting', 'forging', 'trimming', 'heatTreatment', 'cnc', 'vmc', 'qc', 'finishedGoods') then
    raise exception 'Unknown stage %.', p_stage;
  end if;
  perform _require_write(_stage_res(v_stage));

  select * into j from jobs where job_no = p_job_no for update;
  if not found then raise exception 'Job card % does not exist.', p_job_no; end if;
  select * into jw from job_work where job_no = p_job_no;

  -- dispatched history is locked; packed goods must be unpacked first
  if exists (select 1 from dispatches where job_no = p_job_no and status = 'Dispatched')
     or exists (select 1 from finished_goods where job_no = p_job_no and dispatched_qty > 0) then
    raise exception '% has already been dispatched, so its entries are locked.', p_job_no;
  end if;
  if exists (select 1 from dispatches where job_no = p_job_no) or exists (select 1 from finished_goods where job_no = p_job_no and reserved_qty > 0) then
    raise exception '% has goods packed in a draft dispatch. Delete that dispatch on the Dispatch page first.', p_job_no;
  end if;

  -- a job-work batch with QC switched off gets its finished goods straight from its last process: deleting them means deleting "QC"
  if v_stage = 'finishedGoods' and jw.job_no is not null and not coalesce(jw.qc_required, true) then v_stage := 'qc'; end if;

  select * into q from qc_records where job_no = p_job_no for update;
  v_has_q := found;

  -- the entry must exist
  if v_stage = 'finishedGoods' then
    if not exists (select 1 from finished_goods where job_no = p_job_no) then raise exception '% has no Finished Goods entry.', p_job_no; end if;
    v_pos := 8;
  elsif v_stage = 'qc' then
    if not v_has_q then raise exception '% has no QC entry.', p_job_no; end if;
    v_pos := 7;
  else
    select * into s from stage_records where job_no = p_job_no and stage = v_stage::process_stage for update;
    if not found then raise exception '% has no % entry.', p_job_no, stage_label(v_stage); end if;
    if s.params ? 'skipped' then raise exception '% was skipped for %, so there is no entry to delete.', stage_label(v_stage), p_job_no; end if;
    v_pos := array_position(v_order, v_stage);
  end if;

  -- newest first: nothing after this stage may have been worked on yet
  select * into d from stage_records
   where job_no = p_job_no and array_position(v_order, stage::text) > v_pos
     and status <> 'Pending' and not params ? 'skipped'
   order by array_position(v_order, stage::text) limit 1;
  if found then
    raise exception '% has a later % entry. Delete that entry first (entries are rolled back newest first).', p_job_no, stage_label(d.stage::text);
  end if;
  if v_pos < 7 and v_has_q and q.status <> 'QC Pending' then
    raise exception '% has already been inspected at QC. Delete the QC entry first (entries are rolled back newest first).', p_job_no;
  end if;
  -- rejected pieces sent for rework came out of this QC result
  if v_pos >= 7 and v_has_q and q.status <> 'QC Pending' and exists (select 1 from qc_rework where job_no = p_job_no) then
    raise exception 'Rejected pieces of % were sent for rework, so its QC result can no longer be deleted.', p_job_no;
  end if;

  -- ---------------------------------------------------------------- Finished Goods → back to QC
  if v_stage = 'finishedGoods' then
    select coalesce(sum(qty), 0) into v_fg_qty from finished_goods where job_no = p_job_no;
    delete from finished_goods where job_no = p_job_no;
    update qc_records set status = 'QC Pending', accepted_qty = 0, rejected_qty = 0, inspected_at = null where id = q.id;
    update jobs set current_stage = 'qc' where job_no = p_job_no;
    perform _ledger_entry(v_ts, p_job_no, 'Finished Goods', 'QC', v_fg_qty, q.rejected_qty,
      format('Reversal: Finished Goods entry of %s deleted — %s PCS back to QC for inspection', p_job_no, v_fg_qty), 'reversal');
    perform _log(v_ts, 'fg', format('%s Finished Goods entry deleted — %s PCS back at QC (QC Pending)', p_job_no, v_fg_qty), p_job_no);
    return 'qc';
  end if;

  -- the stage the job goes back to: the last stage before this one that was not skipped
  select * into prev from stage_records
   where job_no = p_job_no and array_position(v_order, stage::text) < v_pos and not params ? 'skipped'
   order by array_position(v_order, stage::text) desc limit 1
   for update;
  v_prev := found;

  -- ---------------------------------------------------------------- the first stage: the job card itself goes
  if not v_prev then
    if jw.job_no is not null then
      perform delete_job_work(p_job_no, v_ts);       -- its own rules: only before work started; the customer's parts go back
      return 'deleted';
    end if;
    if exists (select 1 from hardness_reports where job_no = p_job_no) then
      raise exception 'A hardness report is linked to job card %. Delete that report first.', p_job_no;
    end if;
    if exists (select 1 from qc_rework where job_no = p_job_no) then
      raise exception 'Rejected pieces of % were sent for rework, so the job card can no longer be deleted.', p_job_no;
    end if;
    -- everything the job did is undone, newest first
    if exists (select 1 from finished_goods where job_no = p_job_no) then
      select coalesce(sum(qty), 0) into v_fg_qty from finished_goods where job_no = p_job_no;
      delete from finished_goods where job_no = p_job_no;
      perform _ledger_entry(v_ts, p_job_no, 'Finished Goods', 'QC', v_fg_qty, 0, format('Reversal: job card %s deleted', p_job_no), 'reversal');
    end if;
    delete from qc_records where job_no = p_job_no;
    for d in select * from stage_records where job_no = p_job_no order by array_position(v_order, stage::text) desc loop
      if d.status = 'Completed' and not d.params ? 'skipped' then
        perform _ledger_entry(v_ts, p_job_no,
          case when d.output_qty = 0 then 'Rejection'
               else coalesce((select stage_label(x.stage::text) from stage_records x
                               where x.job_no = p_job_no and not x.params ? 'skipped'
                                 and array_position(v_order, x.stage::text) > array_position(v_order, d.stage::text)
                               order by array_position(v_order, x.stage::text) limit 1), 'QC') end,
          stage_label(d.stage::text), d.output_qty, d.loss_qty,
          format('Reversal: job card %s deleted — %s entry removed', p_job_no, stage_label(d.stage::text)), 'reversal');
      end if;
      perform _undo_stage_completion(d, v_ts);      -- Cutting: bars / KG back to Raw Inventory · Forging: die count
    end loop;
    -- parts taken from our parts stock (a product that starts after Cutting) go back there
    select coalesce(sum(qty), 0) into v_parts from job_semi_issues where job_no = p_job_no;
    if v_parts > 0 then
      update semi_stock_lots l set available_qty = l.available_qty + i.qty from job_semi_issues i where i.lot_id = l.id and i.job_no = p_job_no;
      delete from job_semi_issues where job_no = p_job_no;
      perform _ledger_entry(v_ts, p_job_no, stage_label(v_stage), 'Parts stock', v_parts, 0, format('Reversal: job card %s deleted — parts returned to stock', p_job_no), 'reversal');
    end if;
    update furnace_loads set released_at = now() where job_no = p_job_no and released_at is null;
    delete from stage_records where job_no = p_job_no;
    delete from jobs where job_no = p_job_no;        -- plan rows, furnace loads, parts issues follow (on delete cascade)
    perform _log(v_ts, 'job', format('Job card %s deleted at %s — material returned to stock', p_job_no, stage_label(v_stage)));
    return 'deleted';
  end if;

  -- ---------------------------------------------------------------- roll back to the previous stage
  -- 1. what came after the previous stage goes: the FG lot, QC, this stage, skipped rows and the next stage's waiting row
  if v_stage = 'qc' then
    if q.status <> 'QC Pending' then
      select coalesce(sum(qty), 0) into v_fg_qty from finished_goods where job_no = p_job_no;
      delete from finished_goods where job_no = p_job_no;
      perform _ledger_entry(v_ts, p_job_no, case when v_fg_qty > 0 then 'Finished Goods' else 'Rejection' end, 'QC', v_fg_qty, q.rejected_qty,
        format('Reversal: QC entry of %s deleted (%s accepted, %s rejected)', p_job_no, q.accepted_qty, q.rejected_qty), 'reversal');
    end if;
  elsif s.status = 'Completed' then
    -- where this stage had sent its output
    select stage_label(stage::text) into v_to from stage_records
     where job_no = p_job_no and array_position(v_order, stage::text) > v_pos and not params ? 'skipped'
     order by array_position(v_order, stage::text) limit 1;
    v_to := case when s.output_qty = 0 then 'Rejection' else coalesce(v_to, 'QC') end;
    perform _ledger_entry(v_ts, p_job_no, v_to, stage_label(v_stage), s.output_qty, s.loss_qty,
      format('Reversal: %s entry of %s deleted (%s in, %s rejected, %s OK)', stage_label(v_stage), p_job_no, s.input_qty, s.loss_qty, s.output_qty), 'reversal');
  end if;
  delete from qc_records where job_no = p_job_no;
  for d in select * from stage_records
            where job_no = p_job_no and array_position(v_order, stage::text) > array_position(v_order, prev.stage::text)
            order by array_position(v_order, stage::text) desc loop
    perform _undo_stage_completion(d, v_ts);
    delete from production_plan where job_no = p_job_no and stage = d.stage;
    if d.stage = 'heatTreatment' then update furnace_loads set released_at = now() where job_no = p_job_no and released_at is null; end if;
    delete from stage_records where id = d.id;
  end loop;

  -- 2. the previous stage is open again, with what it received; its earlier figures stay on the ledger
  perform _undo_stage_completion(prev, v_ts);
  perform _ledger_entry(v_ts, p_job_no, stage_label(v_stage), stage_label(prev.stage::text), prev.output_qty, prev.loss_qty,
    format('Reversal: %s of %s opened again (was %s in, %s rejected, %s OK)', stage_label(prev.stage::text), p_job_no, prev.input_qty, prev.loss_qty, prev.output_qty), 'reversal');
  update stage_records
     set status = 'Pending', loss_qty = 0, output_qty = 0, started_at = null, completed_at = null
   where id = prev.id;
  update jobs set current_stage = prev.stage::text::job_stage where job_no = p_job_no;

  perform _log(v_ts, 'job', format('%s %s entry deleted — job card back at %s to be processed again', p_job_no, stage_label(v_stage), stage_label(prev.stage::text)), p_job_no);
  return prev.stage::text;
end $$;
revoke all on function rollback_stage(text, text, timestamptz) from public, anon;
grant execute on function rollback_stage(text, text, timestamptz) to authenticated;
revoke all on function _undo_stage_completion(stage_records, timestamptz) from public, anon, authenticated;

-- ============================================================ 2. edit_finished_goods
create or replace function edit_finished_goods(
  p_fg_id            text,
  p_accepted         int  default null,           -- the FG (QC accepted) quantity; rejected = QC input − accepted
  p_rejection_reason text default null,
  p_remarks          text default null,
  p_inspector        text default null,
  p_location         text default null,
  p_ts               timestamptz default now()
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ts    timestamptz := coalesce(p_ts, now());
  fg      finished_goods;
  q       qc_records;
  v_acc   int;
  v_rej   int;
  v_min   int;
  v_delta int;
  v_rw    int;
begin
  perform _require_user();
  perform _require_write('finished_goods');
  select * into fg from finished_goods where id = p_fg_id for update;
  if not found then raise exception '% does not exist.', p_fg_id; end if;
  if fg.dispatched_qty >= fg.qty then raise exception '% has been fully dispatched, so it is locked.', p_fg_id; end if;
  select * into q from qc_records where job_no = fg.job_no for update;

  v_acc := coalesce(p_accepted, fg.qty);
  if v_acc <> fg.qty then
    if q.id is null or q.status = 'QC Pending' then raise exception '% has no QC result to correct.', fg.job_no; end if;
    if (select count(*) from finished_goods where job_no = fg.job_no) > 1 then
      raise exception '% has more than one Finished Goods lot, so its quantity cannot be corrected here.', fg.job_no;
    end if;
    v_acc := _assert_qty(v_acc, 'Accepted quantity');
    v_min := greatest(1, fg.reserved_qty + fg.dispatched_qty);
    if v_acc < v_min then
      raise exception 'Accepted quantity cannot be less than % PCS (already packed / dispatched).', v_min;
    end if;
    if v_acc > q.input_qty then raise exception 'Accepted quantity cannot be more than the % PCS that reached QC.', q.input_qty; end if;
    v_rej := q.input_qty - v_acc;
    select coalesce(sum(qty), 0) into v_rw from qc_rework where job_no = fg.job_no;
    if v_rej < v_rw then raise exception '% rejected pieces were already sent for rework, so the rejection cannot be less than that.', v_rw; end if;
    v_delta := v_acc - fg.qty;
    update qc_records set accepted_qty = v_acc, rejected_qty = v_rej,
           status = case when v_rej = 0 then 'Approved' else 'Partially Approved' end::qc_status
     where id = q.id;
    update finished_goods set qty = v_acc where id = fg.id;
    perform _ledger_entry(v_ts, fg.job_no, case when v_delta > 0 then 'QC' else 'Finished Goods' end, case when v_delta > 0 then 'Finished Goods' else 'QC' end,
      abs(v_delta), abs(v_rej - q.rejected_qty),
      format('Correction at Finished Goods %s: accepted %s → %s, rejected %s → %s', fg.id, q.accepted_qty, v_acc, q.rejected_qty, v_rej), 'correction');
  end if;

  if q.id is not null then
    update qc_records
       set rejection_reason = coalesce(p_rejection_reason, rejection_reason),
           remarks          = coalesce(p_remarks, remarks),
           inspector        = coalesce(nullif(btrim(p_inspector), ''), inspector)
     where id = q.id;
  end if;
  if nullif(btrim(coalesce(p_location, '')), '') is not null then
    update finished_goods set location = btrim(p_location) where id = fg.id;
  end if;
  perform _sync_job_after_dispatch(fg.job_no);      -- a smaller quantity may leave nothing more to dispatch
  perform _log(v_ts, 'fg', format('%s corrected — %s PCS (was %s)', fg.id, v_acc, fg.qty), fg.job_no);
end $$;
revoke all on function edit_finished_goods(text, int, text, text, text, text, timestamptz) from public, anon;
grant execute on function edit_finished_goods(text, int, text, text, text, text, timestamptz) to authenticated;

-- ============================================================ 3. a fully dispatched job card cannot be corrected
select _patch_fn_93('edit_stage',
  $f$  if rec.params ? 'skipped' then raise exception '% was skipped for %, so there is nothing to correct.', v_label, p_job_no; end if;$f$,
  $f$  if rec.params ? 'skipped' then raise exception '% was skipped for %, so there is nothing to correct.', v_label, p_job_no; end if;
  if exists (select 1 from jobs where job_no = p_job_no and current_stage = 'dispatched') then
    raise exception '% has been fully dispatched, so its entries are locked.', p_job_no;
  end if;$f$);

drop function _patch_fn_93(text, text, text);

commit;
