-- ============================================================
-- 97 · Sales orders go to production line by line
-- ============================================================
-- A sales order with several items is sent to production one item at a time: each job card remembers WHICH line of the order it is
-- for (jobs.sales_order_item_id). A line with a job card counts as sent; the order stays in Dashboard → Pending Sales Orders while
-- it still has unsent lines, so the next item can be sent later the same day or any later day.
--   · jobs.sales_order_item_id           the order line a job card is for (optional; job cards without an order are unchanged)
--   · set_job_sales_order(job, so, item) links a job card to an order AND a line (the line must belong to that order)
--   · v_sales_order_items                + job_nos (job cards made for the line) and sent
--   · v_sales_orders                     + items (every line as JSON: product, qty, uom, sent, job_nos) and pending_lines / pending_qty
--   · v_jobs                             + sales_order_item_id
-- Deleting a job card makes its line pending again by itself (the link goes with the job card).
-- Job cards made before this migration are matched to their order's line by product (or to the only line of a one-line order).
-- Order lines can be changed only while the order is a Draft, and job cards are made only for Confirmed / In Production orders, so a
-- line's id never changes after a job card points to it. Needs 34, 62. Safe to run twice.

alter table jobs add column if not exists sales_order_item_id bigint references sales_order_items (id) on delete set null;
create index if not exists jobs_sales_order_item_idx on jobs (sales_order_item_id) where sales_order_item_id is not null;

-- ------------------------------------------------------------ link a job card to an order line
drop function if exists set_job_sales_order(text, text);
create or replace function set_job_sales_order(p_job_no text, p_so_no text, p_item_id bigint default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  o sales_orders;
begin
  perform _require_user();
  perform _require_write('cutting');
  if not exists (select 1 from jobs where job_no = p_job_no) then raise exception 'Job card % does not exist.', p_job_no; end if;
  if nullif(btrim(coalesce(p_so_no, '')), '') is null then
    update jobs set sales_order_no = null, sales_order_item_id = null where job_no = p_job_no;
    return;
  end if;
  select * into o from sales_orders where so_no = p_so_no;
  if not found then raise exception 'Sales order % does not exist.', p_so_no; end if;
  if o.status in ('Cancelled', 'Delivered', 'Draft') then raise exception 'Sales order % is % — job cards can be made only for a Confirmed or In Production order.', p_so_no, o.status; end if;
  if p_item_id is not null and not exists (select 1 from sales_order_items where id = p_item_id and order_id = o.id) then
    raise exception 'That item is not a line of sales order %.', p_so_no;
  end if;
  update jobs set sales_order_no = p_so_no, sales_order_item_id = p_item_id where job_no = p_job_no;
  if o.status = 'Confirmed' then
    update sales_orders set status = 'In Production' where id = o.id;
  end if;
end $$;
revoke all on function set_job_sales_order(text, text, bigint) from public, anon;
grant execute on function set_job_sales_order(text, text, bigint) to authenticated;

-- ------------------------------------------------------------ earlier job cards: find their line
-- 1) same product name as the job card's product, the earliest line not yet taken
do $$
declare r record; v_item bigint;
begin
  for r in
    select j.job_no, j.sales_order_no, lower(btrim(p.name)) as pname, lower(btrim(p.code)) as pcode
      from jobs j join products p on p.id = j.product_id
     where j.sales_order_no is not null and j.sales_order_item_id is null
     order by j.created_at, j.job_no
  loop
    select i.id into v_item
      from sales_order_items i join sales_orders o on o.id = i.order_id
     where o.so_no = r.sales_order_no and lower(btrim(i.product)) in (r.pname, r.pcode)
     order by (exists (select 1 from jobs x where x.sales_order_item_id = i.id)), i.line_no
     limit 1;
    if v_item is not null then update jobs set sales_order_item_id = v_item where job_no = r.job_no; end if;
  end loop;
end $$;
-- 2) a one-line order: the job card is for that line
update jobs j set sales_order_item_id = i.id
  from sales_orders o join sales_order_items i on i.order_id = o.id
 where j.sales_order_no = o.so_no and j.sales_order_item_id is null
   and (select count(*) from sales_order_items x where x.order_id = o.id) = 1;

-- ------------------------------------------------------------ views
create or replace view v_sales_order_items as
select i.id, i.order_id, o.so_no, i.line_no, i.product, i.grade, i.size, i.uom, i.qty,
       mask_num(i.rate, 'sales_rates') as rate, mask_num(round(i.qty * i.rate, 2), 'sales_rates') as amount,
       (select string_agg(j.job_no, ', ' order by j.created_at, j.job_no) from jobs j where j.sales_order_item_id = i.id) as job_nos,
       exists (select 1 from jobs j where j.sales_order_item_id = i.id) as sent
  from sales_order_items i join sales_orders o on o.id = i.order_id
 where _sales_visible();

create or replace view v_sales_orders as
select o.id, o.so_no, o.so_date, o.quotation_id, q.qt_no as quotation_no, o.ext_ref, o.delivery_date, o.payment_terms, o.delivery_terms, o.remarks,
       o.status, o.cancel_reason, o.legacy, o.created_by_name, o.created_at, o.updated_at,
       mask_text(o.customer, 'party_names') as customer,
       mask_text(o.contact,  'party_names') as contact,
       mask_text(o.phone,    'party_names') as phone,
       mask_text(o.email,    'party_names') as email,
       (select count(*)::int from sales_order_items i where i.order_id = o.id) as line_count,
       (select string_agg(i.product, ', ' order by i.line_no) from sales_order_items i where i.order_id = o.id) as products,
       (select sum(i.qty) from sales_order_items i where i.order_id = o.id) as total_qty,
       mask_num((select round(sum(i.qty * i.rate), 2) from sales_order_items i where i.order_id = o.id), 'sales_rates') as amount,
       -- every line, in order, with whether it has gone to production (no rates: those stay behind sales_rates in v_sales_order_items)
       coalesce((select jsonb_agg(jsonb_build_object(
                   'id', i.id, 'line_no', i.line_no, 'product', i.product, 'grade', i.grade, 'size', i.size, 'uom', i.uom, 'qty', i.qty,
                   'sent', exists (select 1 from jobs j where j.sales_order_item_id = i.id),
                   'job_nos', (select string_agg(j.job_no, ', ' order by j.created_at, j.job_no) from jobs j where j.sales_order_item_id = i.id))
                 order by i.line_no)
                   from sales_order_items i where i.order_id = o.id), '[]'::jsonb) as items,
       (select count(*)::int from sales_order_items i where i.order_id = o.id and not exists (select 1 from jobs j where j.sales_order_item_id = i.id)) as pending_lines,
       (select coalesce(sum(i.qty), 0) from sales_order_items i where i.order_id = o.id and not exists (select 1 from jobs j where j.sales_order_item_id = i.id)) as pending_qty
  from sales_orders o
  left join sales_quotations q on q.id = o.quotation_id
 where _sales_visible();

create or replace view v_jobs as
select j.job_no, j.product_id, j.planned_qty, j.material, j.od, j.due_date, j.priority, j.current_stage,
       j.piece_weight_g, j.die_no, j.machine_no, j.created_at,
       mask_text(j.customer, 'party_names') as customer,
       j.sales_order_no,
       j.sales_order_item_id
  from jobs j
 where is_active_user();

grant select on v_sales_orders, v_sales_order_items, v_jobs to authenticated;
revoke all on v_sales_orders, v_sales_order_items, v_jobs from anon;
