-- ============================================================
-- 131 · Sales / Purchase Bill: unit on every item line
-- ============================================================
-- Each bill line carries a unit (PCS, KG, NOS …) picked from Settings → Units (it defaults to the item's own unit). Needs 79 and 130 (the
-- _patch_fn helper is created below as well). Safe to run twice. Run the whole file.

alter table acc_bill_items add column if not exists unit text not null default '';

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
  perform _patch_fn('acc_save_bill', 'taxable numeric, tax numeric, ord int)', 'taxable numeric, tax numeric, ord int, unit text)');
  perform _patch_fn('acc_save_bill', 'gst_type, tax_rate, ord)', 'gst_type, tax_rate, ord, unit)');
  perform _patch_fn('acc_save_bill', $f$coalesce(nullif(i ->> 'tax_rate', '')::numeric, 0), (o - 1)::int$f$,
                                      $f$coalesce(nullif(i ->> 'tax_rate', '')::numeric, 0), (o - 1)::int, btrim(coalesce(i ->> 'unit', ''))$f$);
  perform _patch_fn('acc_save_bill', 'total_amount, line_order)', 'total_amount, line_order, unit)');
  perform _patch_fn('acc_save_bill', 'row_number() over (order by b.ord) - 1', 'row_number() over (order by b.ord) - 1, b.unit');
end $$;
