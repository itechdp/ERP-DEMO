import { useCallback, useEffect, useState } from 'react';
import { dbMessage, supabase } from '../db/client';
import { useStore } from '../store/StoreContext';
import { announceChange, onRemoteChange, onWindowBack } from '../db/sync';

export interface Furnace {
  id: number;
  name: string;
  active: boolean;
}
export interface FurnaceLoad {
  id: number;
  furnaceId: number;
  jobNo: string;
  shift: '' | 'AM' | 'PM';
  cycleNo: string;
  startedAt: string;
  durationMinutes: number;
  endsAt: string;
  releasedAt?: string;
  loadedBy: string;
  /** migration 108: a batch is one run — its pieces (nags), weight, temperature, hardness and the chart report */
  qty?: number;
  weightKg?: number;
  temperature?: number;
  hardness: string;
  remarks: string;
  report: Record<string, any>;
  /** migration 137: 1 = first furnace cycle of the pieces, 2 = second */
  setup: 1 | 2;
}

const notSetUp = (m: string) => /v_furnaces|v_furnace_loads|save_furnace|delete_furnace|assign_furnace|release_furnace_load|set_furnace_timer|schema cache|does not exist/i.test(m);
const fail = (e: { message: string } | null) => {
  if (e) throw new Error(notSetUp(e.message) ? 'Furnaces are not set up in the database yet. Run migrations 52 and 53 in the Supabase SQL editor.' : dbMessage(e as never));
};

export async function fetchFurnaces(): Promise<{ furnaces: Furnace[]; loads: FurnaceLoad[] }> {
  const [f, l] = await Promise.all([supabase.from('v_furnaces').select('*').order('name'), supabase.from('v_furnace_loads').select('*').order('started_at', { ascending: false })]);
  fail(f.error);
  fail(l.error);
  return {
    furnaces: (f.data ?? []).map((r) => ({ id: Number(r.id), name: r.name as string, active: !!r.active })),
    loads: (l.data ?? []).map((r) => ({
      id: Number(r.id),
      furnaceId: Number(r.furnace_id),
      jobNo: r.job_no as string,
      shift: (r.shift as '' | 'AM' | 'PM') ?? '',
      cycleNo: (r.cycle_no as string) ?? '',
      startedAt: r.started_at as string,
      durationMinutes: Number(r.duration_minutes),
      endsAt: r.ends_at as string,
      releasedAt: (r.released_at as string | null) ?? undefined,
      loadedBy: (r.loaded_by as string) ?? '',
      qty: r.qty == null ? undefined : Number(r.qty),
      weightKg: r.weight_kg == null ? undefined : Number(r.weight_kg),
      temperature: r.temperature == null ? undefined : Number(r.temperature),
      hardness: (r.hardness as string) ?? '',
      remarks: (r.remarks as string) ?? '',
      report: (r.report ?? {}) as Record<string, any>,
      setup: Number(r.setup) === 2 ? 2 : 1,
    })),
  };
}

/** Each furnace change is one database function call, committed when it returns; the other open devices are then told to re-read. */
const saved = (e: { message: string } | null) => {
  fail(e);
  announceChange('furnaces');
};

export async function saveFurnace(id: number | null, name: string, active: boolean) {
  saved((await supabase.rpc('save_furnace', { p_id: id, p_name: name, p_active: active })).error);
}
export async function deleteFurnace(id: number) {
  saved((await supabase.rpc('delete_furnace', { p_id: id })).error);
}
export async function assignFurnace(jobNo: string, furnaceId: number, shift: string, minutes: number, cycleNo: string, user: string) {
  saved((await supabase.rpc('assign_furnace', { p_job_no: jobNo, p_furnace_id: furnaceId, p_shift: shift, p_minutes: minutes, p_cycle_no: cycleNo, p_user: user })).error);
}
export async function setFurnaceTimer(loadId: number, minutesFromNow: number) {
  saved((await supabase.rpc('set_furnace_timer', { p_load_id: loadId, p_minutes_from_now: minutesFromNow })).error);
}
export interface BatchInput {
  jobNo: string;
  furnaceId: number;
  shift: '' | 'AM' | 'PM';
  cycleNo: string;
  qty: number;
  weightKg?: number;
  start: Date;
  end: Date;
  temperature?: number;
  hardness: string;
  remarks: string;
  /** which cycle a new batch is (a correction keeps its own) */
  setup?: 1 | 2;
}
const NEEDS_137 = 'Two furnace cycles are not set up in the database yet. Run migration 137 in the Supabase SQL editor.';
/** Adds a furnace batch (id = null) or corrects one (migration 108). The dates and times are typed by hand, so yesterday's run can be entered today. */
export async function saveBatch(id: number | null, b: BatchInput, user: string) {
  const { error } = await supabase.rpc('save_furnace_batch', {
    p_id: id, p_job_no: b.jobNo, p_furnace_id: b.furnaceId, p_shift: b.shift, p_cycle_no: b.cycleNo, p_qty: b.qty, p_weight: b.weightKg ?? null,
    p_start: b.start.toISOString(), p_end: b.end.toISOString(), p_temperature: b.temperature ?? null, p_hardness: b.hardness, p_remarks: b.remarks, p_user: user,
    // sent only for a 2nd cycle, so single batches keep saving on a database without migration 137
    ...(b.setup === 2 ? { p_setup: 2 } : {}),
  });
  if (error && b.setup === 2 && /save_furnace_batch|schema cache/i.test(error.message)) throw new Error(NEEDS_137);
  saved(error);
}
export type CycleRun = Pick<BatchInput, 'furnaceId' | 'shift' | 'start' | 'end' | 'temperature'>;
/** Books the 1st and the 2nd cycle of the same pieces together (migration 137): both are saved or neither. */
export async function saveCycles(b: BatchInput, second: CycleRun, user: string) {
  const { error } = await supabase.rpc('save_furnace_cycles', {
    p_job_no: b.jobNo, p_cycle_no: b.cycleNo, p_qty: b.qty, p_weight: b.weightKg ?? null, p_hardness: b.hardness, p_remarks: b.remarks, p_user: user,
    p_furnace_1: b.furnaceId, p_shift_1: b.shift, p_start_1: b.start.toISOString(), p_end_1: b.end.toISOString(), p_temperature_1: b.temperature ?? null,
    p_furnace_2: second.furnaceId, p_shift_2: second.shift, p_start_2: second.start.toISOString(), p_end_2: second.end.toISOString(), p_temperature_2: second.temperature ?? null,
  });
  if (error && /save_furnace_cycles|schema cache/i.test(error.message)) throw new Error(NEEDS_137);
  saved(error);
}
export async function deleteBatch(id: number) {
  saved((await supabase.rpc('delete_furnace_batch', { p_id: id })).error);
}
export async function saveHtReport(id: number, report: Record<string, unknown>) {
  saved((await supabase.rpc('save_ht_report', { p_id: id, p_report: report })).error);
}

/** a Date as the value of a datetime-local box (local time), and back */
export const toLocalInput = (d: Date | string | number) => {
  const x = new Date(d);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`;
};
export const fmtDateTimeShort = (iso: string | number) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
/** day is 6 AM to 6 PM (the sun), the rest is night (the moon) */
export const isDayTime = (iso: string | number) => {
  const h = new Date(iso).getHours();
  return h >= 6 && h < 18;
};

export async function releaseFurnaceLoad(id: number) {
  saved((await supabase.rpc('release_furnace_load', { p_load_id: id })).error);
}

/**
 * Release a running batch. When it is a 1st cycle with its 2nd cycle booked for later, the 2nd starts now instead (same furnace, same hours):
 * the 1st is recorded as ending now, so the pieces can go on — also into the same furnace. Returns true when the 2nd cycle was started.
 */
export async function releaseAndStartNext(load: FurnaceLoad, loads: FurnaceLoad[], user: string): Promise<boolean> {
  const now = new Date();
  const next = load.setup === 1 ? loads.filter((l) => l.jobNo === load.jobNo && l.setup === 2 && !l.releasedAt && Date.parse(l.startedAt) > now.getTime()).sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0] : undefined;
  if (!next || !load.qty || !next.qty) {
    await releaseFurnaceLoad(load.id);
    return false;
  }
  const same = (l: FurnaceLoad) => ({ jobNo: l.jobNo, furnaceId: l.furnaceId, cycleNo: l.cycleNo, qty: l.qty!, weightKg: l.weightKg, temperature: l.temperature, hardness: l.hardness, remarks: l.remarks, setup: l.setup });
  await saveBatch(load.id, { ...same(load), shift: load.shift, start: new Date(load.startedAt), end: now }, user);
  try {
    await saveBatch(next.id, { ...same(next), shift: now.getHours() < 12 ? 'AM' : 'PM', start: now, end: new Date(now.getTime() + next.durationMinutes * 60_000) }, user);
  } catch (e) {
    throw new Error(`The 1st cycle is released, but the 2nd could not start now and keeps its booked time. ${e instanceof Error ? e.message : ''}`);
  }
  return true;
}

/**
 * The furnaces and what is loaded in them. A load whose timer has run out counts as free (it is released for good the next time a
 * batch is loaded or Heat Treatment is completed). Re-read on every store reload, as soon as another device changes a furnace
 * (Realtime broadcast), whenever this window is looked at again, and once a minute so the timers stay current.
 */
export function useFurnaces() {
  const { state } = useStore();
  const [data, setData] = useState<{ furnaces: Furnace[]; loads: FurnaceLoad[] }>({ furnaces: [], loads: [] });
  const [now, setNow] = useState(() => Date.now());
  const refresh = useCallback(async () => {
    try {
      setData(await fetchFurnaces());
    } catch {
      setData({ furnaces: [], loads: [] });
    }
    setNow(Date.now());
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh, state]);
  useEffect(() => {
    const t = window.setInterval(() => void refresh(), 60_000);
    return () => window.clearInterval(t);
  }, [refresh]);
  useEffect(() => onRemoteChange((scope) => scope === 'furnaces' && void refresh()), [refresh]);
  useEffect(() => onWindowBack(() => void refresh()), [refresh]);

  const active = data.furnaces.filter((f) => f.active);
  /** the load that is still running in a furnace (null = free) */
  const runningIn = (furnaceId: number) => data.loads.find((l) => l.furnaceId === furnaceId && !l.releasedAt && Date.parse(l.startedAt) <= now && Date.parse(l.endsAt) > now) ?? null;
  /** the batch of a job that is in a furnace now, else the one booked next (null when none) */
  const loadOfJob = (jobNo: string) => {
    const open = data.loads.filter((l) => l.jobNo === jobNo && !l.releasedAt && Date.parse(l.endsAt) > now);
    return open.find((l) => Date.parse(l.startedAt) <= now) ?? open[open.length - 1] ?? null;
  };
  /** every batch of a job, newest first — the pieces already loaded are the sum of their quantities */
  const loadsOfJob = (jobNo: string) => data.loads.filter((l) => l.jobNo === jobNo);
  const free = active.filter((f) => !runningIn(f.id));
  /** when the next furnace frees up (ms), or null if one is free now / there are no furnaces */
  const nextFreeAt = () => {
    if (!active.length || free.length) return null;
    return Math.min(...active.map((f) => Date.parse(runningIn(f.id)!.endsAt)));
  };
  return { ...data, active, free, runningIn, loadOfJob, loadsOfJob, nextFreeAt, now, refresh, hasFurnaces: active.length > 0 };
}

// the time of day in 12-hour form
export const fmtTime = (iso: string | number) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
export const fmtLeft = (endsAt: string, now: number) => {
  const m = Math.max(0, Math.round((Date.parse(endsAt) - now) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''} left` : `${m} min left`;
};
