// The confirmation text for deleting a stage entry (rollback_stage, supabase/migrations/93): says exactly where the job card goes back to.
import { useStore } from '../store/StoreContext';
import { STAGE_LABEL } from '../store/engine';
import { rollbackTarget, type RollbackStage } from '../store/deletable';

const ENTRY_LABEL: Record<RollbackStage, string> = { ...STAGE_LABEL, finishedGoods: 'Finished Goods' };

export function RollbackMessage({ stage, jobNo }: { stage: RollbackStage; jobNo: string }) {
  const { state } = useStore();
  const back = rollbackTarget(state, stage, jobNo);
  if (!back) {
    const issued = state.jobs.find((j) => j.jobNo === jobNo)?.issues.length;
    return (
      <>
        Delete job card <b>{jobNo}</b>? {ENTRY_LABEL[stage]} is its first stage, so the job card itself is deleted.
        {issued ? ' The raw material bars / KG it consumed go back to Raw Inventory.' : ''}
      </>
    );
  }
  return (
    <>
      Delete the <b>{ENTRY_LABEL[stage]}</b> entry of <b>{jobNo}</b>? The job card goes back to <b>{STAGE_LABEL[back]}</b>, which is opened again so the batch can be
      re-processed from there.
      {stage === 'qc' && ' The QC result and its Finished Goods lot are removed.'}
      {stage === 'finishedGoods' && ' The Finished Goods lot is removed and QC is Pending again.'}
      {back === 'cutting' && ' The raw material bars / KG issued for Cutting go back to Raw Inventory.'}
      {back === 'forging' && ' Its forged pieces are taken off the die count.'}
      {back === 'heatTreatment' && ' Heat Treatment will need its approval / furnace again.'}
      <div className="sub" style={{ marginTop: 8 }}>The quantity ledger keeps the original lines and gets reversal lines.</div>
    </>
  );
}
