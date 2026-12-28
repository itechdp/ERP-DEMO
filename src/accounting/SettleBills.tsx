// The bills of a receipt / payment: every unpaid bill of the party, ticked and settled from the amount — oldest first.
import { fmtDate } from '../components/format';
import { inr, round2 } from './engine';
import type { Bill } from './types';

export interface OpenBill { bill: Bill; pending: number }

/** which bills the user has ticked in front of the others, and which are unticked */
export interface BillChoice { first: number[]; skip: number[] }

/** shares the amount over the bills: the ones the user ticked first, then the rest oldest first; an unticked bill gets nothing */
export function allocateBills(options: OpenBill[], amount: number, { first, skip }: BillChoice): Map<number, number> {
  const order = [...first.flatMap((id) => options.filter((o) => o.bill.id === id)), ...options.filter((o) => !first.includes(o.bill.id))];
  const out = new Map<number, number>();
  let left = round2(amount);
  for (const o of order) {
    if (left <= 0) break;
    if (skip.includes(o.bill.id)) continue;
    const pay = Math.min(left, o.pending);
    out.set(o.bill.id, pay);
    left = round2(left - pay);
  }
  return out;
}

export function BillSettlement({ options, amount, paid, onToggle, onAuto, disabled, emptyText }: { options: OpenBill[]; amount: number; paid: Map<number, number>; onToggle: (id: number, on: boolean) => void; onAuto?: () => void; disabled?: boolean; emptyText: string }) {
  const settled = round2([...paid.values()].reduce((s, v) => s + v, 0));
  const advance = round2(Math.max(amount - settled, 0));
  if (options.length === 0) return <div className="text-xs muted">{emptyText}</div>;
  return (
    <div>
      {onAuto && !disabled && (
        <div style={{ marginBottom: 8 }}>
          <button type="button" className="btn btn-sm" onClick={onAuto} disabled={!(amount > 0)} title="Clear the ticks and settle the oldest bills first">Allocate oldest first</button>
          <span className="text-xs muted" style={{ marginLeft: 8 }}>or tick a bill to settle it first</span>
        </div>
      )}
      <div className="table-wrap">
        <table className="tbl form-tbl compact">
          <thead>
            <tr>
              <th style={{ width: 40 }} />
              <th>Bill No.</th>
              <th>Bill Date</th>
              <th className="r">Bill Amount</th>
              <th className="r">Pending</th>
              <th className="r">Settled Now</th>
              <th className="r">Balance</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {options.map(({ bill, pending }) => {
              const now = paid.get(bill.id) ?? 0;
              const balance = round2(pending - now);
              const status = balance <= 0 ? 'Paid' : balance < bill.total ? 'Partly Paid' : 'Unpaid';
              return (
                <tr key={bill.id}>
                  <td>
                    <input type="checkbox" checked={now > 0} disabled={disabled || (now <= 0 && !(amount > 0))} onChange={(e) => onToggle(bill.id, e.target.checked)} aria-label={`Settle bill ${bill.no}`} />
                  </td>
                  <td className="mono strong">{bill.no}</td>
                  <td className="nowrap">{fmtDate(bill.date)}</td>
                  <td className="r num nowrap">{inr(bill.total)}</td>
                  <td className="r num nowrap">{inr(pending)}</td>
                  <td className="r num nowrap strong">{now > 0 ? inr(now) : '—'}</td>
                  <td className="r num nowrap">{inr(balance)}</td>
                  <td><span className={`badge ${status === 'Paid' ? 'b-green' : status === 'Partly Paid' ? 'b-amber' : 'b-red'}`}>{status}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="text-xs muted" style={{ marginTop: 8 }}>
        {amount > 0 ? `${inr(settled)} goes to bills${advance > 0 ? ` · ${inr(advance)} stays as an advance` : ''}.` : 'Enter the amount — it is settled against the oldest bills first.'}
      </div>
    </div>
  );
}
