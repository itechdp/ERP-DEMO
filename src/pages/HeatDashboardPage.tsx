import { useState } from 'react';
import { ArrowRight, BarChart3, CalendarClock, CalendarDays, Check, CircleCheck, Clock, FileText, Flame, History, LoaderCircle } from 'lucide-react';
import { useAccess } from '../auth/access';
import { Empty, JobLink, go } from '../components/ui';
import { fmtDateTimeShort, fmtTime, useFurnaces, type FurnaceLoad } from '../furnaces/service';
import { getProduct } from '../store/engine';
import { findMaterial } from '../store/materials';
import { useStore } from '../store/StoreContext';
import { DocMenu, listSpec, type ListDoc } from '../export/docOutput';
import { FORM_FORMATS } from '../export/xlsxSheet';

/**
 * Workflow → Heat Treatment → Dashboard: the furnaces as they stand now, the plan of jobs with their 1st and 2nd cycle, the two cycles of
 * the job picked from the plan, and the latest finished batches. Everything is read from the furnaces, furnace batches, jobs and products;
 * nothing is entered here (loading and completing stay on Planning and Furnace Management).
 */
type Period = 'today' | 'week' | 'all';
type State = 'Running' | 'Booked' | 'Done';
type Tone = 'run1' | 'run2' | 'booked' | 'done' | 'wait';

const DAY = 24 * 3600_000;
const stateOf = (l: FurnaceLoad, now: number): State => (l.releasedAt || Date.parse(l.endsAt) <= now ? 'Done' : Date.parse(l.startedAt) <= now ? 'Running' : 'Booked');
const cycleName = (n: 1 | 2) => (n === 2 ? 'Cycle 2' : 'Cycle 1');
/** when a finished batch really came out */
const outAt = (l: FurnaceLoad) => (l.releasedAt && Date.parse(l.releasedAt) < Date.parse(l.endsAt) ? l.releasedAt : l.endsAt);
const hours = (ms: number) => String(Math.round((ms / 3600_000) * 10) / 10);
/** the time alone when the batch starts and ends today, else with the date */
const span = (l: FurnaceLoad, now: number) => {
  const today = new Date(now).toDateString();
  const f = (at: string) => (new Date(at).toDateString() === today ? fmtTime(at) : fmtDateTimeShort(at));
  return `${f(l.startedAt)} – ${f(l.endsAt)}`;
};

/** the plant's box furnace: chimney, grey body with three knobs, the glowing door and two feet (dimmed when switched off) */
function FurnaceIcon({ off }: { off: boolean }) {
  return (
    <svg className="htd-art" viewBox="0 0 92 110" fill="none" stroke="#46566b" strokeWidth="3" strokeLinejoin="round" aria-hidden style={off ? { filter: 'grayscale(1)', opacity: 0.55 } : undefined}>
      <rect x="38" y="4" width="17" height="8" rx="2" fill="#aab4c0" />
      <rect x="41" y="12" width="11" height="22" fill="#c3cbd5" />
      <rect x="31" y="27" width="31" height="8" rx="2" fill="#aab4c0" />
      <rect x="4" y="34" width="84" height="58" rx="7" fill="#c3cbd5" />
      <rect x="19" y="40" width="62" height="46" rx="3" fill="#d5dbe3" />
      <rect x="27" y="49" width="46" height="29" rx="2" fill="#f97316" />
      <rect x="32" y="54" width="36" height="19" fill="#fbbf24" stroke="none" />
      <circle cx="11.5" cy="49" r="2.6" fill="#7f1d1d" strokeWidth="1.6" />
      <circle cx="11.5" cy="63" r="2.6" fill="#46566b" strokeWidth="1.6" />
      <circle cx="11.5" cy="76" r="2.6" fill="#46566b" strokeWidth="1.6" />
      <rect x="4" y="90" width="84" height="9" rx="3" fill="#7b8797" />
      <rect x="9" y="99" width="13" height="8" rx="2" fill="#7b8797" />
      <rect x="70" y="99" width="13" height="8" rx="2" fill="#7b8797" />
    </svg>
  );
}

export function HeatDashboardPage() {
  const { state, openTrace } = useStore();
  const { canRead } = useAccess();
  const fu = useFurnaces();
  const [period, setPeriod] = useState<Period>('today');
  const [picked, setPicked] = useState('');

  const now = fu.now;
  const since = period === 'all' ? 0 : new Date(now).setHours(0, 0, 0, 0) - (period === 'week' ? 6 * DAY : 0);
  // the furnace's name for a batch; a deleted furnace is still shown as "Furnace"
  const furnaceName = (id: number) => fu.furnaces.find((f) => f.id === id)?.name ?? 'Furnace';
  // what the cards and tables show about a job: product, grade and target temperature
  const info = (jobNo: string) => {
    const job = state.jobs.find((j) => j.jobNo === jobNo);
    const product = job ? getProduct(state, job.productId) : undefined;
    const jobWork = state.jobWork.find((w) => w.jobNo === jobNo);
    const rec = state.heatTreatment.find((r) => r.jobNo === jobNo);
    return {
      job,
      product,
      rec,
      name: jobWork?.itemName || product?.name || '—',
      grade: product ? findMaterial(product.material)?.grade ?? product.material : '—',
      target: Number(rec?.params.temperature ?? product?.htTemperature) || 0,
    };
  };

  // ------------------------------------------------------------ the plan: one line per job
  const open = state.heatTreatment.filter((r) => r.status !== 'Completed' && !r.params.auto && !r.params.skipped);
  const jobNos = [...new Set([...fu.loads.filter((l) => !l.releasedAt && Date.parse(l.endsAt) > now).map((l) => l.jobNo), ...fu.loads.filter((l) => Date.parse(l.endsAt) >= since).map((l) => l.jobNo), ...open.map((r) => r.jobNo)])];
  const plan = jobNos
    .map((jobNo) => {
      const loads = fu.loadsOfJob(jobNo).slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      const c1 = loads.filter((l) => l.setup === 1);
      const c2 = loads.filter((l) => l.setup === 2);
      const running = loads.find((l) => stateOf(l, now) === 'Running');
      const booked = loads.find((l) => stateOf(l, now) === 'Booked');
      const rec = info(jobNo).rec;
      const [status, tone, order]: [string, Tone, number] = running
        ? [`${cycleName(running.setup)} running`, running.setup === 2 ? 'run2' : 'run1', 0]
        : booked
          ? [`${cycleName(booked.setup)} booked`, 'booked', 1]
          : rec?.status === 'Completed'
            ? ['Completed', 'done', 3]
            : loads.length
              ? [`${cycleName(c2.length ? 2 : 1)} done`, 'done', 2]
              : ['Pending', 'wait', 2];
      return { jobNo, c1, c2, status, tone, order, latest: loads[loads.length - 1]?.startedAt ?? '' };
    })
    .sort((a, b) => a.order - b.order || b.latest.localeCompare(a.latest) || a.jobNo.localeCompare(b.jobNo));

  const chosen = plan.find((p) => p.jobNo === picked) ?? plan[0];

  // one batch per cell (the latest), written like "08:00 am – 04:00 pm"; the date and the earlier batches are shown on hover
  const day = (at: string) => new Date(at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  const cycleCell = (loads: FurnaceLoad[]) => {
    const l = loads[loads.length - 1];
    if (!l) return <span className="muted">–</span>;
    return (
      <span className="nowrap" title={loads.map((x) => `${day(x.startedAt)}: ${span(x, now)}`).join('\n')}>
        {fmtTime(l.startedAt)} – {fmtTime(l.endsAt)}
        {loads.length > 1 && <span className="muted"> +{loads.length - 1}</span>}
      </span>
    );
  };
  const recent = fu.loads
    .filter((l) => stateOf(l, now) !== 'Booked' && Date.parse(l.startedAt) >= since)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const periodName = period === 'today' ? 'Today' : period === 'week' ? 'Last 7 days' : 'All batches';
  const report = (): ListDoc => ({
    filename: 'Heat-Treatment-Daily-Report',
    title: `Heat Treatment — ${periodName}`,
    form: FORM_FORMATS.report,
    rows: recent.map((l) => ({ job: l.jobNo, product: info(l.jobNo).name, grade: info(l.jobNo).grade, furnace: furnaceName(l.furnaceId), cycle: cycleName(l.setup), start: fmtDateTimeShort(l.startedAt), end: fmtDateTimeShort(outAt(l)), qty: l.qty ?? '', temp: l.temperature ?? '', hardness: l.hardness, status: stateOf(l, now) })),
    cols: [{ label: 'Job No.', key: 'job' }, { label: 'Product', key: 'product', width: 26 }, { label: 'Material grade', key: 'grade', width: 22 }, { label: 'Furnace', key: 'furnace', width: 20 }, { label: 'Cycle', key: 'cycle' }, { label: 'Start', key: 'start', width: 18 }, { label: 'End', key: 'end', width: 18 }, { label: 'Qty (PCS)', key: 'qty', kind: 'num' }, { label: 'Temp. (°C)', key: 'temp', kind: 'num' }, { label: 'Hardness', key: 'hardness' }, { label: 'Status', key: 'status' }],
    totals: ['qty'],
  });
  // without a mouse: ↑ ↓ move between the jobs (the cycles below follow), Enter opens the job's full record
  const rowKey = (e: React.KeyboardEvent<HTMLTableRowElement>, jobNo: string) => {
    if (e.target !== e.currentTarget) return;
    const row = e.currentTarget;
    const next = (e.key === 'ArrowDown' ? row.nextElementSibling : e.key === 'ArrowUp' ? row.previousElementSibling : null) as HTMLElement | null;
    if (e.key === 'Enter') openTrace(jobNo);
    else if (next) next.focus();
    else return;
    e.preventDefault();
  };
  const statusIcon = (tone: Tone) => (tone === 'run1' ? <Flame size={14} /> : tone === 'run2' ? <LoaderCircle size={14} /> : tone === 'done' ? <CircleCheck size={14} /> : <Clock size={14} />);

  return (
    <div className="htd">
      <div className="htd-head">
        <div className="htd-head-text">
          <h1>Heat Treatment Dashboard</h1>
          <p>Furnace Status, Production Plan &amp; Cycle Tracking</p>
        </div>
        <select className="input" value={period} onChange={(e) => setPeriod(e.target.value as Period)} aria-label="Period">
          <option value="today">Today</option>
          <option value="week">Last 7 days</option>
          <option value="all">All time</option>
        </select>
        {canRead('production_planning') && (
          <button className="btn btn-primary" onClick={() => go('production-planning')}>
            <CalendarClock size={16} /> Plan Schedule
          </button>
        )}
      </div>

      {fu.furnaces.length === 0 ? (
        <div className="card"><Empty icon={Flame} title="No furnaces yet" text="Add the plant's furnaces in Furnace Management." /></div>
      ) : (
        <div className="htd-furnaces">
          {fu.furnaces.map((f) => {
            const run = f.active ? fu.runningIn(f.id) : null;
            const next = fu.loads.filter((l) => l.furnaceId === f.id && stateOf(l, now) === 'Booked').sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0];
            const tone = !f.active ? 'off' : run ? (run.setup === 2 ? 'run2' : 'run1') : 'free';
            const total = run ? Date.parse(run.endsAt) - Date.parse(run.startedAt) : 0;
            const gone = run ? Math.min(total, Math.max(0, now - Date.parse(run.startedAt))) : 0;
            const percent = total ? Math.round((gone / total) * 100) : 0;
            const status = !f.active ? 'Switched off' : run ? 'Running' : 'Available';
            return (
              <button type="button" key={f.id} className={`htd-furnace htd-${tone}`} onClick={() => (run ? setPicked(run.jobNo) : canRead('furnaces') && go('furnaces'))} title={run ? 'Show this job below' : 'Open Furnace Management'}>
                <span className="htd-fhead">
                  <b title={f.name}>{f.name}</b>
                </span>
                <span className="htd-fmain">
                <FurnaceIcon off={!f.active} />
                <span className="htd-finfo">
                <span className="htd-fstate">
                  <em><i />{status}</em>
                  {run && <span>{cycleName(run.setup)}</span>}
                </span>
                {run ? (
                  <>
                    <span className="htd-fline"><span>Job</span><b>{run.jobNo}</b></span>
                    <span className="htd-fline"><span>Time</span><b>{fmtTime(run.startedAt)} – {fmtTime(run.endsAt)}</b></span>
                    <span className="htd-fline"><span>Progress</span><b>{hours(gone)} / {hours(total)} hrs · {percent}%</b></span>
                    <span className="htd-bar"><i style={{ width: `${percent}%` }} /></span>
                  </>
                ) : (
                  <>
                    <span className="htd-fline"><span>Next job</span><b>{next ? next.jobNo : '–'}</b></span>
                    <span className="htd-fline"><span>Starts</span><b>{next ? fmtDateTimeShort(next.startedAt) : '–'}</b></span>
                  </>
                )}
                </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="card htd-plan">
        <div className="htd-plan-head">
          <h3><CalendarDays size={22} /> Heat Treatment Production Plan</h3>
          {recent.length > 0 && (
            <span className="htd-report">
              <DocMenu compact={false} label="Daily Report" title="Daily report" choices={[{ label: 'PDF', kind: 'pdf', build: (u) => listSpec(report(), u) }, { label: 'Excel', kind: 'excel', build: (u) => listSpec(report(), u) }]} />
            </span>
          )}
          {canRead('furnaces') && (
            <button className="btn" onClick={() => go('heat-treatment-history')}><FileText size={15} /> Batch History</button>
          )}
          {canRead('qc') && (
            <button className="btn" onClick={() => go('qc')}><Check size={15} /> QC Approval</button>
          )}
        </div>
        {plan.length === 0 ? (
          <Empty icon={Flame} title="Nothing for heat treatment" text="Jobs waiting for heat treatment and their furnace batches appear here." />
        ) : (
          <div className="htd-scroll">
            <table className="htd-grid">
              <thead>
                <tr><th>Sr. No.</th><th>Job No.</th><th>Product</th><th>Material Grade</th><th>Furnace</th><th>Cycle 1</th><th>Cycle 2</th><th>Status</th></tr>
              </thead>
              <tbody>
                {plan.map((p, i) => {
                  const x = info(p.jobNo);
                  const names = [...new Set([...p.c1, ...p.c2].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map((l) => furnaceName(l.furnaceId)))];
                  return (
                    <tr key={p.jobNo} className={chosen?.jobNo === p.jobNo ? 'htd-picked' : ''} tabIndex={0} onClick={() => setPicked(p.jobNo)} onFocus={() => setPicked(p.jobNo)} onKeyDown={(e) => rowKey(e, p.jobNo)}>
                      <td>{i + 1}</td>
                      <td className="htd-job"><JobLink jobNo={p.jobNo} /></td>
                      <td className="htd-left" title={`${x.name} — Enter opens the job`}>{x.name}</td>
                      <td>{x.grade}</td>
                      <td title={names.join('\n')}>{names[0] ?? '–'}{names.length > 1 && <span className="muted"> +{names.length - 1}</span>}</td>
                      <td>{cycleCell(p.c1)}</td>
                      <td>{cycleCell(p.c2)}</td>
                      <td><span className={`htd-pill htd-${p.tone}`}>{statusIcon(p.tone)} {p.status}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="htd-cols">
        <div className="card htd-panel">
          <div className="htd-panel-head"><h3><Clock size={19} /> Heat Treatment Details</h3>{chosen && <span className="sub">{chosen.jobNo}</span>}</div>
          {!chosen ? (
            <Empty icon={Clock} title="No job picked" text="Pick a job in the production plan." />
          ) : (
            <div className="htd-cycles">
              {([1, 2] as const).map((n) => {
                const list = n === 1 ? chosen.c1 : chosen.c2;
                // the batch going on now, else the latest one
                const l = list.find((y) => stateOf(y, now) === 'Running') ?? list[list.length - 1];
                const st = l ? stateOf(l, now) : null;
                const target = info(chosen.jobNo).target;
                const rows: [string, string][] = [
                  ['Start Time', l ? fmtTime(l.startedAt) : '–'],
                  ['End Time', l ? fmtTime(l.endsAt) : '–'],
                  ['Duration', l ? `${hours(l.durationMinutes * 60_000)} Hours` : '–'],
                  ['Target Temp', target ? `${target} °C` : '–'],
                  ['Actual Temp', l?.temperature != null ? `${l.temperature} °C` : '–'],
                ];
                return (
                  <div key={n} className={`htd-cycle htd-c${n}`}>
                    <div className="htd-cycle-head">
                      {n === 1 ? <Flame size={17} fill="currentColor" /> : <LoaderCircle size={17} />}
                      Cycle {n} – {n === 1 ? 'First' : 'Second'} Setup{l ? ` (${hours(l.durationMinutes * 60_000)} Hours)` : ''}
                    </div>
                    {rows.map(([k, v]) => (
                      <div key={k} className="htd-row"><span>{k}</span><span>:</span><span>{v}</span></div>
                    ))}
                    <div className="htd-row htd-row-status">
                      <span>Status</span>
                      <span />
                      <span className={`htd-pill htd-${st === 'Done' ? 'done' : st === 'Running' ? (n === 2 ? 'run2' : 'run1') : 'wait'}`}>
                        {st === 'Done' ? <CircleCheck size={15} /> : st === 'Running' ? <LoaderCircle size={15} /> : <Clock size={15} />}
                        {st === 'Done' ? 'Completed' : st ?? (n === 2 ? 'Not booked' : 'Pending')}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card htd-panel">
          <div className="htd-panel-head">
            <h3><History size={19} /> Batch History</h3>
            {canRead('furnaces') && (
              <button className="htd-viewall" onClick={() => go('heat-treatment-history')}>View All <ArrowRight size={15} /></button>
            )}
          </div>
          {recent.length === 0 ? (
            <Empty icon={BarChart3} title="No batches" text="Batches show here once they are in a furnace." />
          ) : (
            <ul className="htd-history">
              {recent.slice(0, 8).map((l) => (
                <li key={l.id}>
                  {stateOf(l, now) === 'Done' ? <CircleCheck className="htd-ok" size={20} /> : <Clock className="htd-going" size={20} />}
                  <JobLink jobNo={l.jobNo} />
                  <span>{info(l.jobNo).name}</span>
                  <span className="nowrap">{fmtDateTimeShort(outAt(l))}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
