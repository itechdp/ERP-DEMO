-- ============================================================
-- 115 · Bank vouchers: Transaction Type (Cheque / RTGS / NEFT / IMPS / UPI / D.D. / Other)
-- ============================================================
-- A bank receipt / payment now says HOW the money moved (txn_type) and the number that goes with it is kept in cheque_no (the cheque number,
-- the UTR / reference of an RTGS / NEFT / IMPS, the UPI reference …). The cheque date is no longer asked. Needs 79. Safe to run twice.

alter table acc_vouchers add column if not exists txn_type text not null default '';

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
  perform _patch_fn('acc_save_voucher', 'change_amount, created_by)', 'change_amount, created_by, txn_type)');
  perform _patch_fn('acc_save_voucher',
    'v_den, v_ret, nullif(v_change, 0), _acc_user())',
    $f$v_den, v_ret, nullif(v_change, 0), _acc_user(), case when v_bank then btrim(coalesce(p ->> 'txn_type', '')) else '' end)$f$);
  perform _patch_fn('acc_save_voucher',
    'change_amount = nullif(v_change, 0), updated_at = now()',
    $f$change_amount = nullif(v_change, 0), txn_type = case when v_bank then btrim(coalesce(p ->> 'txn_type', '')) else '' end, updated_at = now()$f$);
end $$;
