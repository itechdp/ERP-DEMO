-- ============================================================
-- 116 · Bill-wise settlement: a receipt / payment says WHICH bills it pays
-- ============================================================
-- A Cash / Bank Receipt can be settled against the party's Sales Bills, a Cash / Bank Payment against Purchase Bills. The split is chosen on
-- the voucher (acc_voucher_bills); whatever is not assigned stays as an advance on the account. Needs 79 (and 115 if already run). Safe to run twice.

create table if not exists acc_voucher_bills (
  id          bigint generated always as identity primary key,
  voucher_id  bigint not null references acc_vouchers (id) on delete cascade,
  bill_id     bigint not null references acc_bills (id) on delete cascade,
  amount      numeric(14, 2) not null check (amount > 0),
  unique (voucher_id, bill_id)
);
create index if not exists acc_voucher_bills_bill_idx on acc_voucher_bills (bill_id);

alter table acc_voucher_bills enable row level security;
revoke all on acc_voucher_bills from anon, authenticated;
grant select on acc_voucher_bills to authenticated;
drop policy if exists acc_voucher_bills_read on acc_voucher_bills;
create policy acc_voucher_bills_read on acc_voucher_bills for select to authenticated using ((select _acc_can_read()));

-- p -> 'allocations' = [{bill_id, amount}]. Missing key = leave as it is.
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
  v_party := case when p_kind in ('cash_receipt', 'bank_receipt') then p_from else p_to end;
  v_bkind := case when p_kind in ('cash_receipt', 'bank_receipt') then 'sales' else 'purchase' end;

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
    'perform _acc_draft_done(p_draft_id, p_kind, v_id, v_no);',
    'perform _acc_set_alloc(v_id, p_kind, v_from, v_to, v_amt, p); perform _acc_draft_done(p_draft_id, p_kind, v_id, v_no);');
end $$;
