-- ============================================================
-- 135 · Credit / Debit Note numbers are automatic again (CNS / CNW and DNS / DNW)
-- ============================================================
-- Undoes the voucher part of 132: notes get their number on save, as in 123. The Purchase Bill number is still typed by hand.
-- Notes already saved keep the number they were given. Needs 132. Safe to run twice.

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
  perform _patch_fn('acc_save_voucher',
    $f$_acc_pick_no(btrim(coalesce(p ->> 'voucher_no', '')), p_kind in ('credit_note', 'debit_note'), 'Voucher number', 'acc_vouchers', 'voucher_no',$f$,
    $f$_acc_next_no('acc_vouchers', 'voucher_no',$f$);
end $$;
