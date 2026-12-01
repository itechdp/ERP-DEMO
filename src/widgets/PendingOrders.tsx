import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, Send } from 'lucide-react';
import { canSee, useAccess, Write } from '../auth/access';
import { useStore } from '../store/StoreContext';
import { useOrders } from '../salesmod/hooks';
import { Badge, Modal, go } from '../components/ui';
import { OrderItemsCell } from '../salesmod/OrderItems';
import type { OrderRow } from '../salesmod/types';
import { fmtDate, fmtNum, todayISO } from '../components/format';

const SHOWN = 8;

/**
 * Dashboard → Pending Sales Orders: the orders still waiting for production (Confirmed, or In Production with lines not sent yet),
 * soonest delivery first, each pending item on its own line. Orders go to production ONE ITEM AT A TIME (migration 97):
 * "Send to Production" on a one-item order opens Workflow → Cutting → New Job Card with that item; with several items left it first
 * asks which item. A sent item leaves this list; the order stays while it has items left, so the rest can be sent any later time.
 * Only for people who may see Sales Orders; the button only for those who may create job cards (Write on Cutting).
 */
export function PendingOrders() {
  const { canRead } = useAccess();
  if (!canRead('sales_orders')) return null;
  return <PendingOrdersCard />;
}

function PendingOrdersCard() {
  const { state, openAction } = useStore();
  const [choosing, setChoosing] = useState<OrderRow | null>(null);
  const send = (o: OrderRow) => {
    const left = o.items.filter((i) => !i.sent);
    if (left.length > 1) setChoosing(o);
    // one item left: straight to the New Job Card (before migration 97 there is no item list: the order alone, as before)
    else openAction({ kind: 'newJob', soNo: o.soNo, soItemId: left[0]?.id });
  };
  const { orders, loading, error, reload } = useOrders();
  // a job card made (or deleted) anywhere changes which items are pending: read the orders again
  const jobCount = useRef(state.jobs.length);
  useEffect(() => {
    if (jobCount.current === state.jobs.length) return;
    jobCount.current = state.jobs.length;
    void reload();
  }, [state.jobs.length, reload]);
  const party = canSee('party_names');
  const today = todayISO();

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
                return (
                  <tr key={o.id}>
                    <td>
                      <div className="mono strong">{o.soNo}</div>
                      <div className="sub">{fmtDate(o.soDate)}</div>
                    </td>
                    {party && <td>{o.customer || '—'}</td>}
                    <td>
                      <OrderItemsCell order={o} pendingOnly />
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
                        <button className="btn btn-primary btn-sm" onClick={() => send(o)} title={o.pendingLines > 1 ? `Choose which item of ${o.soNo} to send now` : `New job card for ${o.soNo}`}>
                          <Send size={14} /> Send to Production
                        </button>
                      </Write>
                    </td>
                  </tr>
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
      {choosing && (
        <PickItemModal
          order={choosing}
          onClose={() => setChoosing(null)}
          onPick={(itemId) => {
            setChoosing(null);
            openAction({ kind: 'newJob', soNo: choosing.soNo, soItemId: itemId });
          }}
        />
      )}
    </div>
  );
}

/** "Which item goes to production now?" — the order's items not sent yet, one to pick; the others stay pending for later */
function PickItemModal({ order, onClose, onPick }: { order: OrderRow; onClose: () => void; onPick: (itemId: number) => void }) {
  const left = order.items.filter((i) => !i.sent);
  const [pick, setPick] = useState(left[0]?.id ?? 0);
  const sent = order.items.filter((i) => i.sent);
  return (
    <Modal
      dialog
      open
      onClose={onClose}
      icon={Send}
      title={`Send to Production — ${order.soNo}`}
      subtitle={`${left.length} of ${order.items.length} items not sent yet. Pick ONE item for this job card; the others stay in Pending Sales Orders.`}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!pick} onClick={() => onPick(pick)}>
            <Send size={14} /> Open New Job Card
          </button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Item to send" style={{ display: 'grid', gap: 6, maxHeight: '50vh', overflowY: 'auto' }}>
        {left.map((it) => (
          <label
            key={it.id}
            className={`check ${pick === it.id ? 'on' : ''}`}
            style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }}
          >
            <input type="radio" name="so-item" checked={pick === it.id} onChange={() => setPick(it.id)} />
            <span className="muted text-xs" style={{ width: 22 }}>{it.lineNo}.</span>
            <span style={{ flex: 1 }}>
              <span className="strong">{it.product}</span>
              {(it.grade || it.size) && <span className="muted"> ({[it.grade, it.size].filter(Boolean).join(' · ')})</span>}
            </span>
            <span className="num nowrap">
              Qty: <b>{fmtNum(it.qty)}</b> {it.uom || 'PCS'}
            </span>
          </label>
        ))}
      </div>
      {sent.length > 0 && (
        <div className="text-xs muted" style={{ marginTop: 10 }}>
          Already sent: {sent.map((i) => `${i.product} (${i.jobNos})`).join(', ')}
        </div>
      )}
    </Modal>
  );
}
