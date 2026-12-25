-- ============================================================
-- 126 · Sales Bill: Ship To address
-- ============================================================
-- The bill PDF shows BILL TO (the customer account) on the left and SHIP TO on the right. Ship To is typed on the bill when the goods go
-- somewhere else; left blank, the PDF repeats the customer's address. Needs 117. Safe to run twice. Run the whole file.

alter table acc_bills add column if not exists ship_to text not null default '';

create or replace function _patch_fn(p_name text, p_from text, p_to text) returns void
language plpgsql as $$
declare
  r      record;
  d      text;
  v_hit  boolean := false;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = p_name loop
    d := pg_get_functiondef(r.oid);
    if position(p_to in d) > 0 then v_hit := true; continue; end if;
    if position(p_from in d) = 0 then continue; end if;
    execute replace(d, p_from, p_to);
    v_hit := true;
  end loop;
  if not v_hit then raise exception 'Could not patch function % (text not found).', p_name; end if;
end $$;

do $$ begin
  perform _patch_fn('acc_save_bill', 'created_by, bill_type)', 'created_by, bill_type, ship_to)');
  perform _patch_fn('acc_save_bill',
    $f$else 'Sales' end) else '' end)$f$,
    $f$else 'Sales' end) else '' end, btrim(coalesce(p ->> 'ship_to', '')))$f$);
  perform _patch_fn('acc_save_bill',
    $f$else '' end, updated_at = now()$f$,
    $f$else '' end, ship_to = btrim(coalesce(p ->> 'ship_to', '')), updated_at = now()$f$);
end $$;
