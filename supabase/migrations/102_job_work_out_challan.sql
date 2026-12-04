-- ============================================================
-- 102 · Job Work Out: Delivery Challan numbering, several items per challan, plastic crates & packing boxes
-- ============================================================
-- Needs 57 (job_work_out). Safe to run twice. Entries already made (JWO-2026-0001 …) keep their number, item, quantity and status;
-- each becomes a one-item challan, with 0 crates and 0 boxes.
--
--  · Delivery Challan No. (job_work_out.challan_no): left blank on a new entry it is numbered from its own series,
--    JWO-DC-<year of the date given>-0001, 0002 …; a typed number is kept. A number another entry already has is refused.
--  · the items of a challan: job_work_out_items (item, qty, uom, and the quantity that came back). The entry's item / qty / uom
--    columns are kept up to date as a summary ("Brass Bush + 1 more", the total) so the reminders and older screens read as before.
--  · plastic crates and packing boxes: sent with the challan (crates_sent / boxes_sent), and returned (crates_returned /
--    boxes_returned, running totals — they may come back with the goods or later), with the party's return challan number.
--    Pending = sent − returned, per entry and per vendor (worked out by the app). Returned cannot be more than sent.
--  · receive_job_work_out(id, payload) marks the entry Received (or, once received, updates what came back) — set_job_work_out_status
--    still reopens / cancels as before.

-- ------------------------------------------------------------ 1. columns and items
alter table job_work_out add column if not exists crates_sent          int  not null default 0;
alter table job_work_out add column if not exists boxes_sent           int  not null default 0;
alter table job_work_out add column if not exists crates_returned      int  not null default 0;
alter table job_work_out add column if not exists boxes_returned       int  not null default 0;
alter table job_work_out add column if not exists party_return_challan text not null default '';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'job_work_out_containers_ok') then
    alter table job_work_out add constraint job_work_out_containers_ok check (
      crates_sent >= 0 and boxes_sent >= 0 and crates_returned >= 0 and boxes_returned >= 0
      and crates_returned <= crates_sent and boxes_returned <= boxes_sent);
  end if;
end $$;

create table if not exists job_work_out_items (
  out_id       bigint not null references job_work_out (id) on delete cascade,
  line_no      int    not null check (line_no > 0),
  item         text   not null check (btrim(item) <> ''),
  qty          numeric(12, 3) not null check (qty > 0),
  uom          text   not null default 'PCS',
  received_qty numeric(12, 3) check (received_qty is null or received_qty >= 0),
  primary key (out_id, line_no)
);
alter table job_work_out_items enable row level security;
revoke all on job_work_out_items from anon, authenticated;   -- read through v_job_work_out, written through the functions below

-- every entry made before this migration becomes a one-item challan
insert into job_work_out_items (out_id, line_no, item, qty, uom, received_qty)
select j.id, 1, j.item, j.qty, j.uom, j.received_qty from job_work_out j
 where not exists (select 1 from job_work_out_items i where i.out_id = j.id);

create index if not exists job_work_out_vendor_idx on job_work_out (vendor);

-- ------------------------------------------------------------ 2. the read model (as 57, plus the new fields at the end)
create or replace view v_job_work_out as
select id, out_no, out_date, mask_text(vendor, 'party_names') as vendor, contact, phone, job_no, item, process, qty, uom, challan_no, due_date, remind_days,
       mask_num(charges, 'purchase_rates') as charges, status, received_on, received_qty, remarks, created_by, created_at, updated_at,
       crates_sent, boxes_sent, crates_returned, boxes_returned, party_return_challan,
       coalesce((select jsonb_agg(jsonb_build_object('line', i.line_no, 'item', i.item, 'qty', i.qty, 'uom', i.uom, 'received_qty', i.received_qty) order by i.line_no)
                   from job_work_out_items i where i.out_id = j.id), '[]'::jsonb) as items
  from job_work_out j where is_active_user();
grant select on v_job_work_out to authenticated;
revoke all on v_job_work_out from anon;

-- ------------------------------------------------------------ 3. helpers
-- the next Delivery Challan number of a year: JWO-DC-2026-0001 …
create or replace function _next_jwo_dc_no(p_year int) returns text
language sql stable set search_path = public as $$
  select format('JWO-DC-%s-%s', p_year,
                lpad((coalesce(max(substr(challan_no, length(format('JWO-DC-%s-', p_year)) + 1)::int), 0) + 1)::text, 4, '0'))
    from job_work_out where challan_no ~ ('^JWO-DC-' || p_year || '-[0-9]+$');
$$;

-- the items of a payload, checked: [{item, qty, uom}, …] — or the single item / qty / uom an older app sends
create or replace function _jwo_items(p_payload jsonb) returns jsonb
language plpgsql immutable as $$
declare
  v_in  jsonb := p_payload -> 'items';
  v_out jsonb := '[]'::jsonb;
  l     jsonb;
  i     int := 0;
  v_q   numeric;
begin
  if v_in is null or jsonb_typeof(v_in) <> 'array' then
    v_in := jsonb_build_array(jsonb_build_object('item', p_payload ->> 'item', 'qty', p_payload ->> 'qty', 'uom', p_payload ->> 'uom'));
  end if;
  for l in select * from jsonb_array_elements(v_in) loop
    i := i + 1;
    if btrim(coalesce(l ->> 'item', '')) = '' then raise exception 'Item %: enter the item name.', i; end if;
    begin
      v_q := nullif(l ->> 'qty', '')::numeric;
    exception when others then
      raise exception 'Item %: the quantity must be a number.', i;
    end;
    if not (coalesce(v_q, 0) > 0) then raise exception 'Item %: enter the quantity.', i; end if;
    v_out := v_out || jsonb_build_object('line', i, 'item', btrim(l ->> 'item'), 'qty', round(v_q, 3), 'uom', coalesce(nullif(btrim(l ->> 'uom'), ''), 'PCS'));
  end loop;
  if i = 0 then raise exception 'Add at least one item.'; end if;
  return v_out;
end $$;

-- a whole number of crates / boxes (blank = 0)
create or replace function _jwo_count(p text, p_what text) returns int
language plpgsql immutable as $$
declare v numeric;
begin
  begin
    v := coalesce(nullif(btrim(coalesce(p, '')), '')::numeric, 0);
  exception when others then
    raise exception '% must be a whole number.', p_what;
  end;
  if v < 0 or v <> trunc(v) then raise exception '% must be a whole number.', p_what; end if;
  return v::int;
end $$;

-- ------------------------------------------------------------ 4. save (new / edit) — same signature as 57
create or replace function save_job_work_out(p_id bigint, p_payload jsonb, p_user text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_id     bigint := p_id;
  v_no     text   := btrim(coalesce(p_payload ->> 'out_no', ''));
  v_dc     text   := btrim(coalesce(p_payload ->> 'challan_no', ''));
  v_party  boolean := can_see_field('party_names');
  v_cost   boolean := can_see_field('purchase_rates');
  v_due    date    := nullif(p_payload ->> 'due_date', '')::date;
  v_date   date    := coalesce(nullif(p_payload ->> 'out_date', '')::date, current_date);
  v_items  jsonb;
  v_n      int;
  v_total  numeric;
  v_uoms   int;
  v_item   text;
  v_uom    text;
  v_crates int    := _jwo_count(p_payload ->> 'crates_sent', 'Plastic crates sent');
  v_boxes  int    := _jwo_count(p_payload ->> 'boxes_sent', 'Packing boxes sent');
  old      job_work_out;
  v_prev   jsonb;
begin
  perform _require_user();
  perform _require_write('job_work_out');
  if btrim(coalesce(p_payload ->> 'vendor', '')) = '' then raise exception 'Enter who the work is given to.'; end if;
  if v_due is not null and v_due < v_date then raise exception 'The due date cannot be before the date the work was given.'; end if;
  v_items := _jwo_items(p_payload);

  -- the summary kept on the entry: first item (+ how many more), the total, one unit or MIXED
  v_n := jsonb_array_length(v_items);
  select sum((x ->> 'qty')::numeric), count(distinct x ->> 'uom') into v_total, v_uoms from jsonb_array_elements(v_items) x;
  v_item := (v_items -> 0 ->> 'item') || case when v_n > 1 then format(' + %s more', v_n - 1) else '' end;
  v_uom  := case when v_uoms = 1 then v_items -> 0 ->> 'uom' else 'MIXED' end;

  if v_id is not null then
    select * into old from job_work_out where id = v_id for update;
    if not found then raise exception 'That entry no longer exists.'; end if;
    if v_crates < old.crates_returned then raise exception 'Crates sent (%) cannot be less than the % already returned.', v_crates, old.crates_returned; end if;
    if v_boxes < old.boxes_returned then raise exception 'Boxes sent (%) cannot be less than the % already returned.', v_boxes, old.boxes_returned; end if;
  end if;

  -- entry number (as 57)
  if v_no = '' then
    perform pg_advisory_xact_lock(hashtext('job_work_out_no'));
    select format('JWO-%s-%s', extract(year from current_date)::int, lpad((coalesce(max(substr(out_no, length(format('JWO-%s-', extract(year from current_date)::int)) + 1)::int), 0) + 1)::text, 4, '0'))
      into v_no from job_work_out where out_no ~ ('^JWO-' || extract(year from current_date)::int || '-[0-9]+$');
  end if;
  if exists (select 1 from job_work_out where lower(out_no) = lower(v_no) and id is distinct from p_id) then
    raise exception 'The number % already exists. Use a different number.', v_no;
  end if;

  -- Delivery Challan number: its own series on a new entry left blank; a number another entry has is refused
  -- (an older entry keeps whatever it had, even if two old entries share it, as long as it is not changed)
  if v_dc = '' and v_id is null then
    perform pg_advisory_xact_lock(hashtext('job_work_out_dc_no'));
    v_dc := _next_jwo_dc_no(extract(year from v_date)::int);
  end if;
  if v_dc <> '' and (v_id is null or lower(v_dc) <> lower(old.challan_no))
     and exists (select 1 from job_work_out where lower(challan_no) = lower(v_dc) and id is distinct from v_id) then
    raise exception 'Delivery Challan No. % is already used on another entry. Use a different number.', v_dc;
  end if;

  if v_id is null then
    insert into job_work_out (out_no, out_date, vendor, contact, phone, job_no, item, process, qty, uom, challan_no, due_date, remind_days, charges, remarks, created_by,
                              crates_sent, boxes_sent)
    values (v_no, v_date, btrim(p_payload ->> 'vendor'), btrim(coalesce(p_payload ->> 'contact', '')), btrim(coalesce(p_payload ->> 'phone', '')),
            nullif(btrim(coalesce(p_payload ->> 'job_no', '')), ''), v_item, btrim(coalesce(p_payload ->> 'process', '')), v_total, v_uom, v_dc, v_due,
            coalesce(nullif(p_payload ->> 'remind_days', '')::int, 2), case when v_cost then nullif(p_payload ->> 'charges', '')::numeric end,
            btrim(coalesce(p_payload ->> 'remarks', '')), coalesce(p_user, ''), v_crates, v_boxes)
    returning id into v_id;
  else
    update job_work_out set
           out_no = v_no, out_date = v_date, vendor = case when v_party then btrim(p_payload ->> 'vendor') else vendor end,
           contact = btrim(coalesce(p_payload ->> 'contact', '')), phone = btrim(coalesce(p_payload ->> 'phone', '')),
           -- the job card link is no longer on the form: an entry that had one keeps it unless the app sends another
           job_no = case when p_payload ? 'job_no' then nullif(btrim(coalesce(p_payload ->> 'job_no', '')), '') else job_no end,
           item = v_item, process = btrim(coalesce(p_payload ->> 'process', '')), qty = v_total, uom = v_uom, challan_no = v_dc, due_date = v_due,
           remind_days = coalesce(nullif(p_payload ->> 'remind_days', '')::int, 2),
           charges = case when v_cost then nullif(p_payload ->> 'charges', '')::numeric else charges end,
           remarks = btrim(coalesce(p_payload ->> 'remarks', '')),
           crates_sent = v_crates, boxes_sent = v_boxes, updated_at = now()
     where id = v_id;
  end if;

  -- the items: replaced by the ones on the form; what came back is kept for an item still on the same line with the same name
  select coalesce(jsonb_agg(jsonb_build_object('line', line_no, 'item', item, 'received_qty', received_qty)), '[]'::jsonb)
    into v_prev from job_work_out_items where out_id = v_id;
  delete from job_work_out_items where out_id = v_id;
  insert into job_work_out_items (out_id, line_no, item, qty, uom, received_qty)
  select v_id, (x ->> 'line')::int, x ->> 'item', (x ->> 'qty')::numeric, x ->> 'uom',
         (select (p ->> 'received_qty')::numeric from jsonb_array_elements(v_prev) p
           where (p ->> 'line')::int = (x ->> 'line')::int and lower(p ->> 'item') = lower(x ->> 'item'))
    from jsonb_array_elements(v_items) x;
  update job_work_out set received_qty = case when status = 'Received' then (select sum(coalesce(received_qty, qty)) from job_work_out_items where out_id = v_id) end
   where id = v_id;
  return v_id;
end $$;

-- ------------------------------------------------------------ 5. received back (or, once received, update what came back)
-- p_payload: received_on, party_return_challan, crates_returned, boxes_returned (running totals), items: [{line, received_qty}, …]
create or replace function receive_job_work_out(p_id bigint, p_payload jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  j        job_work_out;
  v_on     date;
  v_crates int := _jwo_count(p_payload ->> 'crates_returned', 'Crates returned');
  v_boxes  int := _jwo_count(p_payload ->> 'boxes_returned', 'Boxes returned');
  l        jsonb;
  v_q      numeric;
begin
  perform _require_user();
  perform _require_write('job_work_out');
  select * into j from job_work_out where id = p_id for update;
  if not found then raise exception 'That entry no longer exists.'; end if;
  if j.status = 'Cancelled' then raise exception '% is cancelled.', j.out_no; end if;
  v_on := coalesce(nullif(p_payload ->> 'received_on', '')::date, j.received_on, current_date);
  if v_on < j.out_date then raise exception 'Received on cannot be before the date the work was given (%).', to_char(j.out_date, 'DD-MM-YYYY'); end if;
  if v_on > current_date then raise exception 'Received on cannot be in the future.'; end if;
  if v_crates > j.crates_sent then raise exception 'Crates returned (%) cannot be more than the % sent.', v_crates, j.crates_sent; end if;
  if v_boxes > j.boxes_sent then raise exception 'Boxes returned (%) cannot be more than the % sent.', v_boxes, j.boxes_sent; end if;

  if jsonb_typeof(p_payload -> 'items') = 'array' then
    for l in select * from jsonb_array_elements(p_payload -> 'items') loop
      begin
        v_q := nullif(l ->> 'received_qty', '')::numeric;
      exception when others then
        raise exception 'The quantity received must be a number.';
      end;
      if v_q is not null and v_q < 0 then raise exception 'The quantity received cannot be negative.'; end if;
      update job_work_out_items set received_qty = v_q where out_id = j.id and line_no = (l ->> 'line')::int;
    end loop;
  end if;

  update job_work_out set
         status = 'Received',
         received_on = v_on,
         received_qty = (select sum(coalesce(received_qty, qty)) from job_work_out_items where out_id = j.id),
         party_return_challan = case when p_payload ? 'party_return_challan' then btrim(coalesce(p_payload ->> 'party_return_challan', '')) else party_return_challan end,
         crates_returned = v_crates,
         boxes_returned = v_boxes,
         updated_at = now()
   where id = j.id;
end $$;

-- reopening / cancelling (57) also forgets the per-item quantities that came back; the crates / boxes returned stay (they did come back)
create or replace function set_job_work_out_status(p_id bigint, p_status text, p_received_on date, p_received_qty numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_user();
  perform _require_write('job_work_out');
  if p_status not in ('Sent', 'Received', 'Cancelled') then raise exception 'Unknown status.'; end if;
  update job_work_out set
         status = p_status,
         received_on = case when p_status = 'Received' then coalesce(p_received_on, current_date) else null end,
         received_qty = case when p_status = 'Received' then coalesce(p_received_qty, qty) else null end,
         updated_at = now()
   where id = p_id;
  if not found then raise exception 'That entry no longer exists.'; end if;
  if p_status <> 'Received' then update job_work_out_items set received_qty = null where out_id = p_id; end if;
end $$;

revoke all on function _next_jwo_dc_no(int), _jwo_items(jsonb), _jwo_count(text, text) from public, anon, authenticated;
revoke all on function save_job_work_out(bigint, jsonb, text), receive_job_work_out(bigint, jsonb), set_job_work_out_status(bigint, text, date, numeric) from public, anon;
grant execute on function save_job_work_out(bigint, jsonb, text), receive_job_work_out(bigint, jsonb), set_job_work_out_status(bigint, text, date, numeric) to authenticated;
