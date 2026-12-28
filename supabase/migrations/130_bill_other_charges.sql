-- ============================================================
-- 130 · Sales / Purchase Bill: other charges (freight, packing …)
-- ============================================================
-- A bill can carry extra charges (type + amount) that are added to the total after tax and discount. The charge types are a list kept in the
-- master (Accounting → Charge Types) and offered on the bill. Needs 79 and 126. Safe to run twice. Run the whole file.

alter table acc_bills add column if not exists other_charges jsonb not null default '[]'::jsonb;

create table if not exists acc_charge_types (
  id          bigint generated always as identity primary key,
  name        text not null check (btrim(name) <> ''),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists acc_charge_types_name_key on acc_charge_types (lower(btrim(name)));

alter table public.acc_charge_types enable row level security;
revoke all on public.acc_charge_types from anon, authenticated;
grant select on public.acc_charge_types to authenticated;
drop policy if exists acc_charge_types_read on public.acc_charge_types;
create policy acc_charge_types_read on public.acc_charge_types for select to authenticated using ((select _acc_can_read()));

insert into acc_charge_types (name)
select r from unnest(array['Packing', 'Freight', 'Other']) r
on conflict do nothing;

create or replace function acc_save_charge_type(p_id bigint, p_name text, p_active boolean) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint := p_id; v_name text := btrim(coalesce(p_name, ''));
begin
  perform _require_user();
  perform _require_write('account_vouchers');
  if v_name = '' then raise exception 'Enter the charge type.'; end if;
  if exists (select 1 from acc_charge_types where lower(btrim(name)) = lower(v_name) and id is distinct from p_id) then
    if p_id is null then
      select id into v_id from acc_charge_types where lower(btrim(name)) = lower(v_name);
      return v_id;                       -- typed on a bill and already in the list: nothing to add
    end if;
    raise exception 'The charge type "%" already exists.', v_name;
  end if;
  if v_id is null then
    insert into acc_charge_types (name, active) values (v_name, coalesce(p_active, true)) returning id into v_id;
  else
    update acc_charge_types set name = v_name, active = coalesce(p_active, true) where id = v_id;
    if not found then raise exception 'That charge type no longer exists.'; end if;
  end if;
  return v_id;
end $$;

create or replace function acc_delete_charge_type(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_user();
  perform _require_write('account_vouchers');
  delete from acc_charge_types where id = p_id;   -- bills keep the charge name they were saved with
  if not found then raise exception 'That charge type does not exist.'; end if;
end $$;

grant execute on function acc_save_charge_type(bigint, text, boolean) to authenticated;
grant execute on function acc_delete_charge_type(bigint) to authenticated;

-- ---- the bill save: charges are added to the total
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
  perform _patch_fn('acc_save_bill', 'v_total   numeric;', E'v_total   numeric;\n  v_oc      numeric := 0;\n  v_ocj     jsonb := ''[]''::jsonb;');
  perform _patch_fn('acc_save_bill',
    'v_total := round(v_taxable + v_tax - v_disc, 2);',
    $f$select coalesce(jsonb_agg(jsonb_build_object('name', btrim(coalesce(c ->> 'name', '')), 'amount', round((c ->> 'amount')::numeric, 2))), '[]'::jsonb),
         coalesce(sum(round((c ->> 'amount')::numeric, 2)), 0)
    into v_ocj, v_oc
    from jsonb_array_elements(coalesce(p -> 'other_charges', '[]'::jsonb)) c
   where coalesce(nullif(c ->> 'amount', '')::numeric, 0) > 0;
  v_total := round(v_taxable + v_tax - v_disc + v_oc, 2);$f$);
  perform _patch_fn('acc_save_bill', 'created_by, bill_type, ship_to)', 'created_by, bill_type, ship_to, other_charges)');
  perform _patch_fn('acc_save_bill',
    $f$btrim(coalesce(p ->> 'ship_to', '')))$f$,
    $f$btrim(coalesce(p ->> 'ship_to', '')), v_ocj)$f$);
  perform _patch_fn('acc_save_bill',
    $f$ship_to = btrim(coalesce(p ->> 'ship_to', '')), updated_at = now()$f$,
    $f$ship_to = btrim(coalesce(p ->> 'ship_to', '')), other_charges = v_ocj, updated_at = now()$f$);
end $$;
