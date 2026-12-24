-- ============================================================
-- 120 · Suppliers: the code is shown on the form and numbers are reused
-- ============================================================
-- Same idea as customer codes (103): a supplier saved WITHOUT a code gets the LOWEST free number of the series SUP-0001, SUP-0002 …,
-- so when SUP-0010 is deleted the next new supplier is SUP-0010 again; with no gaps it is the number after the highest. A code typed on
-- the form is kept as typed; a code another supplier already has is refused (unique index from 27). Needs 27. Safe to run twice.
-- Nothing existing is changed — only the code given to NEW suppliers.

create or replace function _next_supplier_code() returns text
language sql stable set search_path = public as $$
  with used as (
    select distinct substring(btrim(code) from '^[Ss][Uu][Pp]-([0-9]+)$')::int as n
      from suppliers where btrim(code) ~* '^SUP-[0-9]+$'
  )
  select 'SUP-' || lpad(min(s.n)::text, 4, '0')
    from generate_series(1, coalesce((select max(n) from used), 0) + 1) as s(n)
   where not exists (select 1 from used u where u.n = s.n);
$$;

create or replace function next_supplier_code() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_user();
  return _next_supplier_code();
end $$;

-- any supplier added without a code (this form, a quick add, older code) is numbered here
create or replace function trg_supplier_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.code is null or btrim(new.code) = '' then
    perform pg_advisory_xact_lock(hashtext('supplier_code'));
    new.code := _next_supplier_code();
  end if;
  return new;
end $$;

-- make sure the trigger is really attached (a missing trigger is what makes a blank code fail with "null value in column code")
drop trigger if exists suppliers_code on suppliers;
create trigger suppliers_code before insert on suppliers for each row execute function trg_supplier_code();

revoke all on function _next_supplier_code() from public, anon, authenticated;
revoke all on function next_supplier_code() from public, anon;
grant execute on function next_supplier_code() to authenticated;
