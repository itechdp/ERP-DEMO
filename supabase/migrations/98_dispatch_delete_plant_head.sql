-- ============================================================
-- 98 · Only the Plant Head deletes a dispatch — and may delete one that has left the plant
-- ============================================================
-- Workflow → Dispatch → Dispatch Register: the Delete button is for the Plant Head (and the Director, who has every right).
-- Supervisor, Operator, Accounts, QC and Viewer can no longer delete a dispatch, even with Write on Dispatch.
-- delete_dispatch now also deletes a dispatch that was already Dispatched (e.g. a test entry), and undoes all it did:
--   · Ready for Dispatch (a draft / packed): its pieces stop being held back            (finished_goods.reserved_qty − qty)
--   · Dispatched:  its pieces go back to available finished goods                      (finished_goods.dispatched_qty − qty)
--                  the quantity ledger gets a reversal line (Customer → Finished Goods)
--                  a job card that was fully dispatched is back at Finished Goods
--                  a sales order closed as Delivered by it is In Production again
--                  its Accounting sales-bill draft is removed — refused if that bill was already approved (posted)
--                  refused if customer returns already took those pieces back (the lot would go below zero)
-- The bags go with the dispatch (on delete cascade). Needs 07, 18, 25, 59, 62, 63, 79. Safe to run twice.

create or replace function _may_delete_dispatch() returns boolean
language sql stable security definer set search_path = public as $$
  select _is_system() or coalesce(current_app_role() in ('plant_head', 'director'), false);
$$;

create or replace function delete_dispatch(p_dispatch_no text, p_ts timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ts      timestamptz := coalesce(p_ts, now());
  d         dispatches;
  fg        finished_goods;
  v_so      text;
  v_ordered numeric;
  v_sent    numeric;
  v_posted  text;
begin
  perform _require_user();
  if not _may_delete_dispatch() then
    raise exception 'Only the Plant Head can delete a dispatch.' using errcode = '42501';
  end if;
  select * into d from dispatches where dispatch_no = p_dispatch_no for update;
  if not found then raise exception 'Dispatch % does not exist.', p_dispatch_no; end if;
  select * into fg from finished_goods where id = d.fg_id for update;

  if d.status <> 'Dispatched' then
    -- packed / draft: the held-back pieces are free again
    update finished_goods set reserved_qty = greatest(reserved_qty - d.qty, 0) where id = d.fg_id;
    delete from dispatches where dispatch_no = p_dispatch_no;
    perform _log(v_ts, 'dispatch', format('Dispatch %s deleted — %s PCS back to available finished goods', p_dispatch_no, d.qty), d.job_no);
    return;
  end if;

  -- ---------------------------------------------------------- it has left the plant
  if fg.id is not null and fg.dispatched_qty < d.qty then
    raise exception 'Dispatch % cannot be deleted: % PCS of % were already taken back as a customer return, so only % PCS are still counted as dispatched.',
      p_dispatch_no, d.qty - fg.dispatched_qty, d.fg_id, fg.dispatched_qty;
  end if;
  if to_regclass('public.acc_drafts') is not null then
    select coalesce(nullif(posted_no, ''), '#' || id) into v_posted from acc_drafts
     where source_type = 'dispatch' and source_id = p_dispatch_no and status = 'approved' limit 1;
    if v_posted is not null then
      raise exception 'Dispatch % cannot be deleted: its sales bill % is already posted in Accounting. Cancel that voucher first.', p_dispatch_no, v_posted;
    end if;
    delete from acc_drafts where source_type = 'dispatch' and source_id = p_dispatch_no and status <> 'approved';
  end if;

  update finished_goods set dispatched_qty = dispatched_qty - d.qty where id = d.fg_id;
  delete from dispatches where dispatch_no = p_dispatch_no;

  perform _ledger_entry(v_ts, d.job_no, 'Customer', 'Finished Goods', d.qty, 0,
                        format('Dispatch %s deleted — %s PCS back in finished goods', p_dispatch_no, d.qty), 'reversal');
  -- the job card is no longer fully dispatched
  update jobs set current_stage = 'finishedGoods' where job_no = d.job_no and current_stage = 'dispatched';
  -- a sales order this dispatch had completed is open again
  select sales_order_no into v_so from jobs where job_no = d.job_no;
  if v_so is not null then
    select coalesce(sum(i.qty), 0) into v_ordered from sales_order_items i join sales_orders o on o.id = i.order_id where o.so_no = v_so;
    select coalesce(sum(x.qty), 0) into v_sent from dispatches x join jobs j on j.job_no = x.job_no where j.sales_order_no = v_so and x.status = 'Dispatched';
    if v_sent < v_ordered then
      update sales_orders set status = 'In Production' where so_no = v_so and status = 'Delivered';
    end if;
  end if;
  perform _log(v_ts, 'dispatch', format('Dispatched %s deleted by the Plant Head — %s PCS back to available finished goods', p_dispatch_no, d.qty), d.job_no);
end $$;

revoke all on function _may_delete_dispatch() from public, anon;
grant execute on function _may_delete_dispatch() to authenticated;
revoke all on function delete_dispatch(text, timestamptz) from public, anon;
grant execute on function delete_dispatch(text, timestamptz) to authenticated;
