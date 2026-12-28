-- ============================================================
-- 132 · Purchase Bill number and Credit / Debit Note number are typed by hand
-- ============================================================
-- The supplier's own invoice number goes on the Purchase Bill, and the Credit / Debit Note number is typed on the note (no more PB- / CNS- / DNW-
-- auto numbers for these). Sales Bills, Job Work Bills and every other voucher stay automatic. A number can only be used once. Editing a saved
-- document never changes its number. Needs 79, 123 and 125. Safe to run twice. Run the whole file.

create or replace function _acc_pick_no(p_manual text, p_need boolean, p_label text, p_tbl text, p_col text, p_prefix text, p_date date) returns text
language plpgsql security definer set search_path = public as $$
declare v_dup boolean;
begin
  if not p_need then return _acc_next_no(p_tbl, p_col, p_prefix, p_date); end if;
  p_manual := btrim(coalesce(p_manual, ''));
  if p_manual = '' then raise exception 'Enter the % .', p_label; end if;
  execute format('select exists (select 1 from %I where lower(btrim(%I)) = lower($1))', p_tbl, p_col) into v_dup using p_manual;
  if v_dup then raise exception '% "%" is already used.', p_label, p_manual; end if;
  return p_manual;
end $$;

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
  perform _patch_fn('acc_save_bill',
    $f$_acc_next_no('acc_bills', 'bill_no',$f$,
    $f$_acc_pick_no(btrim(coalesce(p ->> 'bill_no', '')), p_kind = 'purchase', 'Bill number', 'acc_bills', 'bill_no',$f$);
  perform _patch_fn('acc_save_voucher',
    $f$_acc_next_no('acc_vouchers', 'voucher_no',$f$,
    $f$_acc_pick_no(btrim(coalesce(p ->> 'voucher_no', '')), p_kind in ('credit_note', 'debit_note'), 'Voucher number', 'acc_vouchers', 'voucher_no',$f$);
end $$;
