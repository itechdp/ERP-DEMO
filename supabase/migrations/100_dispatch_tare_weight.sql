-- ============================================================
-- 100 · Dispatch: empty crate / bag (tare) weight, net material weight, package timestamps
-- ============================================================
-- Needs 07 / 26 / 37 / 69 (create_dispatch) and 92 (save_dispatch_draft). Safe to run twice.
--
-- Each bag (package) on a dispatch can now carry what was read off the scale and what the empty crate / bag weighed:
--   gross_weight  what the scale showed, crate + material (KG)        — null on bags saved before this migration
--   tare_weight   the empty crate / bag (KG)                         — 0 on bags saved before this migration
--   weight        NET material weight = gross − tare (KG)            — unchanged meaning: it was always the material weight,
--                                                                      so dispatches already made (DSP-2026-0001 …) and
--                                                                      dispatches.weight, the route card, the ledger and the
--                                                                      reconciliation keep exactly the figures they had
--   crates        optional number of crates in the package
--   note          optional note (e.g. "blue crate", "loose")
--   packed_at     when the package was first saved. A draft that is continued another day keeps the time of the bags packed
--                 earlier; only the new bags get the new time. Bags made before this migration get their dispatch's time.
--
-- The bag JSON the app sends gains optional keys: gross, tare, crates, note, packed_at. When gross is given the database works
-- out the net weight itself (gross − tare). An older app that sends only qty / weight keeps working exactly as before.

-- ------------------------------------------------------------ 1. columns
alter table dispatch_bags add column if not exists gross_weight numeric(12, 3);
alter table dispatch_bags add column if not exists tare_weight  numeric(12, 3) not null default 0;
alter table dispatch_bags add column if not exists crates       int;
alter table dispatch_bags add column if not exists note         text;
alter table dispatch_bags add column if not exists packed_at    timestamptz;

update dispatch_bags b set packed_at = d.created_at from dispatches d where d.dispatch_no = b.dispatch_no and b.packed_at is null;
alter table dispatch_bags alter column packed_at set default now();

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'dispatch_bags_tare_ok') then
    alter table dispatch_bags add constraint dispatch_bags_tare_ok
      check (tare_weight >= 0 and (gross_weight is null or gross_weight >= tare_weight) and (crates is null or crates >= 0));
  end if;
end $$;

-- ------------------------------------------------------------ 2. one bag of the form → the bag as it is saved
-- b: the bag from the app · p_qty: its checked quantity · p_weight: the weight worked out the old way (typed, or qty × kg/pc)
-- p_dispatch_no: the draft being saved again (its earlier bags keep their packed_at), null for a new dispatch
create or replace function _dispatch_bag_json(b jsonb, p_no int, p_qty int, p_weight numeric, p_ts timestamptz, p_dispatch_no text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_gross  numeric;
  v_tare   numeric;
  v_net    numeric;
  v_crates numeric;
  v_note   text := nullif(left(btrim(coalesce(b ->> 'note', '')), 200), '');
  v_at     timestamptz := coalesce(p_ts, now());
  v_prev   timestamptz;
begin
  begin
    v_gross  := nullif(btrim(coalesce(b ->> 'gross', '')), '')::numeric;
    v_tare   := coalesce(nullif(btrim(coalesce(b ->> 'tare', '')), '')::numeric, 0);
    v_crates := nullif(btrim(coalesce(b ->> 'crates', '')), '')::numeric;
  exception when others then
    raise exception 'Bag %: weights and crate count must be numbers.', p_no;
  end;

  if v_tare < 0 then raise exception 'Bag %: empty crate / bag weight cannot be negative.', p_no; end if;
  if v_crates is not null and (v_crates < 0 or v_crates <> trunc(v_crates)) then
    raise exception 'Bag %: crate count must be a whole number.', p_no;
  end if;
  v_tare := round(v_tare, 3);

  if coalesce(v_gross, 0) > 0 then
    v_gross := round(v_gross, 3);
    if v_tare > v_gross then
      raise exception 'Bag %: empty crate / bag weight (% KG) is more than the gross weight (% KG).', p_no, trim_scale(v_tare), trim_scale(v_gross);
    end if;
    v_net := round(v_gross - v_tare, 3);
    if v_net <= 0 then raise exception 'Bag %: net material weight must be more than zero.', p_no; end if;
  else
    -- no scale reading: the material weight is the one worked out before (typed or qty × kg per piece); gross follows from it
    v_net   := round(coalesce(p_weight, 0), 3);
    v_gross := case when v_tare > 0 then round(v_net + v_tare, 3) end;
  end if;

  -- a bag of a draft saved again keeps the time it was first packed (only a time this draft really has is accepted)
  if p_dispatch_no is not null and nullif(b ->> 'packed_at', '') is not null then
    begin
      select x.packed_at into v_prev from dispatch_bags x
       where x.dispatch_no = p_dispatch_no and x.packed_at = (b ->> 'packed_at')::timestamptz limit 1;
    exception when others then
      v_prev := null;
    end;
    if v_prev is not null then v_at := v_prev; end if;
  end if;

  return jsonb_build_object('no', p_no, 'qty', p_qty, 'weight', v_net, 'gross', v_gross, 'tare', v_tare,
                            'crates', v_crates::int, 'note', v_note, 'packed_at', v_at);
end $$;
revoke all on function _dispatch_bag_json(jsonb, int, int, numeric, timestamptz, text) from public, anon, authenticated;

-- ------------------------------------------------------------ 3. create_dispatch: patched in place (it carries the patches of 37 and 69)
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
    if position(p_to in d) > 0 then v_hit := true; continue; end if;     -- already patched
    if position(p_from in d) = 0 then continue; end if;
    execute replace(d, p_from, p_to);
    v_hit := true;
  end loop;
  if not v_hit then raise exception 'Could not patch function % (text not found).', p_name; end if;
end $$;

do $$ begin
  perform _patch_fn('create_dispatch',
    $f$v_bags := v_bags || jsonb_build_object('no', i, 'qty', q, 'weight', w);$f$,
    $f$v_bags := v_bags || _dispatch_bag_json(b, i, q, w, v_ts, null);$f$);
  perform _patch_fn('create_dispatch',
    $f$insert into dispatch_bags (dispatch_no, bag_no, qty, weight)$f$,
    $f$insert into dispatch_bags (dispatch_no, bag_no, qty, weight, gross_weight, tare_weight, crates, note, packed_at)$f$);
  perform _patch_fn('create_dispatch',
    $f$select v_no, (x ->> 'no')::int, (x ->> 'qty')::int, (x ->> 'weight')::numeric from jsonb_array_elements(v_bags) x;$f$,
    $f$select v_no, (x ->> 'no')::int, (x ->> 'qty')::int, (x ->> 'weight')::numeric, (x ->> 'gross')::numeric, coalesce((x ->> 'tare')::numeric, 0), (x ->> 'crates')::int, x ->> 'note', coalesce((x ->> 'packed_at')::timestamptz, v_ts) from jsonb_array_elements(v_bags) x;$f$);
end $$;

drop function _patch_fn(text, text, text);

-- ------------------------------------------------------------ 4. save_dispatch_draft (92) with the new bag fields
create or replace function save_dispatch_draft(
  p_dispatch_no text,
  p_fg_id       text,
  p_vehicle_no  text,
  p_date        date,
  p_bags        jsonb,
  p_ts          timestamptz default now()
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_ts    timestamptz := coalesce(p_ts, now());
  d       dispatches;
  fg      finished_goods;
  prod    products;
  v_bags  jsonb := '[]'::jsonb;
  b       jsonb;
  i       int := 0;
  q       int;
  w       numeric;
  v_tot_q int;
  v_tot_w numeric;
  v_tare  numeric;
  v_avail int;
begin
  perform _require_user();
  perform _require_write('dispatch');

  -- a new draft
  if coalesce(btrim(p_dispatch_no), '') = '' then
    return create_dispatch(p_fg_id, p_vehicle_no, p_date, 'Ready for Dispatch'::dispatch_status, p_bags, null, null, null, null, null, null, v_ts);
  end if;

  -- an existing draft: its bags are replaced by the ones on the form (bags packed earlier keep their packed_at)
  select * into d from dispatches where dispatch_no = p_dispatch_no for update;
  if not found then raise exception '% was not found.', p_dispatch_no; end if;
  if d.status <> 'Ready for Dispatch' then raise exception '% has already been dispatched, so it can no longer be changed.', p_dispatch_no; end if;
  if p_date is null then raise exception 'Dispatch date is required.'; end if;
  if p_bags is null or jsonb_typeof(p_bags) <> 'array' or jsonb_array_length(p_bags) = 0 then raise exception 'Add at least one bag.'; end if;
  select * into fg from finished_goods where id = d.fg_id for update;
  if not found then raise exception 'Finished goods lot missing.'; end if;
  select * into prod from products where id = fg.product_id;

  for b in select * from jsonb_array_elements(p_bags) loop
    i := i + 1;
    q := _assert_qty((b ->> 'qty')::numeric, format('Bag %s quantity', i));
    w := case when coalesce((b ->> 'weight')::numeric, 0) > 0 then round((b ->> 'weight')::numeric, 3) else round(q * coalesce(prod.finished_weight, 0), 3) end;
    v_bags := v_bags || _dispatch_bag_json(b, i, q, w, v_ts, d.dispatch_no);
  end loop;
  select coalesce(sum((x ->> 'qty')::int), 0), round(coalesce(sum((x ->> 'weight')::numeric), 0), 3), round(coalesce(sum((x ->> 'tare')::numeric), 0), 3)
    into v_tot_q, v_tot_w, v_tare from jsonb_array_elements(v_bags) x;

  -- what this draft may hold: the free stock plus what it holds already
  v_avail := fg.qty - fg.reserved_qty - fg.dispatched_qty + d.qty;
  if v_tot_q > v_avail then
    raise exception 'Dispatch quantity (%) exceeds the finished goods available for it (% PCS).', v_tot_q, v_avail;
  end if;

  update finished_goods set reserved_qty = reserved_qty - d.qty + v_tot_q where id = fg.id;
  delete from dispatch_bags where dispatch_no = d.dispatch_no;
  insert into dispatch_bags (dispatch_no, bag_no, qty, weight, gross_weight, tare_weight, crates, note, packed_at)
  select d.dispatch_no, (x ->> 'no')::int, (x ->> 'qty')::int, (x ->> 'weight')::numeric, (x ->> 'gross')::numeric,
         coalesce((x ->> 'tare')::numeric, 0), (x ->> 'crates')::int, x ->> 'note', coalesce((x ->> 'packed_at')::timestamptz, v_ts)
    from jsonb_array_elements(v_bags) x;
  update dispatches
     set qty        = v_tot_q,
         weight     = v_tot_w,
         date       = p_date,
         vehicle_no = case when btrim(coalesce(p_vehicle_no, '')) = '' then vehicle_no else upper(btrim(p_vehicle_no)) end
   where dispatch_no = d.dispatch_no;
  perform _log(v_ts, 'dispatch',
    format('%s draft saved — %s PCS in %s bags (%s KG net%s), not dispatched yet', d.dispatch_no, v_tot_q, jsonb_array_length(v_bags), trim_scale(v_tot_w),
           case when v_tare > 0 then format(', %s KG crates / bags deducted', trim_scale(v_tare)) else '' end),
    d.job_no);
  return d.dispatch_no;
end $$;
revoke all on function save_dispatch_draft(text, text, text, date, jsonb, timestamptz) from public, anon;
grant execute on function save_dispatch_draft(text, text, text, date, jsonb, timestamptz) to authenticated;
