// Can this record be deleted? Each helper returns null when it can, or the reason it cannot (shown as the tooltip on the greyed-out
// Delete icon). The database enforces the same rules (supabase/migrations/25) — this only saves a round trip and explains why.
import type { ERPState, ProcessStage, RawMaterialLot } from './types';
import { PROCESS_STAGES, STAGE_LABEL } from './engine';

/** an inward lot can go only while none of it has been issued to production */
export const lotDeleteReason = (l: RawMaterialLot): string | null => {
  const issued = l.inwardQty - l.availableQty - (l.blockedQty ?? 0);
  if (issued > 0) return `${issued} bars of this lot are already issued to production`;
  // by weight (migration 94): KG used = received − left − rejected at incoming QC
  const usedKg = Math.round((l.inwardWeight - (l.availableWeight ?? l.inwardWeight) - (l.rejectedWeight ?? 0)) * 1000) / 1000;
  return usedKg > 0.0005 ? `${usedKg} KG of this lot are already issued to production` : null;
};

/** a job card can go only while it is still waiting at Cutting: nothing issued, nothing entered, no hardness report on it */
export function jobDeleteReason(s: ERPState, jobNo: string): string | null {
  const job = s.jobs.find((j) => j.jobNo === jobNo);
  if (!job) return 'Job card not found';
  // not started = nothing issued, nothing worked on, exactly one process waiting (a product that starts later has the earlier ones skipped)
  const recs = [s.cutting, s.forging, s.trimming, s.heatTreatment].flat().filter((r) => r.jobNo === jobNo);
  // stock taken when the job card was made (migration 94) does not count as started: deleting the job card gives it back
  const started =
    recs.some((r) => r.status !== 'Pending' && !r.params.auto) ||
    recs.filter((r) => r.status === 'Pending').length !== 1 ||
    s.qc.some((r) => r.jobNo === jobNo);
  if (started) return 'This job card has already started in production';
  if (s.hardnessReports.some((h) => h.jobNo === jobNo)) return 'A hardness report is linked to this job card';
  return null;
}

export type RollbackStage = ProcessStage | 'qc' | 'finishedGoods';

/** has any of this job's goods left the plant? (then every entry of it is locked) */
export const jobDispatched = (s: ERPState, jobNo: string) =>
  s.dispatches.some((d) => d.jobNo === jobNo && d.status === 'Dispatched') || s.finishedGoods.some((f) => f.jobNo === jobNo && f.dispatchedQty > 0);

/** every piece of this job has been dispatched */
export const jobFullyDispatched = (s: ERPState, jobNo: string) => s.jobs.find((j) => j.jobNo === jobNo)?.currentStage === 'dispatched';

/** the stage a job goes back to when the entry of `stage` is deleted: the last earlier stage that was not skipped. null = the first stage (the job card goes). */
export function rollbackTarget(s: ERPState, stage: RollbackStage, jobNo: string): ProcessStage | 'qc' | null {
  if (stage === 'finishedGoods' && !qcSkipped(s, jobNo)) return 'qc';
  const pos = stage === 'finishedGoods' || stage === 'qc' ? PROCESS_STAGES.length : PROCESS_STAGES.indexOf(stage);
  for (let i = pos - 1; i >= 0; i--) {
    const r = s[PROCESS_STAGES[i]].find((x) => x.jobNo === jobNo);
    if (r && !r.params.skipped) return PROCESS_STAGES[i];
  }
  return null;
}

/** a job-work batch with QC switched off: its Finished Goods come straight from its last process */
const qcSkipped = (s: ERPState, jobNo: string) => s.jobWork.some((w) => w.jobNo === jobNo && !w.qcRequired);

/** Can the entry of `stage` be deleted (rolled back)? The database enforces the same rules (supabase/migrations/93). */
export function stageDeleteReason(s: ERPState, stage: RollbackStage, jobNo: string): string | null {
  const job = s.jobs.find((j) => j.jobNo === jobNo);
  if (!job) return 'Job card not found';
  if (jobDispatched(s, jobNo)) return 'Already dispatched — this job card is locked';
  if (s.dispatches.some((d) => d.jobNo === jobNo) || s.finishedGoods.some((f) => f.jobNo === jobNo && f.reservedQty > 0)) return 'Goods are packed in a draft dispatch — delete that dispatch first';
  const st: RollbackStage = stage === 'finishedGoods' && qcSkipped(s, jobNo) ? 'qc' : stage;
  const pos = st === 'finishedGoods' ? 8 : st === 'qc' ? 7 : PROCESS_STAGES.indexOf(st);
  if (st !== 'finishedGoods' && st !== 'qc') {
    const r = s[st].find((x) => x.jobNo === jobNo);
    if (!r) return 'No entry to delete';
    if (r.params.skipped) return 'This stage was skipped';
  }
  // newest first
  const later = PROCESS_STAGES.slice(pos + 1).find((x) => s[x].some((r) => r.jobNo === jobNo && r.status !== 'Pending' && !r.params.skipped));
  if (later) return `Delete the later ${STAGE_LABEL[later]} entry first`;
  const q = s.qc.find((r) => r.jobNo === jobNo);
  if (pos < 7 && q && q.status !== 'QC Pending') return 'Delete the later QC entry first';
  if (st === 'finishedGoods') return null;
  if (!rollbackTarget(s, st, jobNo)) {
    // the first stage: the job card itself goes
    const jw = s.jobWork.some((w) => w.jobNo === jobNo);
    if (jw) return jobWorkDeleteReason(s, jobNo);
    if (s.hardnessReports.some((h) => h.jobNo === jobNo)) return 'A hardness report is linked to this job card';
  }
  return null;
}

/** who may delete a dispatch (migration 98): the Plant Head — and the Director, who has every right. Nobody else, even with Write on Dispatch. */
export const mayDeleteDispatch = (role: string) => role === 'plant_head' || role === 'director';
// packed and already-dispatched dispatches both can go; the database refuses one whose sales bill is posted in Accounting or whose
// pieces came back as a customer return, and says why

/** a product can go only when no job card was ever made from it */
export function productDeleteReason(s: ERPState, id: string): string | null {
  const n = s.jobs.filter((j) => j.productId === id).length;
  return n ? `Used by ${n} job card${n === 1 ? '' : 's'}` : null;
}

/** a job-work batch can go only before any work has started on it (the skipped-stage rows written on arrival do not count) */
export function jobWorkDeleteReason(s: ERPState, jobNo: string): string | null {
  const job = s.jobs.find((j) => j.jobNo === jobNo);
  if (!job) return 'Job card not found';
  const worked =
    job.issues.length > 0 ||
    [s.cutting, s.forging, s.trimming, s.heatTreatment].some((list) => list.some((r) => r.jobNo === jobNo && r.status !== 'Pending' && !r.params.auto)) ||
    s.qc.some((r) => r.jobNo === jobNo) ||
    s.finishedGoods.some((f) => f.jobNo === jobNo) ||
    s.hardnessReports.some((h) => h.jobNo === jobNo);
  return worked ? 'Work on this batch has already started' : null;
}
