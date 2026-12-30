-- ============================================================
-- 142 · Heat-treatment-only job work: also material source and QC required can be corrected
-- ============================================================
-- Replaces edit_ht_job_work (migration 139) with one that also takes the material source ('customer' / 'own') and whether QC is
-- required, while Heat Treatment is not completed — neither drives any stock movement before then for a heat-treatment-only batch
-- (it starts straight at Heat Treatment; QC required only matters once Heat Treatment completes). Item, bags and weight stay as 139.
-- Needs 45, 104, 139. Safe to run twice.

create or replace function edit_ht_job_work(p_job_no text, p_item text, p_bags int, p_material_source text, p_qc_required boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old    int;
  v_loaded int;
  v_src    text := case when p_material_source = 'own' then 'own' else 'customer' end;
  v_open   boolean;
begin
  perform _require_user();
  perform _require_write('job_work');
  select planned_qty into v_old from jobs where job_no = p_job_no and product_id = 'P-JW-HT' for update;
  if not found then raise exception '% is not a heat-treatment-only job work batch.', p_job_no; end if;
  if btrim(coalesce(p_item, '')) = '' then raise exception 'Enter the item.'; end if;
  if not (coalesce(p_bags, 0) > 0) then raise exception 'Enter the number of bags.'; end if;
  v_open := exists (select 1 from stage_records where job_no = p_job_no and stage = 'heatTreatment' and status <> 'Completed');

  if p_bags <> v_old then
    if not v_open then raise exception 'Heat Treatment of % is already completed, so the number of bags cannot change.', p_job_no; end if;
    -- each furnace cycle holds the same bags, so compare with the fullest cycle
    select coalesce(max(t), 0) into v_loaded from (select sum(f.qty) as t from furnace_loads f where f.job_no = p_job_no group by to_jsonb(f) ->> 'setup') x;
    if p_bags < v_loaded then raise exception '% bags are already loaded in a furnace.', v_loaded; end if;
    update jobs set planned_qty = p_bags where job_no = p_job_no;
    update stage_records set input_qty = p_bags where job_no = p_job_no and stage = 'heatTreatment' and status <> 'Completed';
  end if;

  if not v_open and (v_src <> (select material_source from job_work where job_no = p_job_no) or p_qc_required is distinct from (select qc_required from job_work where job_no = p_job_no)) then
    raise exception 'Heat Treatment of % is already completed, so the material source and QC required cannot change.', p_job_no;
  end if;

  update job_work set item_name = btrim(p_item), received_qty = p_bags, bags = p_bags,
         material_source = v_src, qc_required = coalesce(p_qc_required, qc_required)
   where job_no = p_job_no;
  perform _log(now(), 'job', format('%s heat-treatment job work corrected: %s, %s bags', p_job_no, btrim(p_item), p_bags), p_job_no);
end $$;
revoke all on function edit_ht_job_work(text, text, int, text, boolean) from public, anon;
grant execute on function edit_ht_job_work(text, text, int, text, boolean) to authenticated;

drop function if exists edit_ht_job_work(text, text, int);
