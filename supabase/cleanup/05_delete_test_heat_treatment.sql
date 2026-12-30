-- Removes only the two test job cards of ../seed_test_heat_treatment.sql and everything recorded against them, however far they went
-- (furnace batches, Heat Treatment, QC, Finished Goods, dispatch, ledger and activity lines). Deleting cannot be undone.
-- Paste the WHOLE file and press Run once: it is one transaction, so if anything fails nothing is deleted.
begin;

-- the quantity ledger is locked against deletes; it is unlocked for this transaction only, for these test lines
set local erp.ledger_unlock = 'on';

delete from dispatches          where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from finished_goods      where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from qc_rework           where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from qc_records          where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
update hardness_reports set job_no = null where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from movements           where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from activity            where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from job_material_issues where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from furnace_loads       where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from stage_records       where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from jobs                where job_no in ('TEST-HT-0001', 'TEST-HT-0002');

commit;

-- should return no rows
select job_no from jobs where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
