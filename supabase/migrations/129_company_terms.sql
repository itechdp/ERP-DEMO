-- ============================================================
-- 129 · Terms & Condition lines (Settings → Company Profile)
-- ============================================================
-- A list of lines kept with the company profile, in the order they print. Each line says which PDFs it is printed on
-- (sales_bill, purchase_bill, credit_note, debit_note), so different documents can have different terms.
-- Needs 127. Safe to run twice. Run the whole file.

alter table company_profile add column if not exists terms jsonb;

-- the lines that were typed into the program until now (only set when none are saved yet)
update company_profile
   set terms = '[{"text":"Subject to ''SHAPAR'' Jurisdiction only.","docs":["purchase_bill","credit_note","debit_note"]},{"text":"Goods once sold will not be taken back.","docs":["credit_note","debit_note"]}]'::jsonb
 where id = 1 and terms is null;

drop function if exists save_company_profile(text, jsonb);
create or replace function save_company_profile(p_name text, p_lines jsonb, p_terms jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, ''));
begin
  perform _require_user();
  if not can_manage_masters() then
    raise exception 'Only the Director or Plant Head can change the company profile.' using errcode = '42501';
  end if;
  if v_name = '' then raise exception 'Enter the company name.'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'The lines must be a list.'; end if;
  if p_terms is not null and jsonb_typeof(p_terms) <> 'array' then raise exception 'The terms must be a list.'; end if;
  update company_profile set name = v_name, lines = p_lines, terms = coalesce(p_terms, terms), updated_at = now() where id = 1;
  if not found then
    insert into company_profile (id, name, lines, terms) values (1, v_name, p_lines, p_terms);
  end if;
end $$;
grant execute on function save_company_profile(text, jsonb, jsonb) to authenticated;
