import * as api from '../db/api';
import { Conf, searchable, useAccess, canSee, Write, searchableCol } from '../auth/access';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Boxes, Eye, Layers, MapPin, PackagePlus, PackageX, Pencil, Send, ShieldCheck, Trash2 } from 'lucide-react';
import type { RawMaterialLot } from '../store/types';
import { lotDeleteReason } from '../store/deletable';
import { useStore } from '../store/StoreContext';
import { withDocNo } from '../db/client';
import { DocNoField, useDocNo } from '../components/DocNoField';
import { lotAvailableWeight, lotIssuedQty, lotStatus, materialKey, STAGE_LABEL } from '../store/engine';
import { ADD_NEW, useAddMaterial, useAddOption } from '../masters/AddItem';
import { findMaterial, MATERIAL_FAMILIES, MATERIAL_MASTER, STANDARD_OD_MM } from '../store/materials';
import { Badge, Empty, Field, JobLink, Modal, NumInput, PageHeader, rowTone, Search, SummaryLine, Tabs, FilterMenu, Confirm } from '../components/ui';
import { fmtDate, fmtDateTime, fmtKg, fmtNum, matches, todayISO } from '../components/format';
import { InwardPoSection } from '../purchase/components/InwardPoSection';
import { LotQcModal } from './LotQcModal';
import { RawAdjustModal } from '../components/AdjustModals';
import { useTabAccess } from '../auth/tabs';
import { DocButtons } from '../export/docOutput';
import * as docs from '../export/documents';
import { ListButtons } from '../export/docOutput';
import { FORM_FORMATS } from '../export/xlsxSheet';
import { usePaged } from '../components/Pager';

type View = 'stock' | 'inward' | 'issues';

export function RawInventoryPage() {
  const { state, openAction, run } = useStore();
  const [deleting, setDeleting] = useState<RawMaterialLot | null>(null);
  const [qcLot, setQcLot] = useState<RawMaterialLot | null>(null);
  const [adjusting, setAdjusting] = useState<RawMaterialLot | null>(null);
  const [locating, setLocating] = useState<RawMaterialLot | null>(null);
  const { canWrite } = useAccess();
  const canQc = canWrite('raw_inventory') || canWrite('qc');
  // #/raw-inventory?lot=RM-2026-001 opens the inward register filtered to that lot
  const lotParam = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('lot') ?? '';
  const [view0, setView] = useState<View>(lotParam ? 'inward' : 'stock');
  const ta = useTabAccess('raw_inventory', ['stock', 'inward', 'issues'] as const);
  const view = ta.pick(view0);
  const [q, setQ] = useState(lotParam);
  const [matF, setMatF] = useState('');
  const [statF, setStatF] = useState('');
  const [inMatF, setInMatF] = useState('');
  const [supF, setSupF] = useState('');
  const [toF, setToF] = useState('');
  const lots = state.rawMaterials;
  const [opened, setOpened] = useState<string | null>(null); // the material + OD card whose receipts and issues are shown
  const cards = useStockCardKeys();

  const totalQty = lots.reduce((t, l) => t + l.availableQty, 0);
  const totalKg = lots.reduce((t, l) => t + lotAvailableWeight(l), 0);
  const issues = state.movements.filter((m) => m.from === 'Raw Inventory');
  const issuedKg = state.jobs.reduce((t, j) => t + j.issues.reduce((a, i) => a + i.weight, 0), 0);
  const low = lots.filter((l) => lotStatus(l) === 'Low Stock');

  // Summary per material + OD
  const groups = useMemo(() => {
    const m = new Map<string, { key: string; material: string; od: number; avail: number; inwardKg: number; kg: number }>();
    for (const l of lots) {
      const key = materialKey(l.material, l.od);
      const g = m.get(key) ?? { key, material: l.material, od: l.od, avail: 0, inwardKg: 0, kg: 0 };
      g.avail += l.availableQty;
      g.inwardKg += l.inwardWeight;
      g.kg += lotAvailableWeight(l);
      m.set(key, g);
    }
    return [...m.values()];
  }, [lots]);
  const stockRows = lots
    .filter((l) => !matF || materialKey(l.material, l.od) === matF)
    .filter((l) => !statF || lotStatus(l) === statF)
    .filter((l) => matches(q, l.id, l.material, l.materialType, searchable(l.supplier), searchableCol(l.heatNo, 'raw.heat_no'), `${l.od}`, lotLocationText(l)))
    .slice()
    .sort((a, b) => a.inwardDate.localeCompare(b.inwardDate) || a.id.localeCompare(b.id));
  const pg = usePaged(stockRows, stockRows.length);

  return (
    <>
      <PageHeader
        eyebrow="Workflow · Step 1 of 10"
        title="Raw Inventory"
        flow="raw"
        actions={
          <>
            <ListButtons doc={() => ({ filename: 'Raw-Material-Stock', title: 'Raw Material Stock', form: FORM_FORMATS.report, rows: state.rawMaterials.map((l) => ({ id: l.id, date: l.inwardDate, material: l.material, grade: l.materialType, od: l.od, supplier: canSee('party_names') ? l.supplier : '', heat: l.heatNo, weight: l.inwardWeight, availKg: lotAvailableWeight(l), inward: l.inwardQty, available: l.availableQty, rack: l.rack ?? '', floor: l.floor ?? '', po: l.poNo ?? '' })), cols: [{ label: 'Lot', key: 'id' }, { label: 'Inward Date', key: 'date', kind: 'date' }, { label: 'Material', key: 'material', width: 28 }, { label: 'Grade', key: 'grade', width: 22 }, { label: 'OD (mm)', key: 'od', kind: 'num' }, { label: 'Supplier', key: 'supplier', width: 24 }, { label: 'Heat No.', key: 'heat' }, { label: 'Inward Weight (KG)', key: 'weight', kind: 'num' }, { label: 'Available Weight (KG)', key: 'availKg', kind: 'num' }, { label: 'Inward Bars', key: 'inward', kind: 'num' }, { label: 'Available Bars', key: 'available', kind: 'num' }, { label: 'Rack', key: 'rack' }, { label: 'Floor / Step', key: 'floor' }, { label: 'PO', key: 'po' }], totals: ['weight', 'availKg', 'inward', 'available'] })} />
            <Write res="raw_inventory"><button className="btn btn-primary" onClick={() => openAction({ kind: 'inward' })}>
              <PackagePlus size={16} /> Add Raw Material Inward
            </button></Write>
          </>
        }
      />
      <div className="card mb">
        <div className="card-head">
          <div>
            <h3>Stock by Material &amp; OD</h3>
          </div>
          {lots.length > 0 && (
            <div className="right">
              <SummaryLine
                items={[
                  { label: `KG in stock (${fmtNum(totalQty)} bars)`, value: fmtNum(Math.round(totalKg * 10) / 10), tone: 'info' },
                  { label: 'KG issued to production', value: fmtNum(Math.round(issuedKg * 10) / 10) },
                  ...(low.length ? [{ label: low.length === 1 ? 'lot low on stock' : 'lots low on stock', value: low.length, tone: 'bad' as const }] : []),
                ]}
              />
            </div>
          )}
        </div>
        <div className="card-body">
          {groups.length === 0 && (
            <Empty
              icon={Boxes}
              title="No raw material in stock"
              text="Record your first inward — material, OD / size and weight. Stock appears here by material and OD."
              action={
                <Write res="raw_inventory"><button className="btn btn-primary" onClick={() => openAction({ kind: 'inward' })}>
                  <PackagePlus size={15} /> Add Raw Material Inward
                </button></Write>
              }
            />
          )}
          {/* five cards to a row; more rows scroll up inside the box. By keyboard: ↓ goes into the cards, the arrows move between them */}
          <div className="grid stock-cards" ref={cards.ref} onKeyDown={cards.onKeyDown}>
            {groups.map((g) => (
              <button
                key={g.key}
                className="kpi"
                style={{ boxShadow: 'none' }}
                title="See receipts and issues"
                data-key={g.key}
                onClick={() => setOpened(g.key)}
              >
                <div className="kpi-top">
                  <span className="kpi-label">{g.material}</span>
                  <span className="chip">OD {g.od} mm</span>
                </div>
                <div className="kpi-value">
                  {fmtNum(Math.round(g.kg * 10) / 10)}
                  <small>KG</small>
                </div>
                <div className="kpi-hint">{fmtNum(g.avail)} bars</div>
                <div style={{ height: 6, background: 'var(--neutral-bg)', borderRadius: 3, marginTop: 10, overflow: 'hidden' }}>
                  <div style={{ width: `${g.inwardKg ? Math.min(100, (g.kg / g.inwardKg) * 100) : 0}%`, height: '100%', background: '#2a78d6', borderRadius: 3 }} />
                </div>
                <div className="kpi-hint">
                  {fmtKg(Math.round(g.kg * 1000) / 1000)} of {fmtKg(Math.round(g.inwardKg * 1000) / 1000)} received
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <Tabs
            value={view}
            onChange={setView}
            items={ta.only([
              { value: 'stock', label: 'Raw Material Stock', count: lots.length, tone: 'blue' },
              { value: 'inward', label: 'Inward Register', count: state.rawInwards.length, tone: 'violet' },
              { value: 'issues', label: 'Issues to Production', count: issues.length, tone: 'amber' },
            ])}
          />
          <Search value={q} onChange={setQ} placeholder={canSee('party_names') ? 'Search material, supplier, lot, heat no…' : 'Search material, lot, heat no…'} />
          <FilterMenu
            groups={
              view === 'stock'
                ? [
                    { label: 'Material', value: matF, onChange: setMatF, options: [{ value: '', label: 'All materials' }, ...groups.map((g) => ({ value: g.key, label: `${g.material} — OD ${g.od}` }))] },
                    { label: 'Status', value: statF, onChange: setStatF, options: [{ value: '', label: 'All' }, ...['Available', 'Low Stock', 'Consumed'].map((s) => ({ value: s, label: s, count: lots.filter((l) => lotStatus(l) === s).length }))] },
                  ]
                : view === 'inward'
                  ? [
                      { label: 'Material', value: inMatF, onChange: setInMatF, options: [{ value: '', label: 'All materials' }, ...[...new Set(state.rawInwards.map((i) => i.material))].sort().map((m) => ({ value: m, label: m }))] },
                      ...(canSee('party_names') ? [{ label: 'Supplier', value: supF, onChange: setSupF, options: [{ value: '', label: 'All suppliers' }, ...[...new Set(state.rawInwards.map((i) => i.supplier).filter(Boolean))].sort().map((s) => ({ value: s, label: s }))] }] : []),
                    ]
                  : [{ label: 'Issued to', value: toF, onChange: setToF, options: [{ value: '', label: 'All stages' }, ...[...new Set(issues.map((m) => m.to))].sort().map((s) => ({ value: s, label: s }))] }]
            }
          />
        </div>

        {view === 'stock' &&
          (stockRows.length === 0 ? (
            <Empty icon={Boxes} title="No raw material found" text="Add a raw material inward to create stock." />
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Lot No.</th>
                    <th>Material</th>
                    <th>Material Type</th>
                    <th>OD / Size</th>
                    <Conf g="party_names">
                      <th>Supplier</th>
                    </Conf>
                    <Conf g="purchase_rates">
                      <th className="r">Purchase Rate</th>
                    </Conf>
                    <th>Inward Date</th>
                    <th className="r">Inward Weight</th>
                    <th className="r">Available Weight</th>
                    <th className="r">Available Bars</th>
                    <th>Location</th>
                    <th>Status</th>
                    <th className="act">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((l) => (
                    <tr key={l.id} className={rowTone(lotStatus(l))}>
                      <td>
                        <div className="mono strong nowrap">{l.id}</div>
                        <Conf col="raw.heat_no">
                          <div className="sub">Heat {l.heatNo}</div>
                        </Conf>
                      </td>
                      <td className="strong">{l.material}</td>
                      <td>{l.materialType}</td>
                      <td className="nowrap">OD {l.od} mm</td>
                      <Conf g="party_names">
                        <td>{l.supplier}</td>
                      </Conf>
                      <Conf g="purchase_rates">
                        <td className="r num nowrap">{l.purchaseRate ? `₹ ${l.purchaseRate.toLocaleString('en-IN')} / kg` : '—'}</td>
                      </Conf>
                      <td className="nowrap">{fmtDate(l.inwardDate)}</td>
                      <td className="r num nowrap">
                        {fmtKg(l.inwardWeight)}
                        <div className="sub">{l.inwardQty > 0 ? `${fmtNum(l.inwardQty)} bars` : 'by weight'}</div>
                      </td>
                      <td className="r nowrap">
                        <span className="qty-cell" style={{ fontSize: 15 }}>
                          {fmtKg(lotAvailableWeight(l))}
                        </span>
                        {(l.rejectedWeight ?? 0) > 0 && <div className="sub loss">−{fmtKg(l.rejectedWeight ?? 0)} rejected at QC</div>}
                      </td>
                      <td className="r num">
                        {l.inwardQty > 0 ? fmtNum(l.availableQty) : <span className="muted">—</span>}
                        {lotIssuedQty(l) > 0 && <div className="sub loss">−{fmtNum(lotIssuedQty(l))} issued</div>}
                        {(l.blockedQty ?? 0) > 0 && <div className="sub loss">−{fmtNum(l.blockedQty ?? 0)} rejected at QC</div>}
                      </td>
                      <td>
                        <LotLocation lot={l} />
                      </td>
                      <td>
                        <Badge status={lotStatus(l)} />
                        {l.qcStatus && (
                          <div style={{ marginTop: 4 }}>
                            <Badge status={l.qcStatus === 'Pending' ? 'QC Pending' : l.qcStatus} />
                          </div>
                        )}
                      </td>
                      <td className="r nowrap">
                        <div className="icon-actions">
                          <button className="icon-btn" title="View" aria-label={`View ${l.id}`} onClick={() => openAction({ kind: 'inward', id: l.id, view: true })}>
                            <Eye size={16} />
                          </button>
                          <DocButtons compact build={(u) => docs.goodsReceiptSpec(l, u)} />
                          {canQc && l.qcStatus !== undefined && (
                            <button className="icon-btn" title="Record incoming QC" aria-label={`Incoming QC ${l.id}`} onClick={() => setQcLot(l)}>
                              <ShieldCheck size={16} />
                            </button>
                          )}
                          <Write res="raw_inventory">
                            <button className="icon-btn" title="Edit location — Rack / Floor" aria-label={`Edit location ${l.id}`} onClick={() => setLocating(l)}>
                              <MapPin size={16} />
                            </button>
                            <button className="icon-btn" title="Adjust stock: count difference, scrap, return to supplier" aria-label={`Adjust ${l.id}`} disabled={l.availableQty <= 0} onClick={() => setAdjusting(l)}>
                              <PackageX size={16} />
                            </button>
                            <button className="icon-btn" title="Edit" aria-label={`Edit ${l.id}`} onClick={() => openAction({ kind: 'inward', id: l.id })}>
                              <Pencil size={16} />
                            </button>
                            <button className="icon-btn danger" title={lotDeleteReason(l) ?? 'Delete'} aria-label={`Delete ${l.id}`} disabled={!!lotDeleteReason(l)} onClick={() => setDeleting(l)}>
                              <Trash2 size={16} />
                            </button>
                          </Write>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {pg.pager}
            </div>
          ))}

        {view === 'inward' && (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Inward Date</th>
                  <th>Lot No.</th>
                  <th>Material</th>
                  <th>OD / Size</th>
                  <Conf g="party_names">
                    <th>Supplier</th>
                  </Conf>
                  <Conf g="invoices">
                    <th>Invoice</th>
                  </Conf>
                  <th className="r">Bars</th>
                  <th className="r">Weight</th>
                  <th className="act">Actions</th>
                </tr>
              </thead>
              <tbody>
                {state.rawInwards
                  .filter((i) => (!inMatF || i.material === inMatF) && (!supF || i.supplier === supF))
                  .filter((i) => matches(q, i.lotId, i.material, searchable(i.supplier), searchable(i.invoiceNo, 'invoices')))
                  .map((i) => (
                    <tr key={i.id}>
                      <td className="nowrap">{fmtDate(i.date)}</td>
                      <td className="mono strong">{i.lotId}</td>
                      <td>
                        <div className="strong">{i.material}</div>
                        <div className="sub">{i.materialType}</div>
                      </td>
                      <td>OD {i.od} mm</td>
                      <Conf g="party_names">
                        <td>{i.supplier}</td>
                      </Conf>
                      <Conf g="invoices">
                        <td className="mono">{i.invoiceNo}</td>
                      </Conf>
                      <td className="r qty-cell">{i.qty > 0 ? <span className="gain">+{fmtNum(i.qty)}</span> : <span className="muted">—</span>}</td>
                      <td className="r num">
                        <span className="gain">+{fmtKg(i.weight)}</span>
                      </td>
                      {(() => {
                        const lot = state.rawMaterials.find((x) => x.id === i.lotId);
                        return lot ? (
                          <td className="r nowrap">
                            <div className="icon-actions">
                              <button className="icon-btn" title="View" aria-label={`View ${lot.id}`} onClick={() => openAction({ kind: 'inward', id: lot.id, view: true })}>
                                <Eye size={16} />
                              </button>
                              {canQc && lot.qcStatus !== undefined && (
                                <button className="icon-btn" title="Record incoming QC" aria-label={`Incoming QC ${lot.id}`} onClick={() => setQcLot(lot)}>
                                  <ShieldCheck size={16} />
                                </button>
                              )}
                              <Write res="raw_inventory">
                                <button className="icon-btn" title="Edit" aria-label={`Edit ${lot.id}`} onClick={() => openAction({ kind: 'inward', id: lot.id })}>
                                  <Pencil size={16} />
                                </button>
                                <button className="icon-btn danger" title={lotDeleteReason(lot) ?? 'Delete'} aria-label={`Delete ${lot.id}`} disabled={!!lotDeleteReason(lot)} onClick={() => setDeleting(lot)}>
                                  <Trash2 size={16} />
                                </button>
                              </Write>
                            </div>
                          </td>
                        ) : (
                          <td />
                        );
                      })()}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {view === 'issues' &&
          (issues.length === 0 ? (
            <Empty icon={Send} title="No material issued yet" text="Material is issued when a Cutting job starts." />
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Date / Time</th>
                    <th>Job No.</th>
                    <th>Issued To</th>
                    <th>Lot / Note</th>
                    <th className="r">Quantity</th>
                  </tr>
                </thead>
                <tbody>
                  {issues
                    .filter((m) => !toF || m.to === toF)
                    .filter((m) => matches(q, m.jobNo, m.note))
                    .map((m) => (
                      <tr key={m.id}>
                        <td className="nowrap">{fmtDateTime(m.ts)}</td>
                        <td>
                          <JobLink jobNo={m.jobNo} />
                        </td>
                        <td>{m.to}</td>
                        <td className="muted">{m.note}</td>
                        <td className="r qty-cell">
                          <span className="loss">−{fmtNum(m.qty)}</span>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ))}
      </div>
      {opened && <MaterialHistoryModal materialKeyOf={opened} onClose={() => { setOpened(null); cards.back(opened); }} />}
      {qcLot && <LotQcModal lot={qcLot} onClose={() => setQcLot(null)} />}
      {adjusting && <RawAdjustModal lot={adjusting} onClose={() => setAdjusting(null)} />}
      {locating && <LotLocationModal lot={locating} onClose={() => setLocating(null)} />}
      <Confirm
        open={!!deleting}
        title="Delete raw material inward"
        message={deleting ? `Delete lot ${deleting.id} — ${fmtKg(deleting.inwardWeight)}${deleting.inwardQty ? ` (${fmtNum(deleting.inwardQty)} bars)` : ''} of ${deleting.material}? Nothing has been issued from it, so it is removed from stock and the quantity ledger.` : ''}
        confirmLabel="Delete"
        tone="danger"
        onConfirm={() => deleting && void run((ts) => api.deleteInward(deleting.id, ts), { title: 'Inward deleted', message: `${deleting.id} · ${fmtKg(deleting.inwardWeight)} ${deleting.material}` })}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

/**
 * The stock cards without a mouse: ↓ on the page goes to the first card, ← → ↑ ↓ (Home / End) move between cards and the box scrolls
 * along, Enter opens one. At the top or bottom row the arrow is left alone, so it scrolls the page as usual.
 */
function useStockCardKeys() {
  const ref = useRef<HTMLDivElement>(null);
  const list = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('button.kpi') ?? [])];
  const go = (card?: HTMLElement) => {
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'nearest' });
  };
  const dialogOpen = () => !!document.querySelector('.overlay, .drawer, [role="dialog"]');

  useEffect(() => {
    const enter = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || dialogOpen()) return;
      const here = document.activeElement;
      const box = ref.current?.getBoundingClientRect();
      // only from the page itself, and only while the cards are in view (further down the page ↓ keeps scrolling)
      if ((here && here !== document.body && !here.matches('main.content')) || !box || box.top < 0 || box.top > window.innerHeight * 0.75) return;
      const first = list()[0];
      if (!first) return;
      e.preventDefault();
      ref.current!.scrollTop = 0;
      go(first);
    };
    window.addEventListener('keydown', enter);
    return () => window.removeEventListener('keydown', enter);
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const all = list();
    const at = all.indexOf(e.target as HTMLButtonElement);
    if (at < 0) return;
    const perRow = all.filter((c) => c.offsetTop === all[0].offsetTop).length;
    const last = all.length - 1;
    let next = at;
    if (e.key === 'ArrowRight') next = at + 1;
    else if (e.key === 'ArrowLeft') next = at - 1;
    else if (e.key === 'ArrowUp') next = at - perRow;
    // from the row above a short last row, ↓ still reaches that row
    else if (e.key === 'ArrowDown') next = at + perRow <= last ? at + perRow : Math.floor(at / perRow) < Math.floor(last / perRow) ? last : at;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    else return;
    if (next === at || next < 0 || next > last) return;
    e.preventDefault();
    go(all[next]);
  };

  /** after a card's window closes, the keyboard is back on that card (unless another window took its place) */
  const back = (key: string) => window.setTimeout(() => { if (!dialogOpen()) go(list().find((c) => c.dataset.key === key)); }, 0);

  return { ref, onKeyDown, back };
}

/** a stock card opened: everything received of that material + OD, and everything that went out of it */
function MaterialHistoryModal({ materialKeyOf, onClose }: { materialKeyOf: string; onClose: () => void }) {
  const { state, openAction } = useStore();
  const { can } = useAccess();
  const [more, setMore] = useState<string | null>(null); // the receipt / issue row whose details are open
  const lots = state.rawMaterials.filter((l) => materialKey(l.material, l.od) === materialKeyOf);
  if (!lots.length) return null;
  const ids = new Set(lots.map((l) => l.id));
  const party = canSee('party_names');
  const receipts = state.rawInwards.filter((i) => ids.has(i.lotId)).sort((a, b) => a.date.localeCompare(b.date) || a.lotId.localeCompare(b.lotId));
  // a job's issue carries the lot and KG; its date is the latest issue line of that job in the movement ledger
  const issuedOn = (jobNo: string, fallback: string) => state.movements.filter((m) => m.jobNo === jobNo && m.from === 'Raw Inventory').map((m) => m.ts).sort().pop() ?? fallback;
  const toJobs = state.jobs
    .flatMap((j) => j.issues.filter((i) => ids.has(i.lotId)).map((i) => ({ date: issuedOn(j.jobNo, j.createdAt), jobNo: j.jobNo, lotId: i.lotId, qty: i.qty, weight: i.weight })))
    .sort((a, b) => a.date.localeCompare(b.date));
  // scrap, return to supplier and stock-count shortages leave the store without a job
  const others = state.movements
    .filter((m) => m.from === 'Raw Inventory' && ['Scrap', 'Supplier', 'Stock count'].includes(m.to) && [...ids].some((id) => m.note.endsWith(id)))
    .sort((a, b) => a.ts.localeCompare(b.ts));
  const sum = (list: { weight: number }[]) => fmtKg(Math.round(list.reduce((t, x) => t + x.weight, 0) * 1000) / 1000);
  const inStock = Math.round(lots.reduce((t, l) => t + lotAvailableWeight(l), 0) * 1000) / 1000;
  const toggle = (key: string) => setMore((m) => (m === key ? null : key));
  const facts = (cols: number, list: [string, React.ReactNode][], action?: React.ReactNode) => (
    <tr>
      <td colSpan={cols}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '10px 18px', padding: '4px 0' }}>
          {list.map(([k, v]) => (
            <div key={k}>
              <div className="text-xs muted">{k}</div>
              <div className="strong">{v || '—'}</div>
            </div>
          ))}
        </div>
        {action && <div style={{ marginTop: 10 }}>{action}</div>}
      </td>
    </tr>
  );
  const none = (cols: number, text: string) => (
    <tr>
      <td colSpan={cols} className="muted">{text}</td>
    </tr>
  );
  return (
    <Modal open onClose={onClose} size="lg" icon={Layers} title={`${lots[0].material} — OD ${lots[0].od} mm`} subtitle={`${fmtKg(inStock)} in stock · ${sum(receipts)} received · ${sum(toJobs)} issued to jobs`} footer={<button className="btn" onClick={onClose}>Close</button>}>
      <div className="section-label">Receipts ({receipts.length})</div>
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Date</th>
              <th>Lot No.</th>
              {party && <th>Supplier</th>}
              <th className="r">Bars</th>
              <th className="r">Weight</th>
            </tr>
          </thead>
          <tbody>
            {receipts.length === 0 && none(party ? 5 : 4, 'Nothing received yet.')}
            {receipts.map((i) => {
              const lot = lots.find((l) => l.id === i.lotId)!;
              const key = `in:${i.id}`;
              return (
                <Fragment key={i.id}>
                  <tr className="row-click" title="Show details" aria-expanded={more === key} onClick={() => toggle(key)}>
                    <td className="nowrap">{fmtDate(i.date)}</td>
                    <td className="mono strong">{i.lotId}</td>
                    {party && <td>{i.supplier}</td>}
                    <td className="r num">{i.qty > 0 ? fmtNum(i.qty) : '—'}</td>
                    <td className="r num nowrap"><span className="gain">+{fmtKg(i.weight)}</span></td>
                  </tr>
                  {more === key &&
                    facts(
                      party ? 5 : 4,
                      [
                        ['Grade', i.materialType],
                        ...(can('invoices') ? ([['Supplier invoice no.', i.invoiceNo]] as [string, React.ReactNode][]) : []),
                        ...(can('purchase_rates') ? ([['Purchase rate', i.purchaseRate ? `₹ ${i.purchaseRate.toLocaleString('en-IN')} / kg` : '']] as [string, React.ReactNode][]) : []),
                        ...(searchableCol(lot.heatNo, 'raw.heat_no') ? ([['Heat no.', lot.heatNo]] as [string, React.ReactNode][]) : []),
                        ['Purchase order', lot.poNo],
                        ['Location', lotLocationText(lot)],
                        ['Left in this lot', `${fmtKg(lotAvailableWeight(lot))}${lot.inwardQty > 0 ? ` · ${fmtNum(lot.availableQty)} bars` : ''}`],
                        ['Status', <Badge status={lotStatus(lot)} />],
                      ],
                      <button type="button" className="btn btn-sm" onClick={() => { onClose(); openAction({ kind: 'inward', id: lot.id, view: true }); }}>
                        <Eye size={14} /> Open full record
                      </button>,
                    )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="section-label">Issues to jobs ({toJobs.length})</div>
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Date</th>
              <th>Job No.</th>
              <th>Lot No.</th>
              <th className="r">Bars</th>
              <th className="r">Weight</th>
            </tr>
          </thead>
          <tbody>
            {toJobs.length === 0 && none(5, 'Nothing issued to a job yet.')}
            {toJobs.map((i, k) => {
              const job = state.jobs.find((j) => j.jobNo === i.jobNo)!;
              const key = `out:${k}`;
              return (
                <Fragment key={key}>
                  <tr className="row-click" title="Show details" aria-expanded={more === key} onClick={() => toggle(key)}>
                    <td className="nowrap">{fmtDate(i.date.slice(0, 10))}</td>
                    <td><JobLink jobNo={i.jobNo} /></td>
                    <td className="mono">{i.lotId}</td>
                    <td className="r num">{i.qty > 0 ? fmtNum(i.qty) : '—'}</td>
                    <td className="r num nowrap"><span className="loss">−{fmtKg(i.weight)}</span></td>
                  </tr>
                  {more === key &&
                    facts(5, [
                      ['Product', state.products.find((p) => p.id === job.productId)?.name],
                      ...(party ? ([['Customer', job.customer]] as [string, React.ReactNode][]) : []),
                      ['Sales order', job.salesOrderNo],
                      ['Planned quantity', `${fmtNum(job.plannedQty)} PCS`],
                      ['Now at', STAGE_LABEL[job.currentStage as keyof typeof STAGE_LABEL] ?? job.currentStage],
                      ['Job card date', fmtDate(job.createdAt.slice(0, 10))],
                      ['Due date', job.dueDate ? fmtDate(job.dueDate) : ''],
                      ['Priority', job.priority],
                    ])}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {others.length > 0 && (
        <>
          <div className="section-label">Other stock out ({others.length})</div>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>To</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {others.map((m) => (
                  <tr key={m.id}>
                    <td className="nowrap">{fmtDate(m.ts.slice(0, 10))}</td>
                    <td>{m.to}</td>
                    <td className="muted">{m.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}

export function InwardModal({ preset, onClose }: { preset?: { material?: string; od?: number; id?: string; view?: boolean }; onClose: () => void }) {
  const { state, run, masters, busy } = useStore();
  // editing an existing inward: every field can be corrected; what is already issued to production limits quantity, material and size
  const lot = preset?.id ? state.rawMaterials.find((l) => l.id === preset.id) : undefined;
  const issued = lot ? lotIssuedQty(lot) : 0;
  const blocked = lot?.blockedQty ?? 0;
  const first = findMaterial(lot?.material ?? preset?.material ?? '') ?? MATERIAL_MASTER[0];
  const [material, setMaterial] = useState(first.material);
  const [od, setOd] = useState(String(lot?.od ?? preset?.od ?? first.defaultOd));
  const [supplier, setSupplier] = useState(lot?.supplier ?? '');
  const [date, setDate] = useState(lot?.inwardDate ?? todayISO());
  const [invoice, setInvoice] = useState(lot?.invoiceNo ?? '');
  const [rate, setRate] = useState(lot?.purchaseRate ? String(lot.purchaseRate) : '');
  const { can } = useAccess();
  const [heatNo, setHeatNo] = useState(lot?.heatNo ?? '');
  const doc = useDocNo('inward', !lot);
  // bars / pieces are optional: the WEIGHT is the stock (migration 94)
  const [qty, setQty] = useState(lot && lot.inwardQty > 0 ? String(lot.inwardQty) : '');
  const [rack, setRack] = useState(lot?.rack ?? '');
  const [floor, setFloor] = useState(lot?.floor ?? '');
  // the total weight is typed as weighed (no piece length / theoretical weight any more)
  const [weight, setWeight] = useState(lot ? String(lot.inwardWeight) : '');
  // booking the receipt against a purchase order line (optional)
  const [poId, setPoId] = useState<number | null>(null);
  const [poItemId, setPoItemId] = useState<number | null>(null);
  const [unlinked, setUnlinked] = useState(false);
  const linkedPoNo = lot?.poId && !unlinked ? lot.poNo ?? 'a purchase order' : undefined;

  const spec = findMaterial(material) ?? first;
  const qN = qty.trim() === '' ? 0 : Number(qty);
  const odN = Number(od);
  const wN = Number(weight);
  // KG already used from this lot (issued to production or rejected at incoming QC): the weight cannot go below it
  const usedKg = lot ? Math.round((lot.inwardWeight - lotAvailableWeight(lot)) * 1000) / 1000 : 0;

  const errQty = qty.trim() !== '' && (!(qN >= 0) || !Number.isInteger(qN)) ? 'Enter a whole number of bars / pieces' : qN < issued + blocked ? `At least ${fmtNum(issued + blocked)} bars — ${fmtNum(issued)} are issued to production${blocked ? ` and ${fmtNum(blocked)} were rejected at QC` : ''}` : null;
  const errW = weight.trim() === '' ? null : !(wN > 0) ? 'Enter the weight in KG' : wN < usedKg - 0.0005 ? `At least ${fmtKg(usedKg)} — already used from this lot` : null;
  // roles that cannot see supplier names type it write-only; when correcting a lot they may leave it empty (the stored name is kept)
  const valid = (!!supplier || !!poItemId || !!linkedPoNo || (!!lot && !can('party_names'))) && !errQty && !errW && odN > 0 && wN > 0;
  const locChanged = rack !== (lot?.rack ?? '') || floor !== (lot?.floor ?? '');

  const pickMaterial = (m: string) => {
    setMaterial(m);
    const next = findMaterial(m);
    if (next) setOd(String(next.defaultOd));
  };

  const addMaterial = useAddMaterial((n) => pickMaterial(n));
  const addSize = useAddOption('od_size', (v) => setOd(v));

  // PO fields sent with the receipt. New lot: only when a line is chosen. Editing: untouched unless the link is changed; null removes it.
  const poFields = (): { poId?: number | null; poItemId?: number | null } => {
    if (poItemId) return { poId, poItemId };
    if (lot && lot.poId !== undefined) return unlinked ? { poId: null, poItemId: null } : { poId: lot.poId, poItemId: lot.poItemId ?? null };
    return {};
  };

  const submit = async () => {
    if (lot) {
      if (
        await run(
          async (ts) => {
            await api.updateInward(lot.id, { material, materialType: spec.grade, od: odN, supplier, inwardDate: date, qty: qN, weight: wN, heatNo, invoiceNo: can('invoices') ? invoice : '', purchaseRate: can('purchase_rates') && Number(rate) > 0 ? Number(rate) : undefined, ...poFields() }, ts);
            if (locChanged) await api.setLotLocation(lot.id, rack, floor);
          },
          { title: 'Inward updated', message: `${lot.id} · ${wN} KG${qN ? ` (${qN} bars)` : ''} of ${material} OD ${od} mm.` },
        )
      )
        onClose();
      return;
    }
    if (
      await withDocNo(doc.custom, () =>
        run(
          async (ts) => {
            const id = await api.addInward({ material, materialType: spec.grade, od: odN, supplier, inwardDate: date, qty: qN, weight: wN, heatNo, invoiceNo: can('invoices') ? invoice : '', purchaseRate: can('purchase_rates') && Number(rate) > 0 ? Number(rate) : undefined, ...poFields() }, ts);
            if (rack || floor) await api.setLotLocation(id, rack, floor);
          },
          { title: 'Raw material received', message: `${wN} KG${qN ? ` (${qN} bars)` : ''} of ${material} OD ${od} mm added to stock.` },
        ),
      )
    )
      onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      icon={PackagePlus}
      viewOnly={!!preset?.view && !!lot}
      title={lot ? `${preset?.view ? 'View' : 'Edit'} Raw Material Inward — ${lot.id}` : 'Add Raw Material Inward'}
      subtitle="Creates a new stock lot. Lots are consumed oldest-first (FIFO) when Cutting starts."
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!valid || busy} onClick={submit}>
            <ArrowDownToLine size={15} /> {lot ? 'Save Changes' : 'Save Inward'}
          </button>
        </>
      }
    >
      {!lot && (
        <div className="form-grid three">
          <DocNoField label="Lot No." no={doc.no} setNo={doc.setNo} />
        </div>
      )}
      <div className="section-label">Material</div>
      <div className="form-grid three">
        <Field label="Material" required>
          <select value={material} disabled={issued > 0} onChange={(e) => (e.target.value === ADD_NEW ? addMaterial.open() : pickMaterial(e.target.value))}>
            {MATERIAL_FAMILIES.map((fam) => (
              <optgroup key={fam} label={fam}>
                {MATERIAL_MASTER.filter((m) => m.family === fam).map((m) => (
                  <option key={m.material} value={m.material}>
                    {m.material}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value={ADD_NEW}>+ Add new material…</option>
          </select>
          {addMaterial.modal}
        </Field>
        <Field label="Grade / Specification" hint={`Density ${spec.density} g/cm³`}>
          <input className="input" readOnly value={spec.grade} />
        </Field>
        <Field label="OD / Size" required hint={issued > 0 ? 'Locked — some of this lot is already issued' : 'Standard bar diameters'}>
          <select
            value={od}
            disabled={issued > 0}
            onChange={(e) => {
              if (e.target.value === ADD_NEW) return addSize.open();
              setOd(e.target.value);
            }}
          >
            {[...new Set([...STANDARD_OD_MM, Number(od)])].sort((x, y) => x - y).map((d) => (
              <option key={d} value={String(d)}>
                {d} mm
              </option>
            ))}
            <option value={ADD_NEW}>+ Add new size…</option>
          </select>
          {addSize.modal}
        </Field>
      </div>

      <div className="section-label">Receipt</div>
      <div className="form-grid">
        <Field label="Supplier" required>
          {can('party_names') ? (
            <select value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              <option value="">Select supplier…</option>
              {masters.suppliers.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          ) : (
            /* the supplier list is confidential and not offered; the name is required, so it is typed from the challan (write-only: never shown back) */
            <input className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="As on the delivery challan" autoComplete="off" />
          )}
        </Field>
        <Field label="Inward Date" required>
          <input className="input" type="date" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {can('invoices') && (
          <Field label="Supplier Invoice No.">
            <input className="input mono" value={invoice} onChange={(e) => setInvoice(e.target.value)} placeholder="e.g. INV/2026/0412" />
          </Field>
        )}
        {can('purchase_rates') && (
          <Field label="Purchase Rate (₹ / KG)" hint="Confidential — only roles allowed to see purchase rates can enter it">
            <input className="input" type="number" min="0" step="any" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Optional" />
          </Field>
        )}
        <Field label="Heat No. / Mill Cert">
          <input className="input mono" value={heatNo} onChange={(e) => setHeatNo(e.target.value)} placeholder="As per mill test certificate" />
        </Field>
      </div>

      <InwardPoSection
        poId={poId}
        itemId={poItemId}
        supplier={supplier}
        canSeeParty={can('party_names')}
        weight={wN}
        linkedPoNo={linkedPoNo}
        onUnlink={preset?.view ? undefined : () => setUnlinked(true)}
        onPick={(po, item) => {
          setPoId(po?.id ?? null);
          setPoItemId(item?.id ?? null);
          if (!po) return;
          if (can('party_names')) setSupplier(po.supplierName);
          if (!item) return;
          const m = item.material ? findMaterial(item.material) : undefined;
          if (m && m.material !== material) pickMaterial(m.material);
          const d = Number((item.size ?? '').match(/\d+(\.\d+)?/)?.[0]);
          if (d > 0 && STANDARD_OD_MM.includes(d)) setOd(String(d));
          if (can('purchase_rates') && item.rate > 0 && !rate) setRate(String(item.rate));
        }}
      />

      <div className="section-label">Weight &amp; quantity</div>
      <div className="form-grid three">
        <Field label="Total Weight (KG)" required error={errW} hint={qN > 0 && wN > 0 ? `${(wN / qN).toFixed(3)} kg per bar` : 'The weighed weight of the whole lot — this is the stock'}>
          <NumInput value={weight} onChange={setWeight} suffix="KG" step="any" bad={!!errW} autoFocus />
        </Field>
        <Field label="Quantity" error={errQty} hint="Optional — number of bars / pieces">
          <NumInput value={qty} onChange={setQty} bad={!!errQty} suffix="bars" />
        </Field>
      </div>

      <div className="section-label">Storage</div>
      <div className="form-grid three">
        <Field label="Rack" hint="Optional">
          <LocationSelect value={rack} onChange={setRack} options={RACKS} />
        </Field>
        <Field label="Floor / Step" hint="Optional">
          <LocationSelect value={floor} onChange={setFloor} options={FLOORS} />
        </Field>
      </div>

      {valid && !preset?.view && !lot && (
        <div className="callout info">
          <Layers size={16} />
          <div>
            Adds a new lot of <b>{fmtKg(wN)}</b>{qN > 0 ? <> ({fmtNum(qN)} bars)</> : ''} of <b>{material} · OD {od} mm</b>. Job cards take it by weight after
            any older lots of the same material and size (FIFO).
          </div>
        </div>
      )}
    </Modal>
  );
}

const RACKS = ['Rack 1', 'Rack 2', 'Rack 3'];
const FLOORS = ['Floor 1', 'Floor 2', 'Floor 3'];

/** Rack / Floor picker (optional); a value saved earlier that is not in the list is kept as an option */
function LocationSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Not set</option>
      {[...new Set([...options, ...(value ? [value] : [])])].map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

/** "Rack 1 — Floor 2", one part only, or empty */
export const lotLocationText = (l: { rack?: string; floor?: string }) => [l.rack, l.floor].filter(Boolean).join(' — ');

/** Raw Material Stock → where a lot is stored, shown as "Rack 1 — Floor 2" */
function LotLocation({ lot }: { lot: RawMaterialLot }) {
  const text = lotLocationText(lot);
  return text ? (
    <span className="chip nowrap">
      <MapPin size={12} style={{ verticalAlign: '-2px', marginRight: 3 }} />
      {text}
    </span>
  ) : (
    <span className="muted">Not set</span>
  );
}

/** Raw Material Stock → Edit Location: change (or clear) a lot's Rack and Floor / Step at any time, also after it is partly used */
function LotLocationModal({ lot, onClose }: { lot: RawMaterialLot; onClose: () => void }) {
  const { run, busy } = useStore();
  const [rack, setRack] = useState(lot.rack ?? '');
  const [floor, setFloor] = useState(lot.floor ?? '');
  const changed = rack !== (lot.rack ?? '') || floor !== (lot.floor ?? '');
  const submit = async () => {
    if (await run(() => api.setLotLocation(lot.id, rack, floor), { title: 'Location saved', message: `${lot.id} · ${lotLocationText({ rack, floor }) || 'not set'}` })) onClose();
  };
  return (
    <Modal
      dialog
      open
      onClose={onClose}
      icon={MapPin}
      title={`Edit location — ${lot.id}`}
      subtitle={`${lot.material} · OD ${lot.od} mm · ${fmtKg(lotAvailableWeight(lot))} in stock`}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!changed || busy} onClick={submit}>
            Save location
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Rack" hint="Optional">
          <LocationSelect value={rack} onChange={setRack} options={RACKS} />
        </Field>
        <Field label="Floor / Step" hint="Optional">
          <LocationSelect value={floor} onChange={setFloor} options={FLOORS} />
        </Field>
      </div>
    </Modal>
  );
}
