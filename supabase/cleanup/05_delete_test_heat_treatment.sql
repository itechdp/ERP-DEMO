-- Removes only the two test job cards of ../seed_test_heat_treatment.sql, with their stage entries and furnace batches.
begin;
delete from furnace_loads where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from stage_records where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
delete from jobs          where job_no in ('TEST-HT-0001', 'TEST-HT-0002');
commit;
