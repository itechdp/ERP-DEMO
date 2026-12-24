-- ============================================================
-- 117 · Sales Bill or Job Work Bill
-- ============================================================
-- A bill added under Sales Bill can be a normal Sales Bill or a Job Work Bill (bill_type 'Sales' / 'Job Work'; purchase bills keep ''). Both use the
-- same number series (SB-) and the same books. Needs 79. Safe to run twice.

alter table acc_bills add column if not exists bill_type text not null default '';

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
  perform _patch_fn('acc_save_bill', 'credit_days, due_date, created_by)', 'credit_days, due_date, created_by, bill_type)');
  perform _patch_fn('acc_save_bill',
    'case when v_days is not null then v_date + v_days::int end, _acc_user())',
    $f$case when v_days is not null then v_date + v_days::int end, _acc_user(), case when p_kind = 'sales' then (case when p ->> 'bill_type' = 'Job Work' then 'Job Work' else 'Sales' end) else '' end)$f$);
  perform _patch_fn('acc_save_bill',
    'due_date = case when v_days is not null then v_date + v_days::int end, updated_at = now()',
    $f$due_date = case when v_days is not null then v_date + v_days::int end, bill_type = case when p_kind = 'sales' then (case when p ->> 'bill_type' = 'Job Work' then 'Job Work' else 'Sales' end) else '' end, updated_at = now()$f$);
end $$;
