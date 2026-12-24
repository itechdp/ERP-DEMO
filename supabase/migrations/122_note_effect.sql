-- ============================================================
-- 122 · Credit Note / Debit Note: Effect (Increase Sales · Decrease Sales · Increase Purchase · Decrease Purchase)
-- ============================================================
-- Needs 121. Safe to run twice. The effect is recorded on the note (list, print, Excel); it does not change the Profit & Loss by itself —
-- the note already posts to the ledger account chosen on it.

alter table acc_vouchers add column if not exists note_impact text not null default '';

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
         note_impact = case when p -> 'note' ->> 'impact' in ('Increase Sales', 'Decrease Sales', 'Increase Purchase', 'Decrease Purchase') then p -> 'note' ->> 'impact'
                            when p_kind = 'credit_note' then 'Decrease Sales' else 'Decrease Purchase' end,
         orig_invoice_no = btrim(coalesce(p -> 'note' ->> 'orig_invoice_no', '')),
         orig_invoice_date = nullif(p -> 'note' ->> 'orig_invoice_date', '')::date,
         reason = btrim(coalesce(p -> 'note' ->> 'reason', '')),
         remarks = btrim(coalesce(p -> 'note' ->> 'remarks', '')),
         note_items = v_items, taxable_amount = round(v_taxable, 2), tax_amount = round(v_tax, 2)
   where id = p_voucher;
end $$;
revoke all on function _acc_set_note(bigint, text, numeric, jsonb) from public, anon, authenticated;
