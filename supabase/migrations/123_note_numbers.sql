-- ============================================================
-- 123 · Credit / Debit Note numbers: CNS / CNW and DNS / DNW
-- ============================================================
-- With Stock:    Credit Note CNS-2627-0001 · Debit Note DNS-2627-0001
-- Without Stock: Credit Note CNW-2627-0001 · Debit Note DNW-2627-0001
-- (each series counts on its own and restarts every financial year). Notes already saved as CN- / DN- keep their numbers. Needs 119 and 121. Safe to run twice.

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
    $f$when 'credit_note' then 'CN-' when 'debit_note' then 'DN-'$f$,
    $f$when 'credit_note' then (case when p -> 'note' ->> 'effect' = 'Without Stock' then 'CNW-' else 'CNS-' end) when 'debit_note' then (case when p -> 'note' ->> 'effect' = 'Without Stock' then 'DNW-' else 'DNS-' end)$f$);
end $$;
