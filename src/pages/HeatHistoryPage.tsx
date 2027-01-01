import { useState } from 'react';
import { ArrowLeft, History } from 'lucide-react';
import { Empty, JobLink, PageHeader, Search, go } from '../components/ui';
import { fmtDate, fmtNum, matches } from '../components/format';
import { usePaged } from '../components/Pager';
import { fmtTime, useFurnaces, type FurnaceLoad } from '../furnaces/service';
import { getProduct } from '../store/engine';
import { findMaterial } from '../store/materials';
import { useStore } from '../store/StoreContext';
import { ListButtons } from '../export/docOutput';
import { FORM_FORMATS } from '../export/xlsxSheet';

/**
 * Workflow → Heat Treatment → Batch History: every furnace batch ever saved, newest first, with the date and time it went in and came out.
 * Read only — batches are corrected or deleted on Heat Treatment → Planning.
 */
// a saved time as the day it falls on, written the way the other lists write dates
const date = (at: string) => fmtDate(toDay(at));
const toDay = (at: string) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** when the batch came out: the time it was released early, else its planned end */
const outAt = (l: FurnaceLoad) => (l.releasedAt && Date.parse(l.releasedAt) < Date.parse(l.endsAt) ? l.releasedAt : l.endsAt);
// how long the batch was in the furnace, as hours and minutes
const lasted = (l: FurnaceLoad) => {
  const mins = Math.max(0, Math.round((Date.parse(outAt(l)) - Date.parse(l.startedAt)) / 60_000));
  return `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ''}`;
};

export function HeatHistoryPage() {
  const { state } = useStore();
  const fu = useFurnaces();
  const [q, setQ] = useState('');
  const [furnace, setFurnace] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const rows = fu.loads
    .map((l) => {
      const job = state.jobs.find((j) => j.jobNo === l.jobNo);
      const product = job ? getProduct(state, job.productId) : undefined;
      return {
        l,
        name: state.jobWork.find((w) => w.jobNo === l.jobNo)?.itemName || product?.name || '—',
        grade: product ? findMaterial(product.material)?.grade ?? product.material : '—',
        furnace: fu.furnaces.find((f) => f.id === l.furnaceId)?.name ?? 'Furnace',
        cycle: l.setup === 2 ? '2nd' : '1st',
        status: l.releasedAt || Date.parse(l.endsAt) <= fu.now ? 'Done' : Date.parse(l.startedAt) <= fu.now ? 'Running' : 'Booked',
      };
    })
    .filter((x) => (!furnace || String(x.l.furnaceId) === furnace) && (!from || toDay(x.l.startedAt) >= from) && (!to || toDay(x.l.startedAt) <= to) && matches(q, x.l.jobNo, x.name, x.furnace, x.grade, x.l.cycleNo, x.l.hardness))
    .sort((a, b) => b.l.startedAt.localeCompare(a.l.startedAt));
  const pg = usePaged(rows, `${q}|${furnace}|${from}|${to}`);

  const report = () => ({
    filename: 'Heat-Treatment-Batch-History',
    title: 'Heat Treatment — Batch History',
    form: FORM_FORMATS.report,
    rows: rows.map((x) => ({ date: toDay(x.l.startedAt), job: x.l.jobNo, product: x.name, grade: x.grade, furnace: x.furnace, cycle: x.cycle, start: `${date(x.l.startedAt)} ${fmtTime(x.l.startedAt)}`, end: `${date(outAt(x.l))} ${fmtTime(outAt(x.l))}`, time: lasted(x.l), qty: x.l.qty ?? '', weight: x.l.weightKg ?? '', temp: x.l.temperature ?? '', hardness: x.l.hardness, shift: [x.l.shift, x.l.cycleNo].filter(Boolean).join(' · '), by: x.l.loadedBy, status: x.status })),
    cols: [{ label: 'Date', key: 'date', kind: 'date' as const }, { label: 'Job No.', key: 'job' }, { label: 'Product', key: 'product', width: 26 }, { label: 'Material grade', key: 'grade', width: 20 }, { label: 'Furnace', key: 'furnace', width: 22 }, { label: 'Cycle', key: 'cycle' }, { label: 'Start', key: 'start', width: 20 }, { label: 'End', key: 'end', width: 20 }, { label: 'Duration', key: 'time' }, { label: 'Qty (PCS)', key: 'qty', kind: 'num' as const }, { label: 'Weight (KG)', key: 'weight', kind: 'num' as const }, { label: 'Temp. (°C)', key: 'temp', kind: 'num' as const }, { label: 'Hardness', key: 'hardness' }, { label: 'Shift / cycle no.', key: 'shift', width: 16 }, { label: 'Loaded by', key: 'by', width: 18 }, { label: 'Status', key: 'status' }],
    totals: ['qty', 'weight'],
  });

  return (
    <>
      <PageHeader
        eyebrow="Workflow · Heat Treatment"
        title="Batch History"
        subtitle="Every heat treatment batch with its date and time, newest first."
        actions={
          <>
            <button className="btn btn-subtle" onClick={() => go('heat-treatment-dashboard')}>
              <ArrowLeft size={15} /> Back
            </button>
            {rows.length > 0 && <ListButtons doc={report} />}
          </>
        }
      />
      <div className="card">
        <div className="card-head" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <Search value={q} onChange={setQ} placeholder="Search job, product, furnace…" />
            <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" title="From date" style={{ maxWidth: 170 }} />
            <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" title="To date" style={{ maxWidth: 170 }} />
            <select className="input" value={furnace} onChange={(e) => setFurnace(e.target.value)} aria-label="Furnace" style={{ width: 'auto', minWidth: 200 }}>
              <option value="">All furnaces</option>
              {fu.furnaces.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </div>
          <div className="right text-xs muted">{rows.length} batch{rows.length === 1 ? '' : 'es'}</div>
        </div>
        {rows.length === 0 ? (
          <Empty icon={History} title="No batches" text="Every batch loaded into a furnace is kept here." />
        ) : (
          <div className="table-wrap">
            <table className="tbl compact">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Furnace / cycle</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Duration</th>
                  <th className="r">Qty</th>
                  <th className="r">Temp.</th>
                  <th>Hardness</th>
                  <th>Loaded by</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {pg.rows.map((x) => (
                  <tr key={x.l.id}>
                    <td>
                      <JobLink jobNo={x.l.jobNo} />
                      <div className="sub">{x.name} · {x.grade}</div>
                    </td>
                    <td>
                      <b>{x.furnace}</b>
                      <div className="sub">{x.cycle} cycle{x.l.cycleNo ? ` · no. ${x.l.cycleNo}` : ''}</div>
                    </td>
                    <td className="nowrap">{date(x.l.startedAt)}<div className="sub">{fmtTime(x.l.startedAt)}</div></td>
                    <td className="nowrap">{date(outAt(x.l))}<div className="sub">{fmtTime(outAt(x.l))}</div></td>
                    <td className="nowrap">{lasted(x.l)}</td>
                    <td className="r num nowrap">{x.l.qty != null ? `${fmtNum(x.l.qty)} PCS` : '—'}{x.l.weightKg != null && <div className="sub">{fmtNum(x.l.weightKg)} KG</div>}</td>
                    <td className="r num nowrap">{x.l.temperature != null ? `${x.l.temperature} °C` : '—'}</td>
                    <td>{x.l.hardness || '—'}</td>
                    <td>{x.l.loadedBy || '—'}</td>
                    <td><span className={`chip ${x.status === 'Running' ? 'chip-run' : x.status === 'Booked' ? 'chip-wait' : 'chip-up'}`}>{x.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pg.pager}
          </div>
        )}
      </div>
    </>
  );
}
