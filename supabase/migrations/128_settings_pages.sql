-- ============================================================
-- 128 · Settings pages in Access Control
-- ============================================================
-- Users, Drop-down Lists, Units and Company Profile become pages of Settings → Access Control (section "Settings"), so a Director can give
-- (or take away) each of them per role. Plant Head starts with Write, every other role with Hidden; the Director always has everything.
-- Access Control itself stays with the Director / Plant Head. Note: saving inside these pages is still allowed to the Director / Plant Head only
-- (the database checks that), so a role given a page here can open and read it. Needs 18. Safe to run twice; levels are only set when first added.
do $$
declare v_new boolean := not exists (select 1 from app_resources where key = 'settings_company');
begin
  insert into app_resources (key, label, section, sort, writable) values
    ('settings_users',   'Users',            'Settings', 300, true),
    ('settings_lists',   'Drop-down Lists',  'Settings', 301, true),
    ('settings_units',   'Units',            'Settings', 302, true),
    ('settings_company', 'Company Profile',  'Settings', 303, true)
  on conflict (key) do update set label = excluded.label, section = excluded.section, sort = excluded.sort, writable = excluded.writable;
  if v_new then
    insert into role_page_access (role, resource, level)
      select r, p.res, case when r = 'plant_head' then 'write' else 'hidden' end
        from unnest(array['plant_head', 'accounts', 'qc', 'operator', 'viewer']::app_role[]) r
       cross join (values ('settings_users'), ('settings_lists'), ('settings_units'), ('settings_company')) p(res)
    on conflict (role, resource) do update set level = excluded.level;
  end if;
end $$;
