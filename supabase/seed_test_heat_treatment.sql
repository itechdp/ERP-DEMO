-- Two TEST job cards waiting at Heat Treatment, to try furnace assignment. Paste into the Supabase SQL editor and Run.
-- TEST-HT-0001 = 500 PCS, TEST-HT-0002 = 300 PCS. They use the first product in Product Master that is heat treated.
-- Raw stock, parts stock and ledgers are not touched. Safe to run twice. Remove them with cleanup/05_delete_test_heat_treatment.sql.
do $$
declare
  p   products;
  r   record;
begin
  select * into p from products
   where id <> 'P-JW-HT' and coalesce(do_heat_treatment, true)
   order by code limit 1;
  if not found then raise exception 'Add a product with Heat Treatment in Product Master first.'; end if;

  for r in select * from (values ('TEST-HT-0001', 500), ('TEST-HT-0002', 300)) as t(job_no, qty) loop
    continue when exists (select 1 from jobs where job_no = r.job_no);
    insert into jobs (job_no, product_id, customer, planned_qty, material, od, due_date, current_stage)
    values (r.job_no, p.id, 'TEST', r.qty, p.material, p.od, current_date + 7, 'heatTreatment');
    insert into stage_records (job_no, stage, input_qty, status, received_at, params)
    values (r.job_no, 'heatTreatment', r.qty, 'Pending', now(),
            jsonb_build_object('temperature', p.ht_temperature, 'soakMinutes', p.ht_soak_minutes, 'process', p.ht_process, 'quench', p.ht_quench));
  end loop;
end $$;

select j.job_no, j.planned_qty, p.name as product, j.current_stage
  from jobs j join products p on p.id = j.product_id
 where j.job_no like 'TEST-HT-%' order by j.job_no;
