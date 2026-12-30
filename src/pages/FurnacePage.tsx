import { useState } from 'react';
import { CheckCircle2, Flame, Pencil, Plus, Power, Timer, Trash2 } from 'lucide-react';
import { Write, currentUserName } from '../auth/access';
import { Empty, Field, JobLink, Modal, PageHeader } from '../components/ui';
import { fmtNum } from '../components/format';
import { AssignModal, leftToLoad, type WaitingBatch } from '../furnaces/AssignModal';
import { SkyIcon, SkyTime } from '../furnaces/SkyIcon';
import { deleteFurnace, fmtDateTimeShort, fmtLeft, fmtTime, isDayTime, releaseAndStartNext, saveFurnace, useFurnaces, type Furnace, type FurnaceLoad } from '../furnaces/service';
import { usePlan } from '../planning/usePlan';
import { clampPriority, jobPriority, priorityChip, priorityName } from '../planning/priority';
import { getJob, getProduct } from '../store/engine';
import { useStore } from '../store/StoreContext';
import { ListButtons } from '../export/docOutput';
import { FORM_FORMATS } from '../export/xlsxSheet';

const DAY = 24 * 3600 * 1000;
const midnight = (t: number) => new Date(new Date(t).setHours(0, 0, 0, 0)).getTime();

/** big timer ring: how much of the set time has gone, with the time left in the middle */
function Ring({ pct, big, small, tone }: { pct: number; big: string; small: string; tone: 'run' | 'free' | 'off' }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  return (
    <div className={`fring fring-${tone}`}>
      <svg viewBox="0 0 110 110" aria-hidden>
        <circle cx="55" cy="55" r={r} className="fring-track" />
        <circle cx="55" cy="55" r={r} className="fring-bar" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, pct)))} transform="rotate(-90 55 55)" />
      </svg>
      <div className="fring-text">
        <b>{big}</b>
        <span>{small}</span>
      </div>
    </div>
  );
}

/** today's 24 hours — night, day (6 AM – 6 PM), night — with the sun or moon at the time now; the bar is the time this furnace is busy, the striped part is reserved */
function DayStrip({ load, booked, now }: { load: FurnaceLoad | null; booked: FurnaceLoad[]; now: number }) {
  const start = midnight(now);
  const clip = (t: number) => Math.min(DAY, Math.max(0, t - start)) / DAY;
  const a = load ? clip(Date.parse(load.startedAt)) : 0;
  const b = load ? clip(Date.parse(load.endsAt)) : 0;
  return (
    <div className="fday" title="Today, 12 AM to 12 AM">
      <div className="fday-sky">
        <span style={{ left: `${clip(now) * 100}%` }}><SkyIcon at={now} size={15} /></span>
      </div>
      <div className="fday-track">
        <span className="fday-day" />
        {load && b > a && <span className="fday-busy" style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }} />}
        {booked.map((l) => {
          const from = clip(Date.parse(l.startedAt));
          const to = clip(Date.parse(l.endsAt));
          return to > from && <span key={l.id} className="fday-reserved" title={`Reserved: ${l.jobNo}`} style={{ left: `${from * 100}%`, width: `${(to - from) * 100}%` }} />;
        })}
        <span className="fday-now" style={{ left: `${clip(now) * 100}%` }} />
      </div>
      <div className="fday-scale">
        <span>12 AM</span>
        <span>6 AM</span>
        <span>12 PM</span>
        <span>6 PM</span>
        <span>12 AM</span>
      </div>
    </div>
  );
}

/**
 * Workflow → Furnace Management: a card per furnace (timer ring, the batch inside, today's strip, actions) and the queue of batches
 * waiting for a furnace, ranked as Heat Treatment Planning approved them. A furnace holds one batch at a time.
 */
export function FurnacePage() {
  const { state, toast, openAction } = useStore();
  const fu = useFurnaces();
  const plan = usePlan();
  const [renaming, setRenaming] = useState<Furnace | 'new' | null>(null);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState<{ furnaceId?: number; jobNo?: string } | null>(null);
  const [timerFor, setTimerFor] = useState<{ load: FurnaceLoad; furnace: Furnace } | null>(null);
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState<FurnaceLoad | null>(null);

  const act = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      await fu.refresh();
      toast({ kind: 'success', title: ok });
      return true;
    } catch (e) {
      toast({ kind: 'error', title: 'Could not update the furnaces', message: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  // the 2nd cycle is optional: a job whose 1st cycle holds all its pieces is not waiting, unless a 2nd was started and is not complete
  // (one is added from Heat Treatment → Planning → "Add 2nd cycle")
  const stillToLoad = (jobNo: string) => {
    const second = leftToLoad(state, fu, jobNo, undefined, 2);
    return leftToLoad(state, fu, jobNo).left > 0 || (second.loaded > 0 && second.left > 0);
  };

  // batches whose pieces are waiting at Heat Treatment and that are not in a furnace yet — by priority (1 Urgent first), then due date
  const queue = state.heatTreatment
    .filter((r) => r.status !== 'Completed' && !r.params.auto && !r.params.skipped && !fu.loadOfJob(r.jobNo) && stillToLoad(r.jobNo))
    .map((r) => ({ r, job: getJob(state, r.jobNo), ap: plan.find(r.jobNo, 'heatTreatment') }))
    .map((x) => ({ ...x, level: x.ap ? clampPriority(x.ap.rank) : jobPriority(x.job) }))
    .sort((a, b) => a.level - b.level || (a.job.dueDate || '9').localeCompare(b.job.dueDate || '9'));
  const waiting: WaitingBatch[] = queue.map((x) => ({ jobNo: x.r.jobNo, label: `${x.r.jobNo} · ${getProduct(state, x.job.productId).name} · ${fmtNum(x.r.input)} PCS` }));

  const running = fu.active.filter((f) => fu.runningIn(f.id)).length;
  const off = fu.furnaces.length - fu.active.length;
  const nextFree = fu.nextFreeAt();

  const openRename = (f: Furnace | 'new') => {
    setRenaming(f);
    setName(f === 'new' ? '' : f.name);
  };
  const saveName = async () => {
    const f = renaming === 'new' ? null : renaming;
    if (await act(() => saveFurnace(f?.id ?? null, name, f?.active ?? true), f ? 'Furnace updated' : 'Furnace added')) setRenaming(null);
  };

  // Complete = the job's Heat Treatment is done now, without waiting for the timer; its furnaces are freed by the database
  const completeHt = (jobNo: string) => openAction({ kind: 'stage', stage: 'heatTreatment', jobNo });
  // what completing would leave undone: pieces not loaded, or another batch of the job still booked or running
  const undone = (run: FurnaceLoad) => leftToLoad(state, fu, run.jobNo).left > 0 || fu.loadsOfJob(run.jobNo).some((l) => l.id !== run.id && !l.releasedAt && Date.parse(l.endsAt) > fu.now);

  // the running cycle is over; a booked 2nd cycle starts at once
  const release = (l: FurnaceLoad, done: string) =>
    act(async () => {
      if (await releaseAndStartNext(l, fu.loads, currentUserName())) toast({ kind: 'info', title: '2nd cycle started', message: `${l.jobNo} is now in its 2nd cycle.` });
    }, done);

  const add = (
    <Write res="furnaces">
      <button className="btn btn-primary" onClick={() => openRename('new')}>
        <Plus size={15} /> Add Furnace
      </button>
    </Write>
  );

  // loading or correcting a batch takes the whole page
  if (loading) return <AssignModal jobNo={loading.jobNo} furnaceId={loading.furnaceId} batches={waiting} fu={fu} onClose={() => setLoading(null)} onDone={async () => { setLoading(null); await fu.refresh(); }} />;
  if (timerFor) return <AssignModal edit={timerFor.load} fu={fu} onClose={() => setTimerFor(null)} onDone={async () => { setTimerFor(null); await fu.refresh(); }} />;

  return (
    <>
      <PageHeader eyebrow="Workflow" title="Furnace Management" actions={fu.furnaces.length > 0 ? <><ListButtons doc={() => ({ filename: 'Furnaces', title: 'Furnace Register', form: FORM_FORMATS.report, rows: fu.furnaces.map((f) => { const l = fu.runningIn(f.id); return { name: f.name, status: !f.active ? 'Switched off' : l ? 'Running' : 'Free', job: l?.jobNo ?? '', shift: l?.shift ?? '', cycle: l?.cycleNo ?? '', started: l?.startedAt ? fmtDateTimeShort(l.startedAt) : '', ends: l?.endsAt ? fmtDateTimeShort(l.endsAt) : '' }; }), cols: [{ label: 'Furnace', key: 'name', width: 22 }, { label: 'Status', key: 'status' }, { label: 'Job No.', key: 'job' }, { label: 'Shift', key: 'shift' }, { label: 'Cycle No.', key: 'cycle' }, { label: 'Started', key: 'started', width: 18 }, { label: 'Ends', key: 'ends', width: 18 }] })} />{add}</> : undefined} />
      {fu.furnaces.length === 0 ? (
        <div className="card">
          <Empty icon={Flame} title="No furnaces yet" text="Add the plant's furnaces here. Heat Treatment then waits for a free furnace before a batch can start." action={add} />
        </div>
      ) : (
        <>
          <div className="fstats">
            <div className={`fstat fsky ${isDayTime(fu.now) ? 'fsky-day' : 'fsky-night'}`}>
              <span>{isDayTime(fu.now) ? 'Day' : 'Night'}</span>
              <b><SkyIcon at={fu.now} size={30} /> {fmtTime(fu.now)}</b>
            </div>
            <div className="fstat">
              <span>Furnaces</span>
              <b>{fu.active.length}</b>
              {off > 0 && <small>{off} switched off</small>}
            </div>
            <div className="fstat fstat-run">
              <span>Running</span>
              <b>{running}</b>
            </div>
            <div className="fstat fstat-free">
              <span>Free now</span>
              <b>{fu.free.length}</b>
            </div>
            <div className={`fstat ${queue.length && !fu.free.length ? 'fstat-hold' : ''}`}>
              <span>Batches waiting</span>
              <b>{queue.length}</b>
              {queue.length > 0 && !fu.free.length && nextFree && <small>next furnace free at {fmtTime(nextFree)}</small>}
            </div>
          </div>

          <div className="fgrid">
            <div className="fcards">
              {fu.furnaces.map((f) => {
                const run = f.active ? fu.runningIn(f.id) : null;
                const job = run ? getJob(state, run.jobNo) : null;
                const rec = run ? state.heatTreatment.find((r) => r.jobNo === run.jobNo && r.status !== 'Completed') : undefined;
                const total = run ? Date.parse(run.endsAt) - Date.parse(run.startedAt) : 0;
                const pct = run && total > 0 ? (fu.now - Date.parse(run.startedAt)) / total : 0;
                const left = run ? Math.max(0, Math.round((Date.parse(run.endsAt) - fu.now) / 60000)) : 0;
                const tone = !f.active ? 'off' : run ? 'run' : 'free';
                // batches booked in this furnace for later (a 2nd cycle, or a load entered ahead), the next one first
                const booked = fu.loads.filter((l) => l.furnaceId === f.id && !l.releasedAt && Date.parse(l.startedAt) > fu.now).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
                // the time alone when it is today, else with its date
                const whenText = (at: string) => (midnight(Date.parse(at)) === midnight(fu.now) ? fmtTime(at) : fmtDateTimeShort(at));
                const cycleOf = (l: FurnaceLoad) => (l.setup === 2 ? '2nd cycle' : '1st cycle');
                return (
                  <div key={f.id} className={`fcard fcard-${tone}`}>
                    <div className="fcard-head">
                      <div>
                        <div className="fcard-name">{f.name}</div>
                        <div className="fcard-chips">
                          <span className={`chip ${tone === 'run' ? 'chip-run' : tone === 'free' ? 'chip-up' : 'chip-subtle'}`}>{tone === 'run' ? 'Running' : tone === 'free' ? 'Free' : 'Switched off'}</span>
                          {booked.length > 0 && <span className="chip chip-reserved">Reserved {whenText(booked[0].startedAt)} to {whenText(booked[0].endsAt)}</span>}
                          {run?.shift && <span className="chip chip-subtle">{run.shift} shift</span>}
                        </div>
                      </div>
                      <Write res="furnaces">
                        <div className="icon-actions">
                          <button className="icon-btn" title="Rename" aria-label={`Rename ${f.name}`} onClick={() => openRename(f)}>
                            <Pencil size={15} />
                          </button>
                          <button className="icon-btn" title={f.active ? 'Switch off' : 'Switch on'} aria-label={`Switch ${f.name}`} disabled={busy || !!run} onClick={() => void act(() => saveFurnace(f.id, f.name, !f.active), f.active ? 'Furnace switched off' : 'Furnace switched on')}>
                            <Power size={15} />
                          </button>
                          <button className="icon-btn danger" title="Delete (only if never used)" aria-label={`Delete ${f.name}`} disabled={busy || !!run} onClick={() => void act(() => deleteFurnace(f.id), 'Furnace deleted')}>
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </Write>
                    </div>

                    <div className="fcard-body">
                      <Ring
                        tone={tone}
                        pct={run ? pct : tone === 'free' ? 0 : 0}
                        big={run ? (left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${left}m`) : tone === 'free' ? 'FREE' : 'OFF'}
                        small={run ? 'time left' : tone === 'free' ? 'ready to load' : 'not in use'}
                      />
                      <div className="fcard-info">
                        {run && job ? (
                          <>
                            <div className="fcard-job">
                              <JobLink jobNo={run.jobNo} />
                            </div>
                            <div className="sub">
                              {getProduct(state, job.productId).name}
                              {rec ? ` · ${fmtNum(rec.input)} PCS` : ''}
                              {` · ${cycleOf(run)}`}
                              {run.cycleNo ? ` · cycle ${run.cycleNo}` : ''}
                            </div>
                            <div className="fcard-times">
                              <SkyTime at={run.startedAt} /> → <SkyTime at={run.endsAt} bold />
                            </div>
                            <div className="fcard-left">{fmtLeft(run.endsAt, fu.now)}</div>
                            {run.loadedBy && <div className="fcard-by">Loaded by {run.loadedBy}</div>}
                          </>
                        ) : tone === 'free' ? (
                          <div className="sub">{queue.length ? `${queue.length} batch${queue.length === 1 ? '' : 'es'} waiting for a furnace.` : 'No batch is waiting at Heat Treatment.'}</div>
                        ) : (
                          <div className="sub">Switched off — it is not offered for any batch.</div>
                        )}
                      </div>
                    </div>

                    <DayStrip load={run} booked={booked} now={fu.now} />

                    {booked.length > 0 && (
                      <div className="freserved">
                        {run && <div><i className="fkey fkey-run" />{cycleOf(run)} · {run.jobNo} until <SkyTime at={run.endsAt} /></div>}
                        {booked.slice(0, 3).map((l) => (
                          <div key={l.id}>
                            <i className="fkey fkey-reserved" />
                            <b>Reserved</b> · {l.jobNo} · {cycleOf(l)} · <SkyTime at={l.startedAt} date /> → <SkyTime at={l.endsAt} date />
                          </div>
                        ))}
                        {booked.length > 3 && <div>+ {booked.length - 3} more booked</div>}
                      </div>
                    )}

                    <div className="fcard-actions">
                      {run && rec && (
                        <Write res="heat_treatment">
                          <button className="btn btn-primary" disabled={busy} title="Complete this cycle, or the whole Heat Treatment" onClick={() => (run.setup === 1 || undone(run) ? setFinishing(run) : completeHt(run.jobNo))}>
                            <CheckCircle2 size={14} /> Complete
                          </button>
                        </Write>
                      )}
                      <Write res="furnaces">
                        {run ? (
                          <>
                            <button className="btn btn-subtle" disabled={busy} onClick={() => setTimerFor({ load: run, furnace: f })}>
                              <Timer size={14} /> Correct times
                            </button>
                            <button className="btn btn-subtle" disabled={busy} onClick={() => void release(run, 'Furnace released')}>
                              Release
                            </button>
                          </>
                        ) : (
                          tone === 'free' && (
                            <button className="btn btn-primary" disabled={busy || queue.length === 0} title={queue.length ? undefined : 'No batch is waiting at Heat Treatment'} onClick={() => setLoading({ furnaceId: f.id })}>
                              <Flame size={14} /> Load batch
                            </button>
                          )
                        )}
                      </Write>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="card fqueue">
              <div className="card-head">
                <div>
                  <h3>Waiting for a furnace</h3>
                  <div className="sub">Most urgent first</div>
                </div>
              </div>
              {queue.length === 0 ? (
                <div className="fqueue-empty">Nothing waiting. Batches appear here once their pieces reach Heat Treatment.</div>
              ) : (
                <ol className="fqueue-list">
                  {queue.map((x, i) => (
                    <li key={x.r.jobNo}>
                      <span className="fq-rank">{i + 1}</span>
                      <div className="fq-main">
                        <div className="fq-top">
                          <JobLink jobNo={x.r.jobNo} />
                          <b className="num nowrap">{fmtNum(x.r.input)} PCS</b>
                        </div>
                        <div>{getProduct(state, x.job.productId).name}</div>
                        <div className="fq-foot">
                          <div className="fq-tags">
                            <span className={priorityChip(x.level)}>{priorityName(x.level)}</span>
                            {x.ap ? <span className="chip chip-up">Approved</span> : plan.enforce ? <span className="chip chip-wait">Needs approval</span> : null}
                            {!fu.free.length && <span className="chip chip-wait">On hold</span>}
                            {x.job.dueDate && <span className="sub nowrap">Due {x.job.dueDate.slice(8, 10)}-{x.job.dueDate.slice(5, 7)}</span>}
                          </div>
                          <Write res="furnaces">
                            <button className="btn btn-subtle btn-sm" disabled={busy || fu.free.length === 0} title={fu.free.length ? undefined : 'No furnace is free'} onClick={() => setLoading({ jobNo: x.r.jobNo })}>
                              Load
                            </button>
                          </Write>
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </>
      )}

      {finishing && (
        <Modal
          dialog
          open
          onClose={() => setFinishing(null)}
          title={`Complete — ${finishing.jobNo}`}
          footer={
            <>
              <button className="btn" onClick={() => setFinishing(null)}>
                Cancel
              </button>
              {finishing.setup === 1 && (
                <Write res="furnaces">
                  <button className="btn" disabled={busy} onClick={() => { const l = finishing; setFinishing(null); void release(l, '1st cycle completed'); }}>
                    1st cycle only
                  </button>
                </Write>
              )}
              <button className="btn btn-primary" disabled={busy} onClick={() => { const l = finishing; setFinishing(null); completeHt(l.jobNo); }}>
                Whole Heat Treatment
              </button>
            </>
          }
        >
          {finishing.setup === 1 && (
            <p><b>1st cycle only:</b> this furnace is freed and the job stays at Heat Treatment. A booked 2nd cycle starts now.</p>
          )}
          <p><b>Whole Heat Treatment:</b> the job moves to the next process and all its furnaces are freed, including a booked 2nd cycle.</p>
          {leftToLoad(state, fu, finishing.jobNo).left > 0 && <div className="callout warn">{fmtNum(leftToLoad(state, fu, finishing.jobNo).left)} pieces of this job are not loaded yet.</div>}
        </Modal>
      )}
      {renaming && (
        <Modal
          dialog
          open
          onClose={() => setRenaming(null)}
          title={renaming === 'new' ? 'Add Furnace' : `Rename ${renaming.name}`}
          footer={
            <>
              <button className="btn" onClick={() => setRenaming(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy || !name.trim()} onClick={() => void saveName()}>
                Save
              </button>
            </>
          }
        >
          <Field label="Furnace name" required>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Furnace F-01 (Box)" autoFocus />
          </Field>
        </Modal>
      )}
    </>
  );
}
