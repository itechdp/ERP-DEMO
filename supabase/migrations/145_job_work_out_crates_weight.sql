-- ============================================================
-- 145 · Job Work Out: weight of the empty crates, for the net weight
-- ============================================================
-- Net weight = what the items weigh − what all the empty crates sent with the challan weigh (as on Dispatch).
-- Kept in its own column, view and function, so the challan's view and save function stay as they are. Needs 57. Safe to run twice.

alter table job_work_out add column if not exists crates_weight numeric(12, 3) not null default 0 check (crates_weight >= 0);

create or replace view v_job_work_out_crates as
select id, crates_weight from job_work_out where crates_weight > 0 and is_active_user();
grant select on v_job_work_out_crates to authenticated;
revoke all on v_job_work_out_crates from anon;

create or replace function set_jwo_crates_weight(p_id bigint, p_weight numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_user();
  perform _require_write('job_work_out');
  if coalesce(p_weight, 0) < 0 then raise exception 'The empty crates weight cannot be negative.'; end if;
  update job_work_out set crates_weight = round(coalesce(p_weight, 0), 3), updated_at = now() where id = p_id;
  if not found then raise exception 'That entry no longer exists.'; end if;
end $$;
revoke all on function set_jwo_crates_weight(bigint, numeric) from public, anon;
grant execute on function set_jwo_crates_weight(bigint, numeric) to authenticated;
