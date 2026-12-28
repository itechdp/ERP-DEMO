-- ============================================================
-- 134 · Company IDs on the Sales Bill + E-Way Bill number
-- ============================================================
-- 1. Company Profile gets a second list, "Bill details" (Company's GSTIN No., PAN No., MSME No. …): printed bottom-left of the Sales Bill in
--    place of "Customer Signature". Edited under Settings → Company Profile.
-- 2. The Sales Bill gets an optional E-Way Bill No.
-- Needs 127, 129 and 130. Safe to run twice. Run the whole file.

alter table company_profile add column if not exists bill_ids jsonb;
update company_profile
   set bill_ids = '[{"label":"Company''s GSTIN No.","value":"24AAJCE2098J1ZE"},{"label":"Company''s PAN No.","value":"AAJCE2098J"},{"label":"Company''s MSME No.","value":"UDYAM-GJ-20-0017382"}]'::jsonb
 where id = 1 and bill_ids is null;

drop function if exists save_company_profile(text, jsonb, jsonb);
create or replace function save_company_profile(p_name text, p_lines jsonb, p_terms jsonb default null, p_bill_ids jsonb default null) returns void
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
  if p_bill_ids is not null and jsonb_typeof(p_bill_ids) <> 'array' then raise exception 'The bill details must be a list.'; end if;
  update company_profile set name = v_name, lines = p_lines, terms = coalesce(p_terms, terms), bill_ids = coalesce(p_bill_ids, bill_ids), updated_at = now() where id = 1;
  if not found then
    insert into company_profile (id, name, lines, terms, bill_ids) values (1, v_name, p_lines, p_terms, p_bill_ids);
  end if;
end $$;
grant execute on function save_company_profile(text, jsonb, jsonb, jsonb) to authenticated;

alter table acc_bills add column if not exists eway_bill_no text not null default '';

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
  perform _patch_fn('acc_save_bill', 'created_by, bill_type, ship_to, other_charges)', 'created_by, bill_type, ship_to, other_charges, eway_bill_no)');
  perform _patch_fn('acc_save_bill', $f$btrim(coalesce(p ->> 'ship_to', '')), v_ocj)$f$, $f$btrim(coalesce(p ->> 'ship_to', '')), v_ocj, btrim(coalesce(p ->> 'eway_bill_no', '')))$f$);
  perform _patch_fn('acc_save_bill', 'other_charges = v_ocj, updated_at = now()', $f$other_charges = v_ocj, eway_bill_no = btrim(coalesce(p ->> 'eway_bill_no', '')), updated_at = now()$f$);
end $$;
