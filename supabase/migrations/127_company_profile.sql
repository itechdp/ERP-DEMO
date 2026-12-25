-- ============================================================
-- 127 · Company Profile (Settings → Company Profile)
-- ============================================================
-- One row: the company name and a list of free lines (address, mobile, email, GSTIN … any number, each with an optional label) that the
-- accounting PDFs print under the logo. Everyone signed in can read it; only the Director / Plant Head can change it.
-- Needs 22 (is_active_user, can_manage_masters). Safe to run twice. Run the whole file.

create table if not exists company_profile (
  id          int primary key check (id = 1),
  name        text not null default 'Everest Auto Forge Pvt. Ltd.',
  lines       jsonb not null default '[]'::jsonb,
  updated_at  timestamptz not null default now()
);
insert into company_profile (id, name, lines)
values (1, 'Everest Auto Forge Pvt. Ltd.', '[{"label":"","value":""},{"label":"Mobile","value":""},{"label":"Email","value":""},{"label":"GSTIN","value":""}]'::jsonb)
on conflict (id) do nothing;

alter table company_profile enable row level security;
revoke all on company_profile from anon, authenticated;
grant select on company_profile to authenticated;
drop policy if exists company_profile_read on company_profile;
create policy company_profile_read on company_profile for select to authenticated using (is_active_user());

create or replace function save_company_profile(p_name text, p_lines jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, ''));
begin
  perform _require_user();
  if not can_manage_masters() then
    raise exception 'Only the Director or Plant Head can change the company profile.' using errcode = '42501';
  end if;
  if v_name = '' then raise exception 'Enter the company name.'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'The lines must be a list.'; end if;
  update company_profile set name = v_name, lines = p_lines, updated_at = now() where id = 1;
  if not found then
    insert into company_profile (id, name, lines) values (1, v_name, p_lines);
  end if;
end $$;
grant execute on function save_company_profile(text, jsonb) to authenticated;
