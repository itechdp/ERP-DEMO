import { Conf, Write, searchable, searchableCol } from '../auth/access';
import { EditFinishedGoodsModal, ReturnGoodsModal } from '../components/AdjustModals';
import * as api from '../db/api';
import { stageDeleteReason } from '../store/deletable';
import { RollbackMessage } from '../components/RollbackMessage';
import { useMemo, useState } from 'react';
import { Eye, PackageCheck, Pencil, Trash2, Truck, Undo2 } from 'lucide-react';
import type { FinishedGood } from '../store/types';
import { useStore } from '../store/StoreContext';
import { fgAvailable, fgStatus, fgWeight, getJob, getProduct } from '../store/engine';
import { Badge, Empty, JobLink, PageHeader, rowTone, Search, SummaryLine, FilterMenu, Confirm } from '../components/ui';
import { fmtDate, fmtKg, fmtNum, matches } from '../components/format';
import { ListButtons } from '../export/docOutput';
import { FORM_FORMATS } from '../export/xlsxSheet';
import { usePaged } from '../components/Pager';

type Filter = 'stock' | 'dispatched' | 'all';

export function FinishedGoodsPage(_props: { navigate: (r: string) => void }) {
  const { state, openTrace, openAction, run } = useStore();
  const [editing, setEditing] = useState<FinishedGood | null>(null);
  const [deleting, setDeleting] = useState<FinishedGood | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [productF, setProductF] = useState('all');
  const [returning, setReturning] = useState<FinishedGood | null>(null);
  const allFgs = state.finishedGoods; // the table lists customers' job-work parts too (tagged)
  // the totals and 'stock by product' are OUR finished goods only
  const fgs = allFgs.filter((f) => !state.jobWork.some((w) => w.jobNo === f.jobNo));

  const total = fgs.reduce((t, f) => t + f.qty, 0);
  const avail = fgs.reduce((t, f) => t + fgAvailable(f), 0);
  const reserved = fgs.reduce((t, f) => t + f.reservedQty, 0);
  const dispatched = fgs.reduce((t, f) => t + f.dispatchedQty, 0);
  const availKg = fgs.reduce((t, f) => t + fgWeight(state, f, fgAvailable(f)), 0);
  const inStock = allFgs.filter((f) => f.dispatchedQty < f.qty);

  const byProduct = useMemo(() => {
    return state.products
      .map((p) => {
        const lots = fgs.filter((f) => f.productId === p.id);
        const a = lots.reduce((t, f) => t + fgAvailable(f), 0);
        const r = lots.reduce((t, f) => t + f.reservedQty, 0);
        return { p, a, r, kg: a * p.finishedWeight, lots: lots.filter((f) => fgAvailable(f) > 0).length };
      })
      .filter((x) => x.a + x.r > 0 || fgs.some((f) => f.productId === x.p.id));
  }, [state.products, fgs]);

  const rows = allFgs
    .filter((f) => (filter === 'all' ? true : filter === 'stock' ? f.dispatchedQty < f.qty : f.dispatchedQty === f.qty))
    .filter((f) => productF === 'all' || f.productId === productF)
    .filter((f) => {
      const job = getJob(state, f.jobNo);
      return matches(q, f.id, f.jobNo, getProduct(state, f.productId).name, searchable(job.customer), searchableCol(f.location, 'fg.location'));
    })
    .slice()
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  const pg = usePaged(rows, rows.length);

  return (
    <>
      <PageHeader
        eyebrow="Workflow · Step 9 of 10"
        title="Finished Goods"
        flow="finishedGoods"
        actions={
          <>
            <ListButtons doc={() => ({ filename: 'Finished-Goods', title: 'Finished Goods', form: FORM_FORMATS.report, rows: allFgs.map((f) => ({ id: f.id, job: f.jobNo, product: getProduct(state, f.productId).name, received: f.receivedAt, qty: f.qty, packed: f.reservedQty, dispatched: f.dispatchedQty, available: fgAvailable(f), status: fgStatus(f) })), cols: [{ label: 'FG No.', key: 'id' }, { label: 'Job No.', key: 'job' }, { label: 'Product', key: 'product', width: 26 }, { label: 'Received', key: 'received', kind: 'date' }, { label: 'Qty (PCS)', key: 'qty', kind: 'num' }, { label: 'Packed', key: 'packed', kind: 'num' }, { label: 'Dispatched', key: 'dispatched', kind: 'num' }, { label: 'Available', key: 'available', kind: 'num' }, { label: 'Status', key: 'status' }], totals: ['qty', 'packed', 'dispatched', 'available'] })} />
            <button className="btn btn-primary" onClick={() => openAction({ kind: 'dispatch', fgId: '' })}>
              <Truck size={16} /> New Dispatch
            </button>
          </>
        }
      />
      <div className="card mb">
        <div className="card-head">
          <div>
            <h3>Stock by Product</h3>
          </div>
          {total > 0 && (
            <div className="right">
              <SummaryLine
                items={[
                  { label: `PCS available (${fmtKg(availKg)})`, value: fmtNum(avail), tone: 'good' },
                  { label: 'PCS packed', value: fmtNum(reserved), tone: 'info' },
                  { label: 'PCS dispatched', value: fmtNum(dispatched) },
                ]}
              />
            </div>
          )}
        </div>
        <div className="card-body">
          {byProduct.length === 0 ? (
            <Empty title="No finished goods yet" text="QC-approved quantity will appear here." />
          ) : (
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(220px, 100%), 1fr))' }}>
              {byProduct.map(({ p, a, r, kg, lots }) => (
                <div key={p.id} className="kpi" style={{ boxShadow: 'none' }}>
                  <div className="kpi-top">
                    <span className="kpi-label">{p.name}</span>
                    <span className="chip mono">{p.code}</span>
                  </div>
                  <div className="kpi-value">
                    {fmtNum(a)}
                    <small>PCS available</small>
                  </div>
                  <div className="kpi-hint">
                    {fmtKg(kg)} · {lots} lot{lots === 1 ? '' : 's'}
                    {r > 0 && <> · {fmtNum(r)} packed</>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h3>Finished Goods Inventory</h3>
          </div>
        </div>
        <div className="toolbar">
          <Search value={q} onChange={setQ} placeholder="Search lot, job, product…" />
          <FilterMenu
            groups={[
              {
                label: 'Stock',
                value: filter,
                onChange: (v) => setFilter(v as Filter),
                options: [
                  { value: 'all', label: 'All', count: allFgs.length },
                  { value: 'stock', label: 'In Stock', count: inStock.length },
                  { value: 'dispatched', label: 'Fully Dispatched', count: allFgs.length - inStock.length },
                ],
              },
              { label: 'Product', value: productF, onChange: setProductF, options: [{ value: 'all', label: 'All products' }, ...state.products.filter((p) => allFgs.some((f) => f.productId === p.id)).map((p) => ({ value: p.id, label: p.name }))] },
            ]}
          />
        </div>
        {rows.length === 0 ? (
          <Empty icon={PackageCheck} title="No finished goods in this view" text="Finished goods are created automatically when QC approves a batch." />
        ) : (
          <div className="table-wrap scroll-x">
            <table className="tbl sticky-cols">
              <thead>
                <tr>
                  <th>FG Lot</th>
                  <th>Product</th>
                  <th>Job No.</th>
                  <th className="r">Quantity</th>
                  <th className="r">Weight</th>
                  <th>Completion Date</th>
                  <th className="r">Packed</th>
                  <th className="r">Dispatched</th>
                  <th className="r">Available</th>
                  <th>Status</th>
                  <th className="act">Action</th>
                </tr>
              </thead>
              <tbody>
                {pg.rows.map((f) => {
                  const p = getProduct(state, f.productId);
                  const a = fgAvailable(f);
                  return (
                    <tr key={f.id} className={rowTone(fgStatus(f))}>
                      <td>
                        <div className="mono strong">{f.id}</div>
                        <Conf col="fg.location">
                          <div className="sub">{f.location}</div>
                        </Conf>
                      </td>
                      <td>
                        <div className="strong">{p.name}</div>
                        <Conf g="party_names">
                          <div className="sub">{getJob(state, f.jobNo).customer}</div>
                        </Conf>
                      </td>
                      <td>
                        <JobLink jobNo={f.jobNo} />
                      </td>
                      <td className="r qty-cell">{fmtNum(f.qty)}</td>
                      <td className="r num nowrap">{fmtKg(fgWeight(state, f))}</td>
                      <td className="nowrap">{fmtDate(f.receivedAt)}</td>
                      <td className="r num">{f.reservedQty || <span className="muted">0</span>}</td>
                      <td className="r num">{f.dispatchedQty || <span className="muted">0</span>}</td>
                      <td className="r">
                        <span className={a ? 'gain' : 'muted'} style={{ fontSize: 15 }}>
                          {fmtNum(a)}
                        </span>
                      </td>
                      <td>
                        <Badge status={fgStatus(f)} />
                      </td>
                      <td className="r nowrap">
                        {a > 0 && (
                          <button className="btn btn-sm btn-primary" onClick={() => openAction({ kind: 'dispatch', fgId: f.id })}>
                            <Truck size={13} /> Dispatch
                          </button>
                        )}
                        {f.dispatchedQty > 0 && (
                          <Write res="dispatch">
                            <button className="icon-btn" style={{ display: 'inline-grid', verticalAlign: 'middle', marginLeft: 4 }} title="Customer return: goods that came back" aria-label={`Return ${f.id}`} onClick={() => setReturning(f)}>
                              <Undo2 size={16} />
                            </button>
                          </Write>
                        )}
                        <button className="icon-btn" style={{ display: 'inline-grid', verticalAlign: 'middle', marginLeft: 4 }} title="View traceability" onClick={() => openTrace(f.jobNo)}>
                          <Eye size={16} />
                        </button>
                        {/* fully dispatched = history: no edit, no delete */}
                        {fgStatus(f) !== 'Dispatched' && (
                          <Write res="finished_goods">
                            <button className="icon-btn" style={{ display: 'inline-grid', verticalAlign: 'middle', marginLeft: 4 }} title="Edit — correct quantity / rejection / notes" aria-label={`Edit ${f.id}`} onClick={() => setEditing(f)}>
                              <Pencil size={16} />
                            </button>
                            <button
                              className="icon-btn danger"
                              style={{ display: 'inline-grid', verticalAlign: 'middle', marginLeft: 4 }}
                              title={stageDeleteReason(state, 'finishedGoods', f.jobNo) ?? 'Delete this entry (the job card goes back to QC)'}
                              aria-label={`Delete ${f.id}`}
                              disabled={!!stageDeleteReason(state, 'finishedGoods', f.jobNo)}
                              onClick={() => setDeleting(f)}
                            >
                              <Trash2 size={16} />
                            </button>
                          </Write>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {pg.pager}
          </div>
        )}
      </div>
      {returning && <ReturnGoodsModal fg={returning} onClose={() => setReturning(null)} />}
      {editing && <EditFinishedGoodsModal fg={editing} onClose={() => setEditing(null)} />}
      <Confirm
        open={!!deleting}
        title="Delete Finished Goods entry"
        message={deleting ? <RollbackMessage stage="finishedGoods" jobNo={deleting.jobNo} /> : ''}
        confirmLabel="Delete"
        tone="danger"
        onConfirm={() => deleting && void run((ts) => api.rollbackStage('finishedGoods', deleting.jobNo, ts), { title: 'Finished Goods entry deleted', message: `${deleting.id} removed · ${deleting.jobNo} is back for re-processing` })}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
