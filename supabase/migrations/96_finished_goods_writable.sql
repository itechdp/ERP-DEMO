-- ============================================================
-- 96 · Finished Goods is an editable page now
-- ============================================================
-- Since 93 the Finished Goods page has Edit (accepted qty / rejection / notes) and Delete (back to QC) on every lot that is not fully
-- dispatched. The page was still registered as view-only (writable = false, from 18), so nobody but the Director / Plant Head could
-- be given Write on it, and Settings → Access Control refused "Write" for it.
--   · Finished Goods becomes writable, so Access Control can grant Write on it
--   · the Plant Head and the QC role get Write on it when they already have Write on Quality Control (deleting a QC entry already
--     removes its Finished Goods lot, so this only lets them correct the lot without deleting it). Other roles stay Read; the Director
--     can give them Write in Settings → Access Control.
-- Director and Plant Head always had full access in the database. Safe to run twice.

update app_resources set writable = true where key = 'finished_goods';

insert into role_page_access (role, resource, level)
select q.role, 'finished_goods', 'write'
  from role_page_access q
 where q.resource = 'qc' and q.level = 'write' and q.role in ('plant_head', 'qc')
on conflict (role, resource) do update set level = 'write', updated_at = now()
 where role_page_access.level = 'read';
