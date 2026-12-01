-- ============================================================
-- 95 · Delete a customer (Sales & Orders → Customers) or a supplier (Purchase → Supplier Master)
-- ============================================================
--   delete_customer(p_id) / delete_supplier(p_id) remove the record when nothing uses it, and return its name.
--   A customer / supplier that any document still points to (by link or by name) is NOT deleted: the call stops with a clear message
--   saying what uses it, e.g. "ABC Industries cannot be deleted — it is used on 2 sales orders and 1 job card. Switch it off instead."
--   What counts as "used":
--     · every table with a foreign key to customers / suppliers (found automatically, so new modules are covered too),
--       except links the database detaches on delete (ON DELETE SET NULL, e.g. an accounting ledger account made from the party)
--     · every document that only carries the party's name as text (67's list, plus a few more)
--   The 67 trigger and the foreign keys stay as a backstop. Needs 42, 67, 70. Safe to run twice.

-- friendly name of a table, for the message
create or replace function _party_doc_label(p_tbl text, p_n bigint) returns text
language sql immutable as $$
  select p_n || ' ' || case p_tbl
      when 'jobs' then 'job card'                 when 'dispatches' then 'dispatch'
      when 'sales_orders' then 'sales order'      when 'sales_quotations' then 'sales quotation'
      when 'main_dies' then 'die'                 when 'dimension_reports' then 'dimension report'
      when 'products' then 'product'              when 'sales_records' then 'sales record'
      when 'raw_material_lots' then 'raw material lot'
      when 'job_work_out' then 'job work out record'
      when 'purchase_orders' then 'purchase order' when 'purchase_invoices' then 'purchase invoice'
      when 'rfq_suppliers' then 'RFQ'             when 'supplier_quotations' then 'supplier quotation'
      when 'hardness_reports' then 'hardness report'
      when 'semi_stock_lots' then 'semi-finished stock lot'
      when 'acc_bills' then 'accounting bill'
      else replace(regexp_replace(p_tbl, 's$', ''), '_', ' ')
    end
    || case when p_n = 1 then '' when p_tbl = 'dispatches' then 'es' else 's' end
$$;

-- what still uses this customer / supplier: one row per table with the number of its rows
create or replace function _party_links(p_kind text, p_id bigint, p_name text) returns table (tbl text, n bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_master regclass := case p_kind when 'customer' then 'customers'::regclass else 'suppliers'::regclass end;
  r        record;
  v_n      bigint;
begin
  for r in
    with conds as (
      -- linked by foreign key (single-column keys)
      select c.conrelid::regclass::text as t, format('%I = %s', a.attname, p_id) as cond
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       where c.contype = 'f' and c.confrelid = v_master and array_length(c.conkey, 1) = 1
         and c.confdeltype not in ('n', 'd', 'c')          -- SET NULL / SET DEFAULT / CASCADE: the database handles those itself
         and c.conrelid <> v_master
      union all
      -- named as text only
      select x.t, format('lower(btrim(%I)) = lower(btrim(%L))', x.col, p_name)
        from (
          select pc.tbl as t, pc.col from _party_columns(p_kind) pc
          union all
          select * from (values ('hardness_reports', 'supplier'), ('semi_stock_lots', 'supplier'), ('acc_bills', 'party_name')) v (t, col) where p_kind = 'supplier'
          union all
          select * from (values ('acc_bills', 'party_name')) v (t, col) where p_kind = 'customer'
        ) x
       where exists (select 1 from information_schema.columns ic where ic.table_schema = 'public' and ic.table_name = x.t and ic.column_name = x.col)
         and coalesce(p_name, '') <> ''
    )
    select t, string_agg(distinct cond, ' or ') as where_sql from conds group by t order by t
  loop
    execute format('select count(*) from %s where %s', r.t, r.where_sql) into v_n;
    if v_n > 0 then
      tbl := r.t; n := v_n;
      return next;
    end if;
  end loop;
end $$;

-- the refusal message, or null when the party can go
create or replace function _party_delete_block(p_kind text, p_id bigint, p_name text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_list text[]; v_txt text;
begin
  select array_agg(_party_doc_label(l.tbl, l.n) order by l.n desc, l.tbl) into v_list from _party_links(p_kind, p_id, p_name) l;
  if v_list is null then return null; end if;
  v_txt := case when cardinality(v_list) = 1 then v_list[1]
                else array_to_string(v_list[1:cardinality(v_list) - 1], ', ') || ' and ' || v_list[cardinality(v_list)] end;
  return format('%s cannot be deleted — it is used on %s. Switch it off instead (Edit → %s), so it is no longer offered in forms while those documents keep it.',
                p_name, v_txt, case p_kind when 'customer' then 'Status: Switched off' else 'untick Active' end);
end $$;

create or replace function delete_customer(p_id bigint) returns text
language plpgsql security definer set search_path = public as $$
declare v_name text; v_block text;
begin
  perform _require_user();
  if not _may_edit_customers() then raise exception 'You do not have permission to delete customers.' using errcode = '42501'; end if;
  select name into v_name from customers where id = p_id for update;
  if not found then raise exception 'That customer no longer exists.'; end if;
  v_block := _party_delete_block('customer', p_id, v_name);
  if v_block is not null then raise exception '%', v_block using errcode = 'P0001'; end if;
  delete from customers where id = p_id;
  return v_name;
end $$;

create or replace function delete_supplier(p_id bigint) returns text
language plpgsql security definer set search_path = public as $$
declare v_name text; v_block text;
begin
  perform _require_user();
  if not (can_see_field('party_names') and has_write_access('suppliers')) then
    raise exception 'You do not have permission to delete suppliers.' using errcode = '42501';
  end if;
  select name into v_name from suppliers where id = p_id for update;
  if not found then raise exception 'That supplier no longer exists.'; end if;
  v_block := _party_delete_block('supplier', p_id, v_name);
  if v_block is not null then raise exception '%', v_block using errcode = 'P0001'; end if;
  delete from suppliers where id = p_id;
  return v_name;
end $$;

revoke all on function _party_doc_label(text, bigint), _party_links(text, bigint, text), _party_delete_block(text, bigint, text) from public, anon, authenticated;
revoke all on function delete_customer(bigint), delete_supplier(bigint) from public, anon;
grant execute on function delete_customer(bigint), delete_supplier(bigint) to authenticated;
