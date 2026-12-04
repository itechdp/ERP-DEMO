-- ============================================================
-- 103 · Customers: automatic codes C-001, C-002 … with no gaps left behind
-- ============================================================
-- Needs 42 (customers.code, save_customer). Safe to run twice. Codes already given (C-001 … C-061, or any of your own) are kept.
--
--  · every customer saved WITHOUT a code gets the LOWEST free number of the series C-001, C-002 … — so when C-010 is deleted, the
--    next new customer is C-010 again; with no gaps it is the number after the highest (C-062). This also covers customers added
--    straight from a quotation / order form. A code you type yourself is kept as typed.
--  · a code another customer already has is refused (an older duplicate stays as long as it is not changed).
--  · customers that have no code yet get one now: the numbers after the highest existing code, oldest customer first (C-062, C-063 …).
--  · next_customer_code() tells the app the code a new customer would get (to show it on the Add Customer form).
-- Deleting stays as in 95: a customer used on quotations, orders, job cards, dispatches … is refused.

-- SAFE TO RUN: nothing is deleted or dropped. The only change to existing rows is a code given to customers whose code is EMPTY.
-- Everything runs as one transaction: if any step fails, nothing at all is changed.
-- Before anything changes, every customer's current code is copied to customers_code_backup_103 (kept the first time only).
-- To undo the new codes later:  update customers c set code = b.code from customers_code_backup_103 b where b.id = c.id;
-- Once you are happy, the backup can be removed:  drop table customers_code_backup_103;
begin;

create table if not exists customers_code_backup_103 as
  select id, name, code, now() as saved_at from customers;
alter table customers_code_backup_103 enable row level security;
revoke all on customers_code_backup_103 from anon, authenticated;

-- ------------------------------------------------------------ 1. the next code: the lowest free number of C-001 … (C-1000 after C-999)
create or replace function _next_customer_code() returns text
language sql stable set search_path = public as $$
  with used as (
    select distinct substring(btrim(code) from '^[Cc]-([0-9]+)$')::int as n
      from customers where btrim(code) ~ '^[Cc]-[0-9]+$'
  )
  select 'C-' || lpad(min(s.n)::text, 3, '0')
    from generate_series(1, coalesce((select max(n) from used), 0) + 1) as s(n)
   where not exists (select 1 from used u where u.n = s.n);
$$;

create or replace function next_customer_code() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_user();
  return _next_customer_code();
end $$;

-- ------------------------------------------------------------ 2. customers with no code yet: after the highest, oldest first
do $$
declare
  r     record;
  v_max int;
begin
  select coalesce(max(substring(btrim(code) from '^[Cc]-([0-9]+)$')::int), 0) into v_max
    from customers where btrim(code) ~ '^[Cc]-[0-9]+$';
  for r in select id from customers where btrim(coalesce(code, '')) = '' order by created_at nulls last, id loop
    v_max := v_max + 1;
    update customers set code = 'C-' || lpad(v_max::text, 3, '0') where id = r.id;
  end loop;
end $$;

-- ------------------------------------------------------------ 3. save_customer (42) — a blank code is numbered, a used code refused
create or replace function save_customer(p_id bigint, p_payload jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_code text := btrim(coalesce(p_payload ->> 'code', ''));
  v_id   bigint := p_id;
  v_old  text;
begin
  perform _require_user();
  if not _may_edit_customers() then raise exception 'You do not have permission to change customers.' using errcode = '42501'; end if;
  if v_name = '' then raise exception 'Enter the customer name.'; end if;
  if exists (select 1 from customers where lower(btrim(name)) = lower(v_name) and id is distinct from p_id) then
    raise exception 'A customer named "%" already exists.', v_name;
  end if;
  if v_id is not null then
    select code into v_old from customers where id = v_id for update;
    if not found then raise exception 'That customer no longer exists.'; end if;
    -- a code cleared on the form: the customer keeps the one it had
    if v_code = '' then v_code := btrim(coalesce(v_old, '')); end if;
  end if;

  -- no code: the lowest free number (one at a time, so two people adding customers together never get the same one)
  if v_code = '' then
    perform pg_advisory_xact_lock(hashtext('customer_code'));
    v_code := _next_customer_code();
  end if;
  if (v_id is null or lower(v_code) <> lower(btrim(coalesce(v_old, ''))))
     and exists (select 1 from customers where lower(btrim(code)) = lower(v_code) and id is distinct from v_id) then
    raise exception 'Customer code % is already used by another customer.', v_code;
  end if;

  if v_id is null then
    insert into customers (name, code, contact, phone, email, address, city, state, gstin, payment_terms, notes, active)
    values (v_name, v_code, btrim(coalesce(p_payload ->> 'contact', '')), btrim(coalesce(p_payload ->> 'phone', '')),
            btrim(coalesce(p_payload ->> 'email', '')), btrim(coalesce(p_payload ->> 'address', '')), btrim(coalesce(p_payload ->> 'city', '')),
            btrim(coalesce(p_payload ->> 'state', '')), upper(btrim(coalesce(p_payload ->> 'gstin', ''))), btrim(coalesce(p_payload ->> 'payment_terms', '')),
            btrim(coalesce(p_payload ->> 'notes', '')), coalesce((p_payload ->> 'active')::boolean, true))
    returning id into v_id;
  else
    update customers set name = v_name, code = v_code, contact = btrim(coalesce(p_payload ->> 'contact', '')),
           phone = btrim(coalesce(p_payload ->> 'phone', '')), email = btrim(coalesce(p_payload ->> 'email', '')), address = btrim(coalesce(p_payload ->> 'address', '')),
           city = btrim(coalesce(p_payload ->> 'city', '')), state = btrim(coalesce(p_payload ->> 'state', '')), gstin = upper(btrim(coalesce(p_payload ->> 'gstin', ''))),
           payment_terms = btrim(coalesce(p_payload ->> 'payment_terms', '')), notes = btrim(coalesce(p_payload ->> 'notes', '')),
           active = coalesce((p_payload ->> 'active')::boolean, active), updated_at = now()
     where id = v_id;
  end if;
  return v_id;
end $$;

revoke all on function _next_customer_code() from public, anon, authenticated;
revoke all on function next_customer_code(), save_customer(bigint, jsonb) from public, anon;
grant execute on function next_customer_code(), save_customer(bigint, jsonb) to authenticated;

commit;
