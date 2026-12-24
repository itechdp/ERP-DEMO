-- ============================================================
-- 121 · Credit Note / Debit Note: voucher type, category, original invoice, reason, item lines with GST, remarks
-- ============================================================
-- Needs 79, 116 and 119. Safe to run twice.
--  · note_effect   'With Stock' / 'Without Stock'      · note_category 'Debtors' / 'Creditors'
--  · orig_invoice_no / orig_invoice_date               · reason / remarks
--  · note_items    [{item_name, hsn_code, qty, rate, gst_type, tax_rate, taxable, tax, total}]   · taxable_amount / tax_amount
-- The database works the totals out again from the item lines and refuses a note whose amount does not match them.
-- (Stock quantities are recorded on the note only — nothing is added to / taken from inventory by it.)

alter table acc_vouchers
  add column if not exists note_effect       text not null default '',
  add column if not exists note_category     text not null default '',
  add column if not exists orig_invoice_no   text not null default '',
  add column if not exists orig_invoice_date date,
  add column if not exists reason            text not null default '',
  add column if not exists remarks           text not null default '',
  add column if not exists note_items        jsonb,
  add column if not exists taxable_amount    numeric(14, 2),
  add column if not exists tax_amount        numeric(14, 2);

create or replace function _acc_set_note(p_voucher bigint, p_kind text, p_amount numeric, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_items   jsonb := '[]'::jsonb;
  v_taxable numeric := 0;
  v_tax     numeric := 0;
  i         jsonb;
  q         numeric;
  r         numeric;
  t         numeric;
  x         numeric;
  y         numeric;
begin
  if p_kind not in ('credit_note', 'debit_note') or not (p ? 'note') then return; end if;
  for i in select * from jsonb_array_elements(coalesce(p -> 'note' -> 'items', '[]'::jsonb)) loop
    if btrim(coalesce(i ->> 'item_name', '')) = '' then continue; end if;
    q := coalesce(nullif(i ->> 'qty', '')::numeric, 0);
    r := round(coalesce(nullif(i ->> 'rate', '')::numeric, 0), 2);
    t := coalesce(nullif(i ->> 'tax_rate', '')::numeric, 0);
    if q < 0 or r < 0 or t < 0 then raise exception 'Quantity, rate and tax can not be negative.'; end if;
    x := round(q * r, 2);
    y := round(x * t / 100, 2);
    v_taxable := v_taxable + x;
    v_tax := v_tax + y;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'item_name', btrim(i ->> 'item_name'), 'hsn_code', btrim(coalesce(i ->> 'hsn_code', '')), 'qty', q, 'rate', r,
      'gst_type', case when i ->> 'gst_type' = 'IGST' then 'IGST' else 'CGST/SGST' end, 'tax_rate', t, 'taxable', x, 'tax', y, 'total', x + y));
  end loop;
  if jsonb_array_length(v_items) = 0 then raise exception 'Add at least one item or ledger detail to the note.'; end if;
  if abs(round(v_taxable + v_tax, 2) - p_amount) > 0.01 then
    raise exception 'The note amount (%) does not match its items (%).', p_amount, round(v_taxable + v_tax, 2);
  end if;
  update acc_vouchers set
         note_effect = case when p -> 'note' ->> 'effect' = 'Without Stock' then 'Without Stock' else 'With Stock' end,
         note_category = case when p -> 'note' ->> 'category' = 'Creditors' then 'Creditors' else 'Debtors' end,
         orig_invoice_no = btrim(coalesce(p -> 'note' ->> 'orig_invoice_no', '')),
         orig_invoice_date = nullif(p -> 'note' ->> 'orig_invoice_date', '')::date,
         reason = btrim(coalesce(p -> 'note' ->> 'reason', '')),
         remarks = btrim(coalesce(p -> 'note' ->> 'remarks', '')),
         note_items = v_items, taxable_amount = round(v_taxable, 2), tax_amount = round(v_tax, 2)
   where id = p_voucher;
end $$;
revoke all on function _acc_set_note(bigint, text, numeric, jsonb) from public, anon, authenticated;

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
    'perform _acc_set_alloc(v_id, p_kind, v_from, v_to, v_amt, p);',
    'perform _acc_set_alloc(v_id, p_kind, v_from, v_to, v_amt, p); perform _acc_set_note(v_id, p_kind, v_amt, p);');
end $$;
