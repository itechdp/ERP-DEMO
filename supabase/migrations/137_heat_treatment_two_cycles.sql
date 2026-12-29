-- ============================================================
-- 137 · Heat Treatment in two furnace cycles (1st and 2nd), booked together
-- ============================================================
--  · furnace_loads.setup  1 = first cycle, 2 = second cycle of the same pieces. The pieces left to load are counted per cycle.
--  · save_furnace_cycles  saves both cycles in one go: if either furnace is busy, neither is saved.
--  · The next run can be booked in a furnace that is still running (the times still may not overlap).
-- Needs 108. Safe to run twice.

alter table furnace_loads add column if not exists setup smallint not null default 1 check (setup in (1, 2));
drop index if exists furnace_loads_one_open_per_furnace;      -- save_furnace_batch checks that the times do not overlap

create or replace view v_furnace_loads as
select id, furnace_id, job_no, shift, cycle_no, started_at, duration_minutes, ends_at, released_at, loaded_by, qty, weight_kg, temperature, hardness, remarks, report, setup
  from furnace_loads where is_active_user();
grant select on v_furnace_loads to authenticated;
revoke all on v_furnace_loads from anon;

drop function if exists save_furnace_batch(bigint, text, bigint, text, text, int, numeric, timestamptz, timestamptz, numeric, text, text, text);
create or replace function save_furnace_batch(
  p_id bigint, p_job_no text, p_furnace_id bigint, p_shift text, p_cycle_no text, p_qty int, p_weight numeric,
  p_start timestamptz, p_end timestamptz, p_temperature numeric, p_hardness text, p_remarks text, p_user text, p_setup int default 1
) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_id    bigint := p_id;
  v_setup int := coalesce(p_setup, 1);
  v_in    int;
  v_done  int;
  v_rel   timestamptz;
  v_mins  int;
  c       furnace_loads;
begin
  perform _require_user();
  perform _require_write('furnaces');
  if not exists (select 1 from furnaces where id = p_furnace_id and active) then raise exception 'That furnace is switched off or does not exist.'; end if;
  select input_qty into v_in from stage_records where job_no = p_job_no and stage = 'heatTreatment' order by id desc limit 1;
  if not found then raise exception '% has no Heat Treatment order — its pieces have not reached Heat Treatment yet.', p_job_no; end if;
  if not (coalesce(p_qty, 0) > 0) then raise exception 'Enter how many pieces (nags) are in this batch.'; end if;
  if p_weight is not null and p_weight < 0 then raise exception 'The weight cannot be negative.'; end if;
  if p_start is null or p_end is null then raise exception 'Enter the start and the end date and time.'; end if;
  if p_end <= p_start then raise exception 'The end must be after the start.'; end if;
  if p_end - p_start > interval '7 days' then raise exception 'A furnace batch cannot be longer than 7 days. Check the dates.'; end if;
  if p_start > now() + interval '2 days' then raise exception 'The start is too far ahead.'; end if;

  if p_id is not null then select setup into v_setup from furnace_loads where id = p_id; end if;      -- a correction keeps its cycle
  select coalesce(sum(qty), 0) into v_done from furnace_loads where job_no = p_job_no and setup = v_setup and id is distinct from p_id;
  if v_done + p_qty > v_in then raise exception 'Only % of the % pieces are left to load (% are already in other batches).', v_in - v_done, v_in, v_done; end if;

  -- a furnace holds one batch at a time: the times must not overlap another batch of the same furnace
  select * into c from furnace_loads where furnace_id = p_furnace_id and id is distinct from p_id and started_at < p_end and ends_at > p_start order by started_at limit 1;
  if found then
    raise exception 'That furnace is already in use from % to % (batch of %). Choose another furnace or other times.', to_char(c.started_at at time zone 'Asia/Kolkata', 'DD-MM-YYYY HH12:MI AM'), to_char(c.ends_at at time zone 'Asia/Kolkata', 'DD-MM-YYYY HH12:MI AM'), c.job_no;
  end if;

  v_mins := greatest(1, round(extract(epoch from (p_end - p_start)) / 60)::int);
  v_rel  := case when p_end <= now() then p_end end;                         -- a batch that has already ended is finished

  if v_id is null then
    insert into furnace_loads (furnace_id, job_no, shift, cycle_no, started_at, duration_minutes, ends_at, released_at, loaded_by, qty, weight_kg, temperature, hardness, remarks, setup)
    values (p_furnace_id, p_job_no, coalesce(p_shift, ''), btrim(coalesce(p_cycle_no, '')), p_start, v_mins, p_end, v_rel, coalesce(p_user, ''), p_qty, p_weight, p_temperature, btrim(coalesce(p_hardness, '')), btrim(coalesce(p_remarks, '')), v_setup)
    returning id into v_id;
  else
    update furnace_loads set furnace_id = p_furnace_id, shift = coalesce(p_shift, ''), cycle_no = btrim(coalesce(p_cycle_no, '')), started_at = p_start, duration_minutes = v_mins, ends_at = p_end,
           released_at = v_rel, qty = p_qty, weight_kg = p_weight, temperature = p_temperature, hardness = btrim(coalesce(p_hardness, '')), remarks = btrim(coalesce(p_remarks, ''))
     where id = v_id and job_no = p_job_no;
    if not found then raise exception 'That batch no longer exists.'; end if;
  end if;
  return v_id;
end $$;

-- both cycles of the same pieces in one transaction
create or replace function save_furnace_cycles(
  p_job_no text, p_cycle_no text, p_qty int, p_weight numeric, p_hardness text, p_remarks text, p_user text,
  p_furnace_1 bigint, p_shift_1 text, p_start_1 timestamptz, p_end_1 timestamptz, p_temperature_1 numeric,
  p_furnace_2 bigint, p_shift_2 text, p_start_2 timestamptz, p_end_2 timestamptz, p_temperature_2 numeric
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_start_2 < p_end_1 then raise exception 'The 2nd cycle cannot start before the 1st has ended.'; end if;
  perform save_furnace_batch(null, p_job_no, p_furnace_1, p_shift_1, p_cycle_no, p_qty, p_weight, p_start_1, p_end_1, p_temperature_1, '', p_remarks, p_user, 1);
  perform save_furnace_batch(null, p_job_no, p_furnace_2, p_shift_2, p_cycle_no, p_qty, p_weight, p_start_2, p_end_2, p_temperature_2, p_hardness, p_remarks, p_user, 2);
end $$;

revoke all on function save_furnace_batch(bigint, text, bigint, text, text, int, numeric, timestamptz, timestamptz, numeric, text, text, text, int),
  save_furnace_cycles(text, text, int, numeric, text, text, text, bigint, text, timestamptz, timestamptz, numeric, bigint, text, timestamptz, timestamptz, numeric) from public, anon;
grant execute on function save_furnace_batch(bigint, text, bigint, text, text, int, numeric, timestamptz, timestamptz, numeric, text, text, text, int),
  save_furnace_cycles(text, text, int, numeric, text, text, text, bigint, text, timestamptz, timestamptz, numeric, bigint, text, timestamptz, timestamptz, numeric) to authenticated;
