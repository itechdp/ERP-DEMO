import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, Send } from 'lucide-react';
import { canSee, useAccess, Write } from '../auth/access';
import { useStore } from '../store/StoreContext';
import { useOrders } from '../salesmod/hooks';
import { Badge, go } from '../components/ui';
import { OrderItemsSummary, OrderItemsTable } from '../salesmod/OrderItems';
import type { OrderRow } from '../salesmod/types';
import { fmtDate, fmtNum, todayISO } from '../components/format';

const SHOWN = 8;

/**
 * Dashboard → Pending Sales Orders: the orders still waiting for production (Confirmed, or In Production with lines not sent yet),
 * soonest delivery first. The Pending Items cell is compact ("7 items" + the first name); a click opens the pending items as a table
 * under the row. Orders go to production ONE ITEM AT A TIME (migration 97): "Send to Production" on a one-item order opens
 * Workflow → Cutting → New Job Card with that item; with several items left it opens the item table, where each item has its own
 * "Send this item". A sent item leaves this list; the order stays while it has items left, so the rest can be sent any later time.
 * Only for people who may see Sales Orders; the button only for those who may create job cards (Write on Cutting).
 */
export function PendingOrders() {
  const { canRead } = useAccess();
  if (!canRead('sales_orders')) return null;
  return <PendingOrdersCard />;
}

function PendingOrdersCard() {
  const { state, openAction } = useStore();
  const party = canSee('party_names');
  const today = todayISO();
  // orders whose item table is open under their row
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const toggle = (id: number, on?: boolean) =>
    setOpen((cur) => {
      const n = new Set(cur);
      if (on ?? !n.has(id)) n.add(id);
      else n.delete(id);
      return n;
    });
  const send = (o: OrderRow) => {
    const left = o.items.filter((i) => !i.sent);
    // several items left: open the item table — each item has its own Send button
    if (left.length > 1) toggle(o.id, true);
    // one item left: straight to the New Job Card (before migration 97 there is no item list: the order alone, as before)
    else openAction({ kind: 'newJob', soNo: o.soNo, soItemId: left[0]?.id });
  };
  const cols = party ? 7 : 6;
  const { orders, loading, error, reload } = useOrders();
  // a job card made (or deleted) anywhere changes which items are pending: read the orders again
  const jobCount = useRef(state.jobs.length);
  useEffect(() => {
    if (jobCount.current === state.jobs.length) return;
    jobCount.current = state.jobs.length;
    void reload();
  }, [state.jobs.length, reload]);

  const pending = useMemo(
    () =>
      orders
        .filter((o) => (o.status === 'Confirmed' || o.status === 'In Production') && o.pendingLines > 0)
        .sort((a, b) => (a.deliveryDate ?? '9999').localeCompare(b.deliveryDate ?? '9999') || a.soNo.localeCompare(b.soNo)),
    [orders],
  );
  // job cards already made for each order
  const jobsOf = useMemo(() => {
    const m = new Map<string, number>();
    for (const j of state.jobs) if (j.salesOrderNo) m.set(j.salesOrderNo, (m.get(j.salesOrderNo) ?? 0) + 1);
    return m;
  }, [state.jobs]);

  return (
    <div className="card mb-lg">
      <div className="card-head">
        <div>
          <h3>Pending Sales Orders</h3>
          <div className="text-xs muted">Orders waiting for production — soonest delivery first</div>
        </div>
        <div className="right">
          {pending.length > 0 && <span className="chip">{fmtNum(pending.length)} pending</span>}
          <button className="btn btn-subtle btn-sm" onClick={() => go('sales-order')}>
            All orders
          </button>
        </div>
      </div>
      {loading && !orders.length ? (
        <div className="card-center-msg">Loading orders…</div>
      ) : error ? (
        <div className="card-center-msg">{error}</div>
      ) : pending.length === 0 ? (
        <div className="card-center-msg">
          <ClipboardList size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
          No sales orders are waiting for production.
        </div>
      ) : (
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Sales Order</th>
                {party && <th>Customer</th>}
                <th>Pending Items</th>
                <th className="r">Pending Qty</th>
                <th>Delivery</th>
                <th>Status</th>
                <th className="act" />
              </tr>
            </thead>
            <tbody>
              {pending.slice(0, SHOWN).map((o) => {
                const late = !!o.deliveryDate && o.deliveryDate < today;
                const jobs = jobsOf.get(o.soNo) ?? 0;
                const isOpen = open.has(o.id) && o.items.length > 0;
                return (
                  <Fragment key={o.id}>
                  <tr className={isOpen ? 'so-row-open' : undefined}>
                    <td>
                      <div className="mono strong">{o.soNo}</div>
                      <div className="sub">{fmtDate(o.soDate)}</div>
                    </td>
                    {party && <td>{o.customer || '—'}</td>}
                    <td>
                      <OrderItemsSummary order={o} pendingOnly open={isOpen} onToggle={() => toggle(o.id)} />
                    </td>
                    <td className="r num">{o.pendingQty ? fmtNum(o.pendingQty) : '—'}</td>
                    <td className="nowrap">
                      {o.deliveryDate ? fmtDate(o.deliveryDate) : '—'}
                      {late && <div className="sub"><span className="chip chip-hot">Overdue</span></div>}
                    </td>
                    <td>
                      <Badge status={o.status} />
                      {jobs > 0 && <div className="sub">{jobs} job card{jobs === 1 ? '' : 's'}</div>}
                    </td>
                    <td className="r nowrap">
                      <Write res="cutting">
                        <button className="btn btn-primary btn-sm" onClick={() => send(o)} title={o.pendingLines > 1 ? `Pick which item of ${o.soNo} to send now` : `New job card for ${o.soNo}`}>
                          <Send size={14} /> Send to Production
                        </button>
                      </Write>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="so-items-row">
                      <td colSpan={cols}>
                        <OrderItemsTable order={o} pendingOnly onSend={(it) => openAction({ kind: 'newJob', soNo: o.soNo, soItemId: it.id })} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {pending.length > SHOWN && (
            <div className="text-xs muted" style={{ padding: '10px 14px' }}>
              {pending.length - SHOWN} more — see <button className="link-btn" onClick={() => go('sales-order')}>all sales orders</button>.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
