-- ============================================================
-- 133 · Credit / Debit Note: unit on every item line
-- ============================================================
-- Same as the Sales / Purchase Bill (131): each note line carries a unit picked from Settings → Units. Needs 121 and 122.
-- Safe to run twice. Run the whole file.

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
  perform _patch_fn('_acc_set_note', $f$'qty', q, 'rate', r,$f$, $f$'qty', q, 'unit', btrim(coalesce(i ->> 'unit', '')), 'rate', r,$f$);
end $$;
