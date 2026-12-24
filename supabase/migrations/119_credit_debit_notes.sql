-- ============================================================
-- 119 · Credit Note and Debit Note (Account Vouchers → Payments & Receipts)
-- ============================================================
-- Two new voucher types kept with the other vouchers (acc_vouchers):
--   · Credit Note (CN-) — to a customer (sales return / discount): the customer account is credited, the other account (Sales Return …) debited.
--   · Debit Note  (DN-) — to a supplier (purchase return): the supplier account is debited, the other account (Purchase Return …) credited.
-- A note can be set against one bill (Bill No.), which lowers that bill's pending amount like a receipt / payment does. Needs 79 and 116.
-- Safe to run twice.

alter table acc_vouchers drop constraint if exists acc_vouchers_kind_check;
alter table acc_vouchers add constraint acc_vouchers_kind_check
  check (kind in ('cash_receipt', 'cash_payment', 'bank_receipt', 'bank_payment', 'contra', 'credit_note', 'debit_note'));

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
  -- the voucher types the save function knows
  perform _patch_fn('acc_save_voucher', $f$'bank_payment', 'contra') then raise exception 'Unknown voucher type.'$f$, $f$'bank_payment', 'contra', 'credit_note', 'debit_note') then raise exception 'Unknown voucher type.'$f$);
  -- their number series
  perform _patch_fn('acc_save_voucher', $f$when 'bank_payment' then 'BP-' else 'CE-' end$f$, $f$when 'bank_payment' then 'BP-' when 'credit_note' then 'CN-' when 'debit_note' then 'DN-' else 'CE-' end$f$);
  -- a note keeps its Bill No. like a receipt does
  perform _patch_fn('acc_save_voucher', $f$p_kind in ('cash_receipt', 'bank_receipt');$f$, $f$p_kind in ('cash_receipt', 'bank_receipt', 'credit_note', 'debit_note');$f$);
end $$;

-- which party / which kind of bill a voucher can be set against
create or replace function _acc_set_alloc(p_voucher bigint, p_kind text, p_from bigint, p_to bigint, p_amount numeric, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  a        jsonb;
  v_bill   acc_bills%rowtype;
  v_amt    numeric;
  v_total  numeric := 0;
  v_paid   numeric;
  v_party  bigint;
  v_bkind  text;
begin
  if not (p ? 'allocations') then return; end if;
  delete from acc_voucher_bills where voucher_id = p_voucher;
  if p_kind = 'contra' or jsonb_typeof(p -> 'allocations') <> 'array' then return; end if;
  -- receipts and credit notes: the party is the From account and the bills are Sales Bills; payments and debit notes: the To account, Purchase Bills
  v_party := case when p_kind in ('cash_receipt', 'bank_receipt', 'credit_note') then p_from else p_to end;
  v_bkind := case when p_kind in ('cash_receipt', 'bank_receipt', 'credit_note') then 'sales' else 'purchase' end;

  for a in select * from jsonb_array_elements(p -> 'allocations') loop
    v_amt := round(coalesce(nullif(a ->> 'amount', '')::numeric, 0), 2);
    if v_amt <= 0 then continue; end if;
    select * into v_bill from acc_bills where id = nullif(a ->> 'bill_id', '')::bigint;
    if not found then raise exception 'A bill chosen for settlement no longer exists.'; end if;
    if v_bill.kind <> v_bkind or v_bill.payment_mode <> 'Debit' or v_bill.account_id is distinct from v_party then
      raise exception 'Bill % does not belong to the selected party account.', v_bill.bill_no;
    end if;
    select coalesce(sum(amount), 0) into v_paid from acc_voucher_bills where bill_id = v_bill.id;
    if v_amt > v_bill.total_amount - v_paid + 0.001 then
      raise exception 'Bill % has only % pending.', v_bill.bill_no, (v_bill.total_amount - v_paid);
    end if;
    insert into acc_voucher_bills (voucher_id, bill_id, amount) values (p_voucher, v_bill.id, v_amt);
    v_total := v_total + v_amt;
  end loop;
  if v_total > p_amount + 0.001 then raise exception 'The bills settled (%) are more than the voucher amount (%).', v_total, p_amount; end if;
end $$;
revoke all on function _acc_set_alloc(bigint, text, bigint, bigint, numeric, jsonb) from public, anon, authenticated;
