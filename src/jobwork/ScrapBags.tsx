// Job Work In → Scrap / Rejection Return Details (migration 101): one row per scrap bag — a heading (picked from the usual ones or
// typed) and its weight — with the total underneath. Laid out like Dispatch's bag rows ("+ Add Bag").
import { useMemo } from 'react';
import { Plus, X } from 'lucide-react';
import { useStore } from '../store/StoreContext';
import type { ScrapBag } from '../store/types';

/** one scrap bag as typed; line: which item of a several-line receipt it belongs to (index into the receipt's lines) */
export interface ScrapRow {
  heading: string;
  weight: string;
  line?: number;
}

/** the usual headings; whatever was typed on earlier batches is offered too */
export const SCRAP_HEADINGS = ['End Piece', 'Rejection', 'Turning Chips / Chhini', 'Scale / Papdi', 'Burr / Flash', 'Cutting Scrap'];

export const blankScrap = (line?: number): ScrapRow => ({ heading: '', weight: '', ...(line != null ? { line } : {}) });
export const scrapRowsOf = (bags: ScrapBag[] | undefined): ScrapRow[] => (bags ?? []).map((b) => ({ heading: b.heading, weight: String(b.weight) }));

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** what the rows add up to: the filled ones, their total and a message for each row that cannot be saved */
export function scrapCheck(rows: ScrapRow[]) {
  const checked = rows.map((r) => {
    const empty = r.heading.trim() === '' && r.weight.trim() === '';
    const w = Number(r.weight);
    const err = empty ? null : !r.heading.trim() ? 'Enter the heading' : !(w > 0) ? 'Enter the weight' : r.heading.trim().length > 80 ? 'Heading too long' : null;
    return { ...r, empty, w, err };
  });
  const used = checked.filter((r) => !r.empty);
  return {
    errs: checked.map((r) => r.err),
    ok: used.every((r) => !r.err),
    used,
    total: r3(used.reduce((t, r) => t + (r.w > 0 ? r.w : 0), 0)),
    /** the bags as save_job_work_scrap takes them */
    payload: (line?: number) => used.filter((r) => line == null || (r.line ?? 0) === line).map((r) => ({ heading: r.heading.trim(), weight: r3(r.w) })),
  };
}

/** the same bags as saved (heading and weight, in order)? — then nothing needs saving */
export const sameScrap = (a: { heading: string; weight: number }[], b: ScrapBag[] | undefined) =>
  a.length === (b ?? []).length && a.every((x, i) => x.heading === b![i].heading && x.weight === b![i].weight);

export function ScrapBagsEditor({ rows, onChange, lines, received }: { rows: ScrapRow[]; onChange: (rows: ScrapRow[]) => void; lines?: string[]; received?: number }) {
  const { state } = useStore();
  const headings = useMemo(() => [...new Set([...SCRAP_HEADINGS, ...state.jobWork.flatMap((w) => (w.scrapBags ?? []).map((b) => b.heading))].filter(Boolean))], [state.jobWork]);
  const chk = scrapCheck(rows);
  const many = !!lines && lines.length > 1;
  const set = (i: number, patch: Partial<ScrapRow>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  // the next bag goes with the same item as the last one
  const add = () => onChange([...rows, blankScrap(many ? rows[rows.length - 1]?.line ?? 0 : undefined)]);

  return (
    <>
      <datalist id="jw-scrap-headings">
        {headings.map((h) => (
          <option key={h} value={h} />
        ))}
      </datalist>
      {rows.length === 0 ? (
        <div className="scrap-empty">
          <span className="muted">No scrap or rejection recorded.</span>
          <button type="button" className="btn btn-sm btn-soft" onClick={add}>
            <Plus size={14} /> Add Scrap Bag
          </button>
        </div>
      ) : (
        <div className="bag-scroll">
          <table className="bag-tbl big scrap-tbl">
            <thead>
              <tr>
                <th>Bag</th>
                <th>Heading / Category</th>
                {many && <th>For item</th>}
                <th>Scrap Weight (KG)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="muted">{i + 1}</td>
                  <td>
                    <input
                      className={`input ${chk.errs[i] === 'Enter the heading' || chk.errs[i] === 'Heading too long' ? 'bad' : ''}`}
                      list="jw-scrap-headings"
                      maxLength={80}
                      value={r.heading}
                      placeholder="Pick or type — e.g. End Piece"
                      autoFocus={i === rows.length - 1 && r.heading === '' && r.weight === ''}
                      onChange={(e) => set(i, { heading: e.target.value })}
                      aria-label={`Scrap bag ${i + 1} heading`}
                    />
                  </td>
                  {many && (
                    <td>
                      <select value={r.line ?? 0} onChange={(e) => set(i, { line: Number(e.target.value) })} aria-label={`Scrap bag ${i + 1} item`}>
                        {lines!.map((l, k) => (
                          <option key={k} value={k}>
                            {k + 1}. {l}
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td>
                    <input className={`input num ${chk.errs[i] === 'Enter the weight' ? 'bad' : ''}`} type="number" inputMode="decimal" min={0} step="any" value={r.weight} placeholder="0.000" onChange={(e) => set(i, { weight: e.target.value })} aria-label={`Scrap bag ${i + 1} weight`} />
                  </td>
                  <td>
                    <button type="button" className="icon-btn" title="Remove scrap bag" onClick={() => onChange(rows.filter((_, k) => k !== i))}>
                      <X size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={many ? 3 : 2}>
                  <button type="button" className="btn btn-sm btn-soft" onClick={add}>
                    <Plus size={14} /> Add Scrap Bag
                  </button>
                </td>
                <td className="strong num">
                  {chk.total.toFixed(3)} KG
                  <div className="sub">Total scrap{received && chk.total > 0 ? ` · ${r3((chk.total / received) * 100)}% of ${r3(received)} KG` : ''}</div>
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {!chk.ok && <div className="callout warn">Every scrap bag needs a heading and a weight above 0 — or remove the row.</div>}
    </>
  );
}
