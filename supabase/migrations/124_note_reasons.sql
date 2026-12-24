-- Credit / Debit Note reasons: a list kept in the master, offered (and extendable) on the note forms.
-- Needs 79 (accounting module). Safe to run twice. Run the whole file.

create table if not exists acc_note_reasons (
  id          bigint generated always as identity primary key,
  name        text not null check (btrim(name) <> ''),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists acc_note_reasons_name_key on acc_note_reasons (lower(btrim(name)));

alter table public.acc_note_reasons enable row level security;
revoke all on public.acc_note_reasons from anon, authenticated;
grant select on public.acc_note_reasons to authenticated;
drop policy if exists acc_note_reasons_read on public.acc_note_reasons;
create policy acc_note_reasons_read on public.acc_note_reasons for select to authenticated using ((select _acc_can_read()));

insert into acc_note_reasons (name)
select r from unnest(array['Sales Return', 'Purchase Return', 'Rate Difference', 'Discount / Rebate', 'Damaged / Defective Goods', 'Quality Rejection', 'Short Supply', 'Other']) r
on conflict do nothing;

create or replace function acc_save_note_reason(p_id bigint, p_name text, p_active boolean) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint := p_id; v_name text := btrim(coalesce(p_name, ''));
begin
  perform _require_user();
  perform _require_write('account_vouchers');
  if v_name = '' then raise exception 'Enter the reason.'; end if;
  if exists (select 1 from acc_note_reasons where lower(btrim(name)) = lower(v_name) and id is distinct from p_id) then
    raise exception 'The reason "%" already exists.', v_name;
  end if;
  if v_id is null then
    insert into acc_note_reasons (name, active) values (v_name, coalesce(p_active, true)) returning id into v_id;
  else
    update acc_note_reasons set name = v_name, active = coalesce(p_active, true) where id = v_id;
    if not found then raise exception 'That reason no longer exists.'; end if;
  end if;
  return v_id;
end $$;

create or replace function acc_delete_note_reason(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_user();
  perform _require_write('account_vouchers');
  delete from acc_note_reasons where id = p_id;   -- notes keep the reason text they were saved with
  if not found then raise exception 'That reason does not exist.'; end if;
end $$;

grant execute on function acc_save_note_reason(bigint, text, boolean) to authenticated;
grant execute on function acc_delete_note_reason(bigint) to authenticated;
