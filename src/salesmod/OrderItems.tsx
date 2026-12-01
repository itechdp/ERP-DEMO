import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { fmtNum } from '../components/format';
import type { OrderItem, OrderRow } from './types';

/** how many lines show before "Show all" */
const FOLD = 3;

/** one line: "Item Name — Qty: 500 PCS", greyed with a tick once a job card has been made for it */
function ItemLine({ it }: { it: OrderItem }) {
  const spec = [it.grade, it.size].filter(Boolean).join(' · ');
  return (
    <li style={{ display: 'flex', alignItems: 'baseline', gap: 6, lineHeight: 1.45, opacity: it.sent ? 0.6 : 1 }}>
      {it.sent && <CheckCircle2 size={12} style={{ color: 'var(--good)', flex: 'none', alignSelf: 'center' }} aria-label="Sent to production" />}
      <span style={{ textDecoration: it.sent ? 'line-through' : undefined }} title={it.sent ? `Sent to production — ${it.jobNos}` : undefined}>
        <span className="strong">{it.product}</span>
        {spec && <span className="muted"> ({spec})</span>}
        <span className="muted"> — Qty: </span>
        <span className="num">{fmtNum(it.qty)}</span>
        {it.uom && it.uom !== 'PCS' && <span className="muted"> {it.uom}</span>}
      </span>
    </li>
  );
}

/**
 * The Products cell of an order list: each line on its own row with its quantity. Long orders show the first lines and a
 * "Show all N items" toggle. `pendingOnly` lists only the lines not yet sent to production (Dashboard → Pending Sales Orders).
 * Before migration 97 the order has no item list: the old comma-separated text is shown.
 */
export function OrderItemsCell({ order, pendingOnly = false }: { order: OrderRow; pendingOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!order.items.length) return <>{order.products || '—'}</>;
  const list = pendingOnly ? order.items.filter((i) => !i.sent) : order.items;
  const sent = order.items.length - order.pendingLines;
  const shown = open || list.length <= FOLD + 1 ? list : list.slice(0, FOLD);
  return (
    <div style={{ minWidth: 200 }}>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {shown.map((it) => (
          <ItemLine key={it.id} it={it} />
        ))}
      </ul>
      {list.length > shown.length || open ? (
        <button type="button" className="link-btn text-xs" style={{ marginTop: 3 }} onClick={() => setOpen((x) => !x)}>
          {open ? 'Show less' : `Show all ${list.length} items (+${list.length - shown.length})`}
        </button>
      ) : null}
      {order.items.length > 1 && (
        <div className="text-xs muted" style={{ marginTop: 2 }}>
          {pendingOnly
            ? `${order.pendingLines} of ${order.items.length} items pending${sent ? ` · ${sent} sent` : ''}`
            : sent > 0
              ? `${sent} of ${order.items.length} items sent to production`
              : `${order.items.length} items`}
        </div>
      )}
    </div>
  );
}
