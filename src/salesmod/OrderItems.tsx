import { CheckCircle2, ChevronDown, ChevronRight, Send } from 'lucide-react';
import { Write } from '../auth/access';
import { fmtNum } from '../components/format';
import type { OrderItem, OrderRow } from './types';

/**
 * Order items, two parts:
 *  · OrderItemsSummary — the compact cell in an order list: one item = its name and qty; several = "7 items" + the first name,
 *    a button that opens the item table under the row
 *  · OrderItemsTable   — that item table: #, item, grade, size, qty, production status, and (optionally) Send to Production per item
 * `pendingOnly` = only the items not (fully) sent to production yet (Dashboard → Pending Sales Orders), with what is still to send.
 * A line can go to production in parts (migration 104): 300 of 500 PCS sent leaves the line pending with 200 PCS.
 * Before migration 97 the order has no item list: the old comma-separated text is shown.
 */
const itemsOf = (o: OrderRow, pendingOnly: boolean) => (pendingOnly ? o.items.filter((i) => !i.sent) : o.items);
/** some of the line has gone to production, not all */
export const partSent = (it: { sent?: boolean; sentQty?: number }) => !it.sent && (it.sentQty ?? 0) > 0;
/** the quantity a list shows for a line: what is still to send (pending list) or the ordered quantity */
const qtyOf = (it: OrderItem, pendingOnly: boolean) => (pendingOnly ? it.pendingQty : it.qty);

export function OrderItemsSummary({ order, pendingOnly = false, open, onToggle }: { order: OrderRow; pendingOnly?: boolean; open: boolean; onToggle: () => void }) {
  if (!order.items.length) return <div className="clamp-2" title={order.products}>{order.products || '—'}</div>;
  const list = itemsOf(order, pendingOnly);
  const sent = order.items.length - order.pendingLines;
  if (list.length === 1) {
    const it = list[0];
    return (
      <div className="so-item-one">
        <div className="clamp-2 strong" title={it.product}>{it.product}</div>
        <div className="sub">
          Qty {fmtNum(qtyOf(it, pendingOnly))} {it.uom || 'PCS'}
          {pendingOnly && partSent(it) ? ` left of ${fmtNum(it.qty)} · ${fmtNum(it.sentQty)} sent` : ''}
          {pendingOnly && order.items.length > 1 ? ` · 1 of ${order.items.length} items left` : ''}
          {!pendingOnly && it.sent ? ' · sent' : ''}
        </div>
      </div>
    );
  }
  return (
    <button type="button" className={`so-items-btn${open ? ' on' : ''}`} onClick={onToggle} aria-expanded={open} title={open ? 'Hide the items' : 'Show the items as a table'}>
      {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      <span className="so-items-text">
        <span className="so-items-head">
          <span className="chip so-items-count">{list.length} items</span>
          {pendingOnly && sent > 0 && <span className="text-xs muted">{sent} sent</span>}
          {!pendingOnly && sent > 0 && <span className="text-xs muted">{sent} of {order.items.length} sent</span>}
        </span>
        <span className="clamp-1 so-items-first">
          {list[0].product}
          <span className="muted"> +{list.length - 1} more</span>
        </span>
      </span>
    </button>
  );
}

export function OrderItemsTable({ order, pendingOnly = false, onSend }: { order: OrderRow; pendingOnly?: boolean; onSend?: (it: OrderItem) => void }) {
  const list = itemsOf(order, pendingOnly);
  const total = list.reduce((t, i) => t + qtyOf(i, pendingOnly), 0);
  return (
    <div className="so-items-panel">
      <table className="tbl compact so-items-tbl">
        <thead>
          <tr>
            <th style={{ width: 36 }}>#</th>
            <th>Item</th>
            <th>Grade</th>
            <th>Size</th>
            <th className="r">{pendingOnly ? 'Qty to send' : 'Qty'}</th>
            <th>Production</th>
            {onSend && <th className="act" />}
          </tr>
        </thead>
        <tbody>
          {list.map((it) => (
            <tr key={it.id} className={it.sent ? 'is-sent' : undefined}>
              <td className="mono muted">{it.lineNo}</td>
              <td className="strong">{it.product}</td>
              <td>{it.grade || '—'}</td>
              <td className="nowrap">{it.size || '—'}</td>
              <td className="r num nowrap">
                {fmtNum(qtyOf(it, pendingOnly))} <span className="muted">{it.uom || 'PCS'}</span>
                {partSent(it) && <div className="sub">{pendingOnly ? `of ${fmtNum(it.qty)} ordered` : `${fmtNum(it.pendingQty)} still to send`}</div>}
              </td>
              <td className="nowrap">
                <LineStatus it={it} />
              </td>
              {onSend && (
                <td className="r nowrap">
                  {!it.sent && (
                    <Write res="cutting">
                      <button className="btn btn-subtle btn-sm" onClick={() => onSend(it)} title={`New job card for ${it.product} — ${fmtNum(it.pendingQty)} ${it.uom || 'PCS'}${partSent(it) ? ' still to send' : ''} (the quantity can be changed)`}>
                        <Send size={13} /> {partSent(it) ? `Send rest (${fmtNum(it.pendingQty)})` : 'Send this item'}
                      </button>
                    </Write>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
        {list.length > 1 && (
          <tfoot>
            <tr>
              <td />
              <td className="muted text-xs" colSpan={3}>
                {list.length} {pendingOnly ? 'pending ' : ''}items
              </td>
              <td className="r num strong nowrap">{fmtNum(total)}</td>
              <td colSpan={onSend ? 2 : 1} />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** a line's production status: Pending · Part sent (300 of 500, its job cards) · Sent (its job cards) */
export function LineStatus({ it }: { it: { sent?: boolean; sentQty?: number; qty: number | null; uom?: string; jobNos?: string } }) {
  if (it.sent)
    return (
      <span className="badge b-green" title={`Job card ${it.jobNos}`}>
        <CheckCircle2 size={12} /> Sent · {it.jobNos}
      </span>
    );
  if (partSent(it))
    return (
      <span className="badge b-amber" title={`Job card ${it.jobNos} — ${fmtNum(it.sentQty ?? 0)} of ${fmtNum(it.qty ?? 0)} ${it.uom || 'PCS'} sent`}>
        Part sent · {fmtNum(it.sentQty ?? 0)} of {fmtNum(it.qty ?? 0)}
        <span className="muted" style={{ fontWeight: 500 }}> · {it.jobNos}</span>
      </span>
    );
  return <span className="badge b-neutral">Pending</span>;
}
