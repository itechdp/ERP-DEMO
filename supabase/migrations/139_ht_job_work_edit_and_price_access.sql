-- ============================================================
-- 139 · Heat-treatment-only job work: item and bags can be corrected
-- ============================================================
--  · edit_ht_job_work   corrects the item name and the number of bags of a heat-treatment-only batch, while Heat Treatment is not completed.
--    The bags are the quantity of the job card, so the job card and the open Heat Treatment entry change with them.
-- Needs 45, 104 (108 for the furnace check). Safe to run twice.

create or replace function edit_ht_job_work(p_job_no text, p_item text, p_bags int) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old    int;
  v_loaded int;
begin
  perform _require_user();
  perform _require_write('job_work');
  select planned_qty into v_old from jobs where job_no = p_job_no and product_id = 'P-JW-HT' for update;
  if not found then raise exception '% is not a heat-treatment-only job work batch.', p_job_no; end if;
  if btrim(coalesce(p_item, '')) = '' then raise exception 'Enter the item.'; end if;
  if not (coalesce(p_bags, 0) > 0) then raise exception 'Enter the number of bags.'; end if;

  if p_bags <> v_old then
    if not exists (select 1 from stage_records where job_no = p_job_no and stage = 'heatTreatment' and status <> 'Completed') then
      raise exception 'Heat Treatment of % is already completed, so the number of bags cannot change.', p_job_no;
    end if;
    -- each furnace cycle holds the same bags, so compare with the fullest cycle
    select coalesce(max(t), 0) into v_loaded from (select sum(f.qty) as t from furnace_loads f where f.job_no = p_job_no group by to_jsonb(f) ->> 'setup') x;
    if p_bags < v_loaded then raise exception '% bags are already loaded in a furnace.', v_loaded; end if;
    update jobs set planned_qty = p_bags where job_no = p_job_no;
    update stage_records set input_qty = p_bags where job_no = p_job_no and stage = 'heatTreatment' and status <> 'Completed';
  end if;

  update job_work set item_name = btrim(p_item), received_qty = p_bags, bags = p_bags where job_no = p_job_no;
  perform _log(now(), 'job', format('%s heat-treatment job work corrected: %s, %s bags', p_job_no, btrim(p_item), p_bags), p_job_no);
end $$;
revoke all on function edit_ht_job_work(text, text, int) from public, anon;
grant execute on function edit_ht_job_work(text, text, int) to authenticated;
