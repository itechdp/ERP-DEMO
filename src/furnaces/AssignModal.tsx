import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { currentUserName } from '../auth/access';
import { Field, NumInput, PageHeader } from '../components/ui';
import { fmtNum } from '../components/format';
import { getProduct } from '../store/engine';
import { useStore } from '../store/StoreContext';
import { saveBatch, saveCycles, toLocalInput, type FurnaceLoad, type useFurnaces } from './service';
import { SkyTime } from './SkyIcon';

type Fu = ReturnType<typeof useFurnaces>;
export interface WaitingBatch {
  jobNo: string;
  label: string;
}

/**
 * The pieces of a job still to load in a cycle. 1st cycle: what reached Heat Treatment, less what 1st-cycle batches hold.
 * 2nd cycle: what went through the 1st, less what already has its 2nd.
 */
export function leftToLoad(state: ReturnType<typeof useStore>['state'], fu: Fu, jobNo: string, ignoreLoadId?: number, setup: 1 | 2 = 1) {
  const inCycle = (n: 1 | 2) => fu.loadsOfJob(jobNo).filter((l) => l.setup === n && l.id !== ignoreLoadId).reduce((t, l) => t + (l.qty ?? 0), 0);
  const total = setup === 1 ? state.heatTreatment.find((r) => r.jobNo === jobNo)?.input ?? 0 : inCycle(1);
  const loaded = inCycle(setup);
  return { total, loaded, left: Math.max(0, total - loaded) };
}

/** the usual length of one furnace cycle */
const CYCLE_HOURS = '8';
const addHours = (from: string, hours: string) => {
  const t = new Date(from).getTime();
  const h = Number(hours);
  return Number.isNaN(t) || !(h > 0) ? '' : toLocalInput(t + h * 3600_000);
};
const hoursBetween = (from: string, to: string) => {
  const h = (new Date(to).getTime() - new Date(from).getTime()) / 3600_000;
  return h > 0 ? String(Math.round(h * 100) / 100) : '';
};
const shiftOf = (d: Date): 'AM' | 'PM' => (d.getHours() < 12 ? 'AM' : 'PM');
const timeError = (start: string, end: string) => (!start || !end ? 'Enter the start time and the hours' : new Date(end) <= new Date(start) ? 'The end must be after the start' : null);
const skyHint = (v: string, note?: string) => (v ? <><SkyTime at={new Date(v).getTime()} date />{note ? ` · ${note}` : ''}</> : note);
/** the cycle a new batch of this job belongs to: the 2nd once every piece has been through the 1st */
const cycleDue = (state: ReturnType<typeof useStore>['state'], fu: Fu, jobNo: string): 1 | 2 => (leftToLoad(state, fu, jobNo).left === 0 && leftToLoad(state, fu, jobNo, undefined, 2).left > 0 ? 2 : 1);
/** a 2nd cycle booked on its own starts when the 1st ends */
const firstEnd = (fu: Fu, jobNo: string) => fu.loadsOfJob(jobNo).filter((l) => l.setup === 1).map((l) => l.endsAt).sort().pop();

/**
 * Load a batch into a furnace — or correct one that was entered. A job can go into several batches (4,500 pieces as 1,500 + 1,500 + 1,500), each with
 * its own furnace, pieces (nags), weight and times. The end time fills itself from the start time and the hours of the cycle. The 2nd cycle of the
 * same pieces is optional: switch on "Needs a 2nd cycle" and it is booked with the 1st, starting when the 1st ends. A furnace cannot have two batches at the same time (the database says which).
 */
export function AssignModal({ jobNo, furnaceId, batches, edit, fu, onClose, onDone }: { jobNo?: string; furnaceId?: number; batches?: WaitingBatch[]; edit?: FurnaceLoad; fu: Fu; onClose: () => void; onDone: () => void | Promise<void> }) {
  const { state, toast } = useStore();
  const [job, setJob] = useState(edit?.jobNo ?? jobNo ?? batches?.[0]?.jobNo ?? '');
  const [fid, setFid] = useState(String(edit?.furnaceId ?? furnaceId ?? fu.free[0]?.id ?? fu.active[0]?.id ?? ''));
  const setup: 1 | 2 = edit?.setup ?? cycleDue(state, fu, job);
  const startFor = (j: string) => {
    const after = cycleDue(state, fu, j) === 2 ? firstEnd(fu, j) : undefined;
    return toLocalInput(after ?? new Date());
  };
  const [start, setStart] = useState(() => (edit ? toLocalInput(edit.startedAt) : startFor(job)));
  const [hours, setHours] = useState(() => (edit ? hoursBetween(edit.startedAt, edit.endsAt) : CYCLE_HOURS));
  /** null = start + hours; a value = an end time typed by hand */
  const [endTyped, setEndTyped] = useState<string | null>(edit ? toLocalInput(edit.endsAt) : null);
  const [shiftTyped, setShiftTyped] = useState<'' | 'AM' | 'PM' | null>(edit?.shift ?? null);
  const [second, setSecond] = useState(false);
  /** null = the same furnace as the 1st cycle */
  const [fid2Typed, setFid2] = useState<string | null>(null);
  const fid2 = fid2Typed ?? fid;
  const [start2Typed, setStart2Typed] = useState<string | null>(null);
  const [hours2, setHours2] = useState(CYCLE_HOURS);
  const [end2Typed, setEnd2Typed] = useState<string | null>(null);
  const [temp2, setTemp2] = useState('');
  const [cycle, setCycle] = useState(edit?.cycleNo ?? '');
  const room = leftToLoad(state, fu, job, edit?.id, setup);
  const [qty, setQty] = useState(edit?.qty != null ? String(edit.qty) : room.left ? String(room.left) : '');
  const [weight, setWeight] = useState(edit?.weightKg != null ? String(edit.weightKg) : '');
  const [temp, setTemp] = useState(edit?.temperature != null ? String(edit.temperature) : '');
  const [hardness, setHardness] = useState(edit?.hardness ?? '');
  const [remarks, setRemarks] = useState(edit?.remarks ?? '');
  const [busy, setBusy] = useState(false);
  // a page of its own: start at the top, with the cursor in the first field
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    form.current?.querySelector<HTMLElement>('select, input')?.focus({ preventScroll: true });
  }, []);

  const end = endTyped ?? addHours(start, hours);
  const shift = shiftTyped ?? (start ? shiftOf(new Date(start)) : '');
  const jobCard = state.jobs.find((j) => j.jobNo === job);
  const both = !edit && setup === 1 && second;
  const start2 = start2Typed ?? end;
  const end2 = end2Typed ?? addHours(start2, hours2);

  const q = Number(qty);
  const qtyErr = qty === '' ? null : !(q > 0) || !Number.isInteger(q) ? 'A whole number above 0' : q > room.left ? `Only ${fmtNum(room.left)} left to load` : null;
  const timeErr = timeError(start, end);
  const time2Err = !both ? null : timeError(start2, end2) ?? (new Date(start2) < new Date(end) ? 'The 2nd cycle starts after the 1st ends' : null);
  const valid = !!job && !!fid && q > 0 && !qtyErr && !timeErr && !time2Err && (!both || !!fid2);
  const furnaceName = fu.furnaces.find((f) => f.id === Number(fid))?.name;
  const item = jobCard ? getProduct(state, jobCard.productId).name : '';
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
  const cycleName = setup === 2 ? '2nd cycle' : '1st cycle';

  const pickJob = (j: string) => {
    setJob(j);
    setSecond(false);
    const r = leftToLoad(state, fu, j, undefined, cycleDue(state, fu, j));
    setQty(r.left ? String(r.left) : '');
    setStart(startFor(j));
    setEndTyped(null);
    setStart2Typed(null);
    setEnd2Typed(null);
  };

  const save = async () => {
    setBusy(true);
    try {
      const batch = { jobNo: job, furnaceId: Number(fid), shift, cycleNo: cycle, qty: q, weightKg: num(weight), start: new Date(start), end: new Date(end), temperature: num(temp), hardness, remarks, setup };
      if (both) await saveCycles(batch, { furnaceId: Number(fid2), shift: shiftOf(new Date(start2)), start: new Date(start2), end: new Date(end2), temperature: num(temp2) }, currentUserName());
      else await saveBatch(edit?.id ?? null, batch, currentUserName());
      toast({ kind: 'success', title: edit ? 'Batch updated' : both ? 'Both cycles saved' : 'Batch saved', message: `${job} · ${furnaceName} · ${fmtNum(q)} pcs` });
      await onDone();
    } catch (err) {
      toast({ kind: 'error', title: 'Could not save the batch', message: err instanceof Error ? err.message : String(err) });
      setBusy(false);
    }
  };

  const furnaceOptions = fu.active.map((f) => (
    <option key={f.id} value={f.id}>
      {f.name}
      {fu.runningIn(f.id) ? ' (running now)' : ''}
    </option>
  ));
  const heading = (text: string) => <div className="strong" style={{ gridColumn: '1 / -1' }}>{text}</div>;

  return (
    <>
      <PageHeader
        eyebrow="Workflow · Heat Treatment"
        title={edit ? `Correct batch — ${edit.jobNo} (${cycleName})` : jobNo ? `Load furnace — ${jobNo}` : `Load ${furnaceName ?? 'furnace'}`}
        subtitle={[item, room.total ? `${fmtNum(room.total)} pieces ${setup === 2 ? 'through the 1st cycle' : 'at Heat Treatment'} · ${fmtNum(room.loaded)} already in ${setup === 2 ? 'the 2nd' : 'batches'} · ${fmtNum(room.left)} left` : ''].filter(Boolean).join(' · ') || undefined}
        actions={
          <button className="btn btn-subtle" onClick={onClose} disabled={busy}>
            <ArrowLeft size={15} /> Back
          </button>
        }
      />
      <div className="card" style={{ padding: 20 }} ref={form}>
      <div className="form-grid three">
        {!jobNo && !edit && (
          <Field label="Job" required hint={batches?.length ? 'Pieces waiting at Heat Treatment' : 'Nothing is waiting at Heat Treatment'}>
            <select value={job} onChange={(ev) => pickJob(ev.target.value)}>
              {(batches ?? []).map((b) => (
                <option key={b.jobNo} value={b.jobNo}>
                  {b.label}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Qty (nags)" required error={qtyErr} hint={room.left ? `Up to ${fmtNum(room.left)}` : undefined}>
          <NumInput value={qty} onChange={setQty} bad={!!qtyErr} />
        </Field>
        <Field label="Weight" hint="Of this batch, optional">
          <NumInput value={weight} onChange={setWeight} suffix="KG" step="any" />
        </Field>
        <Field label="Cycle no.">
          <input className="input mono" value={cycle} onChange={(ev) => setCycle(ev.target.value)} />
        </Field>

        {heading(cycleName)}
        {(furnaceId === undefined || setup === 2) && (
          <Field label="Furnace" required>
            <select value={fid} onChange={(ev) => setFid(ev.target.value)}>
              {furnaceOptions}
            </select>
          </Field>
        )}
        <Field label="Start" required error={timeErr} hint={skyHint(start)}>
          <input className="input" type="datetime-local" value={start} onChange={(ev) => { setStart(ev.target.value); setEndTyped(null); setShiftTyped(null); }} />
        </Field>
        <Field label="Cycle time" required>
          <NumInput value={hours} onChange={(v) => { setHours(v); setEndTyped(null); }} suffix="hours" step="any" />
        </Field>
        <Field label="End" required hint={skyHint(end, endTyped === null ? 'automatic' : undefined)}>
          <input className="input" type="datetime-local" value={end} min={start} onChange={(ev) => { setEndTyped(ev.target.value); setHours(hoursBetween(start, ev.target.value)); }} />
        </Field>
        <Field label="Shift">
          <select value={shift} onChange={(ev) => setShiftTyped(ev.target.value as '' | 'AM' | 'PM')}>
            <option value="AM">AM</option>
            <option value="PM">PM</option>
            <option value="">—</option>
          </select>
        </Field>
        <Field label="Temperature">
          <NumInput value={temp} onChange={setTemp} suffix="°C" step="any" />
        </Field>

        {!edit && setup === 1 && (
          <label className="check-row" style={{ gridColumn: '1 / -1', alignItems: 'center', cursor: 'pointer' }}>
            <button type="button" role="switch" aria-checked={second} className={`tg ${second ? 'on' : ''}`} onClick={() => setSecond((v) => !v)} />
            Needs a 2nd cycle
          </label>
        )}
        {both && (
          <>
            <Field label="Furnace" required>
              <select value={fid2} onChange={(ev) => setFid2(ev.target.value)}>
                {furnaceOptions}
              </select>
            </Field>
            <Field label="Start" required error={time2Err} hint={skyHint(start2, start2Typed === null ? 'when the 1st ends' : undefined)}>
              <input className="input" type="datetime-local" value={start2} min={end} onChange={(ev) => { setStart2Typed(ev.target.value); setEnd2Typed(null); }} />
            </Field>
            <Field label="Cycle time" required>
              <NumInput value={hours2} onChange={(v) => { setHours2(v); setEnd2Typed(null); }} suffix="hours" step="any" />
            </Field>
            <Field label="End" required hint={skyHint(end2, end2Typed === null ? 'automatic' : undefined)}>
              <input className="input" type="datetime-local" value={end2} min={start2} onChange={(ev) => { setEnd2Typed(ev.target.value); setHours2(hoursBetween(start2, ev.target.value)); }} />
            </Field>
            <Field label="Temperature">
              <NumInput value={temp2} onChange={setTemp2} suffix="°C" step="any" />
            </Field>
          </>
        )}

        <Field label="Hardness">
          <input className="input" value={hardness} onChange={(ev) => setHardness(ev.target.value)} placeholder="e.g. 58 HRC" />
        </Field>
        <Field label="Remarks" full>
          <input className="input" value={remarks} onChange={(ev) => setRemarks(ev.target.value)} />
        </Field>
      </div>
      <div className="form-actions">
        <button className="btn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!valid || busy} onClick={() => void save()}>
          {edit ? 'Save changes' : both ? 'Save both cycles' : 'Save batch'}
        </button>
      </div>
      </div>
    </>
  );
}
