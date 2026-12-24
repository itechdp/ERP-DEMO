// The "Bill No." dropdown of a receipt / payment: the party's unpaid bills, each as the bill no. with "Pending ₹… · date" under it.
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { fmtDate } from '../components/format';
import { inr } from './engine';
import type { Bill } from './types';

/** the Bill No. dropdown: each option is the bill no. with "Pending ₹… · date" under it */
export function BillPicker({ options, value, onChange, disabled, bad, paying = 0, emptyText = 'No unpaid bills attached to this account' }: { options: { bill: Bill; pending: number }[]; value: number | null; onChange: (id: number | null) => void; disabled?: boolean; bad?: boolean; emptyText?: string; paying?: number }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [open]);
  const cur = options.find((o) => o.bill.id === value);
  return (
    <div className="acct-pick" ref={ref}>
      <button type="button" className={`input acct-pick-trigger ${bad ? 'bad' : ''}`} disabled={disabled} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className={`nm ${cur ? '' : 'muted'}`}>{cur ? <><b className="mono">{cur.bill.no}</b> <span className="muted">· {inr(Math.max(cur.pending - paying, 0))} pending</span></> : 'Select bill no.'}</span>
        <ChevronDown size={15} className="muted" />
      </button>
      {open && (
        <div className="acct-pick-pop">
          <div className="acct-pick-list" role="listbox">
            {value != null && (
              <button type="button" className="acct-pick-row" onClick={() => { onChange(null); setOpen(false); }}>
                <span className="muted" style={{ fontSize: 13 }}>— No bill (keep as advance) —</span>
              </button>
            )}
            {options.length === 0 ? (
              <div className="acct-pick-empty">{emptyText}</div>
            ) : (
              options.map((o) => (
                <button key={o.bill.id} type="button" role="option" aria-selected={o.bill.id === value} className={`acct-pick-row ${o.bill.id === value ? 'on' : ''}`} onClick={() => { onChange(o.bill.id); setOpen(false); }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <div className="tt mono">{o.bill.no}</div>
                    <div className="ss">Pending {inr(o.pending)} · {fmtDate(o.bill.date)}</div>
                  </span>
                  {o.bill.id === value && <Check size={14} color="var(--primary)" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

