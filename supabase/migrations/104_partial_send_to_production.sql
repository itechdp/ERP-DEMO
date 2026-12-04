-- ============================================================
-- 104 · Send PART of a sales-order line to production
-- ============================================================
-- Needs 97. Safe to run twice. Changes no data: only two views and one small read-only helper are replaced.
--
-- Until now an order line counted as "sent" as soon as ONE job card was made for it — so sending 300 of a 500 PCS line made the
-- whole line disappear from Dashboard → Pending Sales Orders. Now a line counts what has really gone to production:
--   · sent_qty    = the pieces on the job cards made for the line (their Qty to Cut, added up)
--   · pending_qty = what is still to send (qty − sent_qty, never below 0)
--   · sent        = nothing left to send (sent_qty ≥ qty)
-- so a 500 PCS line with a 300 PCS job card stays on the list with 200 PCS pending, and "Send this item" sends the rest later.
-- Lines in KG / MTR / TON cannot be compared with job-card pieces: for them one job card still counts as sent (as before).
-- Deleting a job card gives its pieces back to the line by itself.

-- ------------------------------------------------------------ what has gone to production for one line
-- security definer: the views call it for people who may not read the jobs table itself (it only returns a piece count)
create or replace function _so_line_sent_qty(p_item bigint, p_qty numeric, p_uom text) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when upper(btrim(coalesce(p_uom, 'PCS'))) in ('PCS', 'NOS', 'SET', '')
      then coalesce((select sum(j.planned_qty) from jobs j where j.sales_order_item_id = p_item), 0)
    when exists (select 1 from jobs j where j.sales_order_item_id = p_item) then coalesce(p_qty, 0)
    else 0
  end;
$$;
revoke all on function _so_line_sent_qty(bigint, numeric, text) from public, anon;
grant execute on function _so_line_sent_qty(bigint, numeric, text) to authenticated;

-- ------------------------------------------------------------ views (the columns of 97 unchanged and in the same order; new ones at the end)
create or replace view v_sales_order_items as
select i.id, i.order_id, o.so_no, i.line_no, i.product, i.grade, i.size, i.uom, i.qty,
       mask_num(i.rate, 'sales_rates') as rate, mask_num(round(i.qty * i.rate, 2), 'sales_rates') as amount,
       (select string_agg(j.job_no, ', ' order by j.created_at, j.job_no) from jobs j where j.sales_order_item_id = i.id) as job_nos,
       (_so_line_sent_qty(i.id, i.qty, i.uom) >= i.qty and exists (select 1 from jobs j where j.sales_order_item_id = i.id)) as sent,
       _so_line_sent_qty(i.id, i.qty, i.uom) as sent_qty,
       greatest(i.qty - _so_line_sent_qty(i.id, i.qty, i.uom), 0) as pending_qty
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
       -- every line, in order, with how much of it has gone to production (no rates: those stay behind sales_rates in v_sales_order_items)
       coalesce((select jsonb_agg(jsonb_build_object(
                   'id', i.id, 'line_no', i.line_no, 'product', i.product, 'grade', i.grade, 'size', i.size, 'uom', i.uom, 'qty', i.qty,
                   'sent', p.sent_qty >= i.qty and p.has_job,
                   'sent_qty', p.sent_qty,
                   'pending_qty', greatest(i.qty - p.sent_qty, 0),
                   'job_nos', (select string_agg(j.job_no, ', ' order by j.created_at, j.job_no) from jobs j where j.sales_order_item_id = i.id))
                 order by i.line_no)
                   from sales_order_items i
                   cross join lateral (select _so_line_sent_qty(i.id, i.qty, i.uom) as sent_qty,
                                              exists (select 1 from jobs j where j.sales_order_item_id = i.id) as has_job) p
                  where i.order_id = o.id), '[]'::jsonb) as items,
       (select count(*)::int from sales_order_items i
         where i.order_id = o.id
           and not (_so_line_sent_qty(i.id, i.qty, i.uom) >= i.qty and exists (select 1 from jobs j where j.sales_order_item_id = i.id))) as pending_lines,
       (select coalesce(sum(greatest(i.qty - _so_line_sent_qty(i.id, i.qty, i.uom), 0)), 0) from sales_order_items i where i.order_id = o.id) as pending_qty
  from sales_orders o
  left join sales_quotations q on q.id = o.quotation_id
 where _sales_visible();

grant select on v_sales_orders, v_sales_order_items to authenticated;
revoke all on v_sales_orders, v_sales_order_items from anon;
