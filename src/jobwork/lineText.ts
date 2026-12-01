import { fmtNum } from '../components/format';
import type { JobWork } from '../store/types';

/** what a job-work receipt line is, e.g. "Round Bar · Brass · Ø70 mm" (empty for batches saved before migration 91) */
export const lineText = (w: JobWork) => [w.itemName, w.material, w.sizeMm ? `Ø${fmtNum(w.sizeMm)} mm` : ''].filter(Boolean).join(' · ');

/** the pieces received: "500 PCS", or "≈ 162 PCS (by weight)" for a receipt saved with QTY blank (migration 99 — counted at Cutting) */
export const receivedPcsText = (w: JobWork) => (w.qtyEstimated ? `≈ ${fmtNum(w.receivedQty)} PCS (by weight)` : `${fmtNum(w.receivedQty)} PCS`);
