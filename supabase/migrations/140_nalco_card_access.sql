-- ============================================================
-- 140 · NALCO Aluminium Prices card in Settings → Access Control
-- ============================================================
-- Per role:  Hidden = no card on the Dashboard · Read = see the prices · Write = also enter and delete prices.
-- Starts with Write for the Plant Head and Read for every other role (the card was visible to all); the Director always has everything.
-- Needs 18, 29, 76, 81, 104. Safe to run twice; levels are only set when first added.
do $$
declare v_new boolean := not exists (select 1 from app_resources where key = 'metal_prices');
begin
  insert into app_resources (key, label, section, sort, writable) values ('metal_prices', 'NALCO Aluminium Prices', 'Main Menu', 10, true)
  on conflict (key) do update set label = excluded.label, section = excluded.section, sort = excluded.sort, writable = excluded.writable;
  if v_new then
    insert into role_page_access (role, resource, level)
      select r, 'metal_prices', case when r = 'plant_head' then 'write' else 'read' end
        from unnest(array['plant_head', 'accounts', 'qc', 'operator', 'viewer', 'supervisor']::app_role[]) r
    on conflict (role, resource) do update set level = excluded.level;
  end if;
end $$;

-- "Reset to default" in Access Control must not hand price entry to every role
do $$ begin
  perform _patch_fn('_default_level',
    $f$when p_res = 'products' and$f$,
    $f$when p_res = 'metal_prices' and p_role not in ('plant_head', 'director') then 'read'
    when p_res = 'products' and$f$);
end $$;

-- saving and deleting a price follow that setting
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('save_metal_price', 'save_metal_prices', 'delete_metal_price') loop
    d := pg_get_functiondef(r.oid);
    d := regexp_replace(d, 'if not [^\n]*_is_full_access\(\)[^\n]*? then', 'if page_level(''metal_prices'') <> ''write'' then');
    d := replace(d, 'Only the Director or the Plant Head can', 'Only a role with Write access to NALCO Aluminium Prices can');
    execute d;
  end loop;
end $$;
