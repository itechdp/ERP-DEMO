-- ============================================================
-- 118 · Fix "DELETE requires a WHERE clause" when saving a Sales / Purchase bill or a Journal voucher
-- ============================================================
-- The database refuses a DELETE / UPDATE that has no WHERE (a safety setting). The bill and journal functions clean their working tables with
-- "delete from _acc_bi;" / "update _acc_bi set …;" — they now say "where true". Same behaviour, nothing else changes. Needs 79. Safe to run twice.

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
  perform _patch_fn('acc_save_bill', 'delete from _acc_bi;', 'delete from _acc_bi where true;');
  perform _patch_fn('acc_save_bill', 'update _acc_bi set taxable = round(qty * rate, 2);', 'update _acc_bi set taxable = round(qty * rate, 2) where true;');
  perform _patch_fn('acc_save_bill', 'update _acc_bi set tax = round(taxable * tax_rate / 100, 2);', 'update _acc_bi set tax = round(taxable * tax_rate / 100, 2) where true;');
  perform _patch_fn('acc_save_journal', 'delete from _acc_jl;', 'delete from _acc_jl where true;');
end $$;
