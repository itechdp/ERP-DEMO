-- ============================================================
-- 136 · Vehicle No. and Remarks on bills, Document No. / Date on notes, supplier accounts, Terms & Condition
-- ============================================================
-- Needs 121, 129, 130 and 134. Safe to run twice. Run the whole file.
--  1. acc_bills: vehicle_no (Sales Bill), remarks (Purchase Bill).
--  2. acc_vouchers: doc_no / doc_date (Credit / Debit Note).
--  3. Every active supplier of the Supplier Master gets an account under Sundry Creditors, so the bills and notes can pick it;
--     suppliers added later get one by themselves.
--  4. The Terms & Condition of the Sales Bill, Credit Note and Debit Note are set in the Company Profile. Running this again puts them back
--     to these lines; the Purchase Bill terms are not touched.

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

-- ---- 1. bills
alter table acc_bills
  add column if not exists vehicle_no text not null default '',
  add column if not exists remarks    text not null default '';

do $$ begin
  perform _patch_fn('acc_save_bill', 'created_by, bill_type, ship_to, other_charges, eway_bill_no)', 'created_by, bill_type, ship_to, other_charges, eway_bill_no, vehicle_no, remarks)');
  perform _patch_fn('acc_save_bill',
    $f$v_ocj, btrim(coalesce(p ->> 'eway_bill_no', '')))$f$,
    $f$v_ocj, btrim(coalesce(p ->> 'eway_bill_no', '')), btrim(coalesce(p ->> 'vehicle_no', '')), btrim(coalesce(p ->> 'remarks', '')))$f$);
  perform _patch_fn('acc_save_bill',
    $f$eway_bill_no = btrim(coalesce(p ->> 'eway_bill_no', '')), updated_at = now()$f$,
    $f$eway_bill_no = btrim(coalesce(p ->> 'eway_bill_no', '')), vehicle_no = btrim(coalesce(p ->> 'vehicle_no', '')), remarks = btrim(coalesce(p ->> 'remarks', '')), updated_at = now()$f$);
end $$;

-- ---- 2. credit / debit notes
alter table acc_vouchers
  add column if not exists doc_no   text not null default '',
  add column if not exists doc_date date;

do $$ begin
  perform _patch_fn('_acc_set_note',
    $f$remarks = btrim(coalesce(p -> 'note' ->> 'remarks', '')),$f$,
    $f$remarks = btrim(coalesce(p -> 'note' ->> 'remarks', '')), doc_no = btrim(coalesce(p -> 'note' ->> 'doc_no', '')), doc_date = nullif(p -> 'note' ->> 'doc_date', '')::date,$f$);
end $$;

-- ---- 3. supplier accounts
-- "30 Days" in the Supplier Master = 30 credit days on the account; terms without a number of days = 7
create or replace function _acc_terms_days(p_terms text) returns int
language sql immutable as $$ select coalesce(substring(p_terms from '(?i)(\d{1,4})\s*days?')::int, 7) $$;

create or replace function _acc_add_supplier_account(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  s      suppliers%rowtype;
  v_name text;
begin
  select * into s from suppliers where id = p_id;
  if not found or not s.active or exists (select 1 from acc_accounts where supplier_id = p_id) then return; end if;
  -- an account typed by hand with the same name under Sundry Creditors is this supplier's
  update acc_accounts set supplier_id = p_id, updated_at = now()
   where supplier_id is null and customer_id is null and group_name = 'Sundry Creditors' and lower(btrim(name)) = lower(btrim(s.name));
  if found then return; end if;
  v_name := btrim(s.name);
  if exists (select 1 from acc_accounts where lower(btrim(name)) = lower(v_name)) then v_name := v_name || ' (Supplier)'; end if;
  if exists (select 1 from acc_accounts where lower(btrim(name)) = lower(v_name)) then v_name := v_name || ' ' || p_id; end if;
  insert into acc_accounts (name, group_name, supplier_id, area, mobile_no, state, pan_no, gstin_no, credit_days, created_by)
  values (v_name, 'Sundry Creditors', p_id, coalesce(btrim(s.address), ''), coalesce(btrim(s.phone), ''), coalesce(btrim(s.state), ''),
          upper(coalesce(btrim(s.pan), '')), upper(coalesce(btrim(s.gstin), '')), _acc_terms_days(s.default_payment_terms), 'system');
end $$;
revoke all on function _acc_add_supplier_account(bigint) from public, anon, authenticated;

create or replace function trg_supplier_account() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform _acc_add_supplier_account(new.id);
  return new;
end $$;

drop trigger if exists suppliers_add_account on suppliers;
create trigger suppliers_add_account after insert or update of active on suppliers for each row execute function trg_supplier_account();

do $$ declare r record; begin
  for r in select id from suppliers where active order by name loop perform _acc_add_supplier_account(r.id); end loop;
end $$;

-- accounts made by an earlier run of this file got 7 days for everyone
update acc_accounts a set credit_days = _acc_terms_days(s.default_payment_terms), updated_at = now()
  from suppliers s
 where a.supplier_id = s.id and a.created_by = 'system' and a.credit_days = 7;

-- ---- 4. terms
update company_profile c
   set terms = coalesce((
         select jsonb_agg(jsonb_build_object('text', t.value ->> 'text', 'docs', (t.value -> 'docs') - 'sales_bill' - 'credit_note' - 'debit_note') order by t.ord)
           from jsonb_array_elements(coalesce(c.terms, '[]'::jsonb)) with ordinality as t(value, ord)
          where jsonb_array_length((t.value -> 'docs') - 'sales_bill' - 'credit_note' - 'debit_note') > 0
       ), '[]'::jsonb) || $j$[
         {"text": "Goods once sold will not be taken back.", "docs": ["sales_bill"]},
         {"text": "Interest @18% p.a. will be charged if payment is not received within Due date", "docs": ["sales_bill"]},
         {"text": "Our risk and responsibility ceases as soon as the material leaves our premises.", "docs": ["sales_bill"]},
         {"text": "Subject To SHAPAR Jurisdiction Only.   E. & O.E.", "docs": ["sales_bill"]},
         {"text": "Goods once sold will not be taken back.", "docs": ["credit_note", "debit_note"]},
         {"text": "\"Subject to 'SHAPAR' Jurisdiction only.   E.&.O.E\"", "docs": ["credit_note", "debit_note"]}
       ]$j$::jsonb,
       updated_at = now()
 where id = 1;
