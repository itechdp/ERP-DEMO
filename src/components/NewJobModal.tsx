import * as api from '../db/api';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchOrder } from '../salesmod/service';
import type { OrderLine } from '../salesmod/types';
import { CheckCircle2, Layers, PackagePlus, Scissors } from 'lucide-react';
import { useStore } from '../store/StoreContext';
import { canSee } from '../auth/access';
import { useOrders } from '../salesmod/hooks';
import { useDies } from '../dies/DieContext';
import { withDocNo } from '../db/client';
import { DocNoField, useDocNo } from '../components/DocNoField';
import { lotAvailableWeight, materialKey, parseMaterialKey, STAGE_LABEL } from '../store/engine';
import { entryStage, useProductFlows } from '../products/flow';
import { useStock } from '../stock/service';
import type { ERPState } from '../store/types';
import { findMaterial, pieceWeightKg } from '../store/materials';
import { Field, Modal, NumInput } from './ui';
import { leaveForm } from '../store/forms';
import { fmtKg, fmtNum, todayISO } from './format';

/** raw stock of one material / OD: bars (pieces) and the real weight left */
export function rawStockOf(s: ERPState, key: string) {
  const lots = s.rawMaterials.filter((l) => materialKey(l.material, l.od) === key);
  return { bars: lots.reduce((t, l) => t + l.availableQty, 0), kg: Math.round(lots.reduce((t, l) => t + lotAvailableWeight(l), 0) * 1000) / 1000 };
}

/**
 * FIFO issue preview (read-only), the same rule as the database (migration 87): the WEIGHT cut and the BARS / PIECES consumed are each
 * taken from the oldest lot first. The number of pieces cut does not use up bars.
 */
export function fifoPreview(s: ERPState, key: string, bars: number, kg: number) {
  let leftB = Math.max(0, bars);
  let leftW = Math.max(0, kg);
  const rows: { lotId: string; inwardDate: string; bars: number; kg: number }[] = [];
  const lots = s.rawMaterials
    .filter((l) => materialKey(l.material, l.od) === key && (l.availableQty > 0 || lotAvailableWeight(l) > 0))
    .sort((a, b) => a.inwardDate.localeCompare(b.inwardDate) || a.id.localeCompare(b.id));
  for (const l of lots) {
    if (leftB <= 0 && leftW <= 0.0005) break;
    const b = Math.min(l.availableQty, leftB);
    const w = Math.round(Math.min(lotAvailableWeight(l), leftW) * 1000) / 1000;
    if (b <= 0 && w <= 0) continue;
    rows.push({ lotId: l.id, inwardDate: l.inwardDate, bars: b, kg: w });
    leftB -= b;
    leftW -= w;
  }
  return { rows, shortBars: Math.max(0, leftB), shortKg: leftW > 0.0005 ? Math.round(leftW * 1000) / 1000 : 0 };
}

export function FifoPreview({ keyId, bars, kg }: { keyId: string; bars: number; kg: number }) {
  const { state } = useStore();
  if (!keyId || !(bars > 0 || kg > 0)) return null;
  const { rows, shortBars, shortKg } = fifoPreview(state, keyId, bars || 0, kg || 0);
  const short = shortBars > 0 || shortKg > 0;
  return (
    <div className={`callout ${short ? 'err' : 'info'}`}>
      <Layers size={16} />
      <div>
        <b>Taken from raw stock (oldest lot first):</b>{' '}
        {rows.map((r, i) => (
          <span key={r.lotId}>
            {i > 0 && ' + '}
            <span className="mono">{r.lotId}</span> ({fmtNum(r.bars)} bars · {fmtKg(r.kg)}, inward {r.inwardDate})
          </span>
        ))}
        {short && (
          <div>
            Short by {[shortBars > 0 ? `${fmtNum(shortBars)} bars` : '', shortKg > 0 ? fmtKg(shortKg) : ''].filter(Boolean).join(' and ')} — add a Raw Material Inward first.
          </div>
        )}
      </div>
    </div>
  );
}

/** ISO timestamp for a chosen date, keeping the current time of day */
export const tsFor = (date: string, nowTs: string) => {
  if (!date || date === nowTs.slice(0, 10)) return nowTs;
  const n = new Date(nowTs);
  const d = new Date(date + 'T00:00:00');
  d.setHours(n.getHours(), n.getMinutes(), n.getSeconds());
  return d > n ? nowTs : d.toISOString();
};

/** New Job Card — the same header fields as the client's paper Process Route Card. */
export function NewJobModal({ open, soNo, soItemId, onClose }: { open: boolean; soNo?: string; soItemId?: number; onClose: () => void }) {
  const { state, openAction } = useStore();
  if (!state.products.length)
    return (
      <Modal
        dialog
        open={open}
        onClose={onClose}
        icon={PackagePlus}
        title="No products yet"
        subtitle="A job card is made for a product, so add the product first."
        footer={
          <>
            <button className="btn" onClick={onClose}>
              Close
            </button>
            <button className="btn btn-primary" onClick={() => leaveForm('products')}>
              Go to Product Master
            </button>
          </>
        }
      >
        <p>Open <b>Product Master</b> and add your first product (code, raw material, cutting length, finished weight and heat-treatment settings). Director and Plant Head can do this.</p>
      </Modal>
    );
  return <NewJobForm open={open} presetSo={soNo} presetItem={soItemId} onClose={onClose} openAction={openAction} />;
}

function NewJobForm({ open, presetSo, presetItem, onClose, openAction }: { open: boolean; presetSo?: string; presetItem?: number; onClose: () => void; openAction: ReturnType<typeof useStore>['openAction'] }) {
  const { state, masters, run, openTrace, busy } = useStore();
  const pf = useProductFlows();
  const st = useStock();
  const p0 = state.products[0];
  const [productId, setProductId] = useState(p0.id);
  const product = state.products.find((p) => p.id === productId)!;
  const [matKey, setMatKey] = useState(materialKey(p0.material, p0.od));
  const [cutLen, setCutLen] = useState(String(p0.cuttingLength));
  const [weightG, setWeightG] = useState<string | null>(null);
  const [planned, setPlanned] = useState('');
  // Cutting: the job card takes its raw material when it is made (migration 94): the Total Weight (KG) from the lots' weight, and ONLY
  // the Round Bars Consumed typed here from the bar count — the quantity to cut never uses up bars
  const [bars, setBars] = useState('');
  const [kgTyped, setKgTyped] = useState<string | null>(null);
  const [dieNo, setDieNo] = useState(p0.dieNo);
  const [machineNo, setMachineNo] = useState('');
  const [date, setDate] = useState(todayISO());
  const { data: dieData } = useDies();
  const [customer, setCustomer] = useState('');
  const [soNo, setSoNo] = useState('');
  const { orders } = useOrders();
  const openOrders = orders.filter((o) => o.status === 'Confirmed' || o.status === 'In Production');
  // the chosen order's lines; choosing an order fills in the item (matched by name in Product Master) and the quantity of a PCS line
  const [soLines, setSoLines] = useState<OrderLine[]>([]);
  // the order line this job card is for (migration 97): once the job card is made, that line leaves Pending Sales Orders
  const [soItemId, setSoItemId] = useState<number | undefined>(undefined);
  const findProduct = (name: string) => {
    const n = name.trim().toLowerCase();
    if (!n) return undefined;
    return (
      state.products.find((p) => p.name.trim().toLowerCase() === n) ??
      state.products.find((p) => p.code.trim().toLowerCase() === n) ??
      state.products.find((p) => p.name.trim().toLowerCase().includes(n) || n.includes(p.name.trim().toLowerCase()))
    );
  };
  const applyLine = (l: OrderLine) => {
    setSoItemId(l.id || undefined);
    const p = findProduct(l.product);
    if (p) pickProduct(p.id);
    if (l.qty && l.qty > 0 && (l.uom || 'PCS').toUpperCase() === 'PCS') setPlanned(String(Math.round(l.qty)));
  };
  const pickOrder = (no: string, itemId?: number) => {
    setSoNo(no);
    setSoLines([]);
    setSoItemId(undefined);
    const o = orders.find((x) => x.soNo === no);
    if (o?.customer) setCustomer(o.customer);
    if (!o) return;
    void fetchOrder(o.id)
      .then(({ lines }) => {
        setSoLines(lines);
        // the line asked for (Dashboard → Send to Production), else the first line not sent yet that is in Product Master
        const open = lines.filter((l) => !l.sent);
        const first = (itemId ? lines.find((l) => l.id === itemId) : undefined) ?? open.find((l) => findProduct(l.product)) ?? open[0] ?? lines[0];
        if (first) applyLine(first);
      })
      .catch(() => undefined);
  };
  // opened from Dashboard → Pending Sales Orders → Send to Production: the order is chosen as soon as the orders are loaded
  const presetDone = useRef(false);
  useEffect(() => {
    if (!presetSo || presetDone.current || !orders.some((o) => o.soNo === presetSo)) return;
    presetDone.current = true;
    pickOrder(presetSo, presetItem);
  }, [orders, presetSo]); // eslint-disable-line react-hooks/exhaustive-deps

  const materials = useMemo(() => {
    const m = new Map<string, { kg: number; bars: number }>();
    // every product's raw material is listed, even before it has stock
    for (const p of state.products) m.set(materialKey(p.material, p.od), { kg: 0, bars: 0 });
    for (const l of state.rawMaterials) {
      const k = materialKey(l.material, l.od);
      const g = m.get(k) ?? { kg: 0, bars: 0 };
      m.set(k, { kg: g.kg + lotAvailableWeight(l), bars: g.bars + l.availableQty });
    }
    return [...m.entries()];
  }, [state.rawMaterials, state.products]);

  const doc = useDocNo('job', open);
  const mat = parseMaterialKey(matKey);
  const spec = findMaterial(mat.material);
  const autoWeightG = spec && Number(cutLen) > 0 ? Math.round(pieceWeightKg(mat.od, Number(cutLen), spec.density) * 1000) : 0;
  const weightShown = weightG ?? (autoWeightG ? String(autoWeightG) : '');
  const plannedN = Number(planned);
  // where this product starts: Cutting uses raw bar (net of what other job cards already planned); a later process uses our own stock of parts
  const entry = entryStage(pf.of(productId));
  const fromParts = entry !== 'cutting';
  const partsAvail = st.semiOf(productId, entry)?.available ?? 0;
  const stockNow = rawStockOf(state, matKey);
  // a product that starts after Cutting uses our parts stock, which is still limited; the quantity to CUT is not limited by the bar count
  const errPlanned = planned === '' ? null : !(plannedN > 0) || !Number.isInteger(plannedN) ? 'Enter a whole quantity' : fromParts && plannedN > partsAvail ? `Only ${partsAvail} PCS in stock for ${STAGE_LABEL[entry]}` : null;
  const barsN = bars.trim() === '' ? 0 : Number(bars);
  // bars come off the bar count only as typed; the only limit is the bars really in stock
  const errBars = fromParts || bars.trim() === '' ? null : !(barsN >= 0) || !Number.isInteger(barsN) ? 'Enter a whole number' : barsN > stockNow.bars ? `Only ${fmtNum(stockNow.bars)} bars in stock` : null;
  // the weight this job takes from stock: pieces × weight per piece, or typed over
  const autoKg = !fromParts && plannedN > 0 && Number(weightShown) > 0 ? Math.round(plannedN * Number(weightShown)) / 1000 : 0;
  const kgShown = kgTyped ?? (autoKg ? String(autoKg) : '');
  const cutKg = fromParts ? 0 : Number(kgShown) || 0;
  // the ONLY stock check: the weight
  const errKg = fromParts ? null : kgShown.trim() === '' ? (planned === '' ? null : 'Enter the total weight') : !(cutKg > 0) ? 'Enter the weight in KG' : cutKg > stockNow.kg + 0.0005 ? `Only ${fmtKg(stockNow.kg)} in stock` : null;
  const invalid = planned === '' || !!errPlanned || !!errBars || !!errKg || (!fromParts && !(cutKg > 0)) || !(Number(cutLen) > 0);

  const pickProduct = (id: string) => {
    const p = state.products.find((x) => x.id === id)!;
    setProductId(id);
    setMatKey(materialKey(p.material, p.od));
    setCutLen(String(p.cuttingLength));
    setDieNo(p.dieNo);
    setWeightG(null);
    setKgTyped(null);
  };

  const submit = async () => {
    let created = '';
    const ok = await withDocNo(doc.custom, () => run(
      async (now) => {
        const input = { productId, plannedQty: plannedN, customer: customer || undefined, salesOrderNo: soNo || undefined, salesOrderItemId: soNo ? soItemId : undefined, materialKey: matKey, cuttingLength: Number(cutLen), pieceWeightG: Number(weightShown) || undefined, dieNo, machineNo };
        created = fromParts ? await api.createJob(input, tsFor(date, now)) : await api.createJobWithStock({ ...input, weightKg: cutKg, bars: barsN }, tsFor(date, now));
      },
      { title: 'Job card created', message: fromParts ? `${plannedN} PCS of ${product.name} taken from our stock — it starts at ${STAGE_LABEL[entry]}.` : `${plannedN} PCS of ${product.name} to cut · ${fmtKg(cutKg)}${barsN ? ` and ${fmtNum(barsN)} bars` : ''} taken from Raw Inventory.` },
    ));
    if (ok) {
      onClose();
      setTimeout(() => openTrace(created), 250);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      icon={Scissors}
      title="New Job Card"
      subtitle="Same fields as the Process Route Card. The Job Card No. stays with the material up to Dispatch."
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={invalid || busy} onClick={submit}>
            Create Job Card
          </button>
        </>
      }
    >
      <div className="form-grid three">
        <DocNoField label="Job Card No." no={doc.no} setNo={doc.setNo} />
        <Field label="Date">
          <input className="input" type="date" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {canSee('party_names') && (
          <Field label="Customer" hint="Leave empty to use the product's customer">
            <select value={customer} onChange={(e) => setCustomer(e.target.value)}>
              <option value="">{product.defaultCustomer ? `${product.defaultCustomer} (product's customer)` : '— none —'}</option>
              {[...new Set([...masters.customers, ...(customer ? [customer] : [])])].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        )}
        {openOrders.length > 0 && (
          <Field label="Sales Order" hint="Which order this job card is for">
            <select value={soNo} onChange={(e) => pickOrder(e.target.value)}>
              <option value="">— not for an order —</option>
              {openOrders.map((o) => (
                <option key={o.id} value={o.soNo}>{o.soNo}{canSee('party_names') && o.customer ? ` — ${o.customer}` : ''}</option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Item Name" required>
          <select value={productId} onChange={(e) => pickProduct(e.target.value)}>
            {state.products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        {!fromParts && (
        <Field label="Material / Bar OD" required hint={`${fmtKg(stockNow.kg)} · ${fmtNum(stockNow.bars)} bars in stock`}>
          <select
            value={matKey}
            onChange={(e) => {
              setMatKey(e.target.value);
              setWeightG(null);
              setKgTyped(null);
            }}
          >
            {materials.map(([k, a]) => (
              <option key={k} value={k}>
                {k.split('|')[0]} — Ø{k.split('|')[1]} ({fmtNum(Math.round(a.kg * 10) / 10)} KG · {fmtNum(a.bars)} bars)
              </option>
            ))}
          </select>
        </Field>
        )}
        {!fromParts && (
        <Field label="Length" required>
          <NumInput
            value={cutLen}
            onChange={(v) => {
              setCutLen(v);
              setWeightG(null);
            }}
            suffix="mm"
            step="any"
          />
        </Field>
        )}
        {!fromParts && (
        <Field label="Weight per piece" hint={autoWeightG ? `Auto from Ø${mat.od} × ${cutLen} mm` : undefined}>
          <NumInput
            value={weightShown}
            onChange={(v) => {
              setWeightG(v);
              setKgTyped(null);
            }}
            suffix="g"
          />
        </Field>
        )}
        <Field label={fromParts ? `Qty to ${STAGE_LABEL[entry]}` : 'Qty to Cut'} required error={errPlanned} hint={fromParts ? `${fmtNum(partsAvail)} PCS in our stock` : 'Pieces to cut — not limited by the bar count'}>
          <NumInput
            value={planned}
            onChange={(v) => {
              setPlanned(v);
              setKgTyped(null);
            }}
            bad={!!errPlanned}
            autoFocus
          />
        </Field>
        {!fromParts && (
          <Field label="Round Bars Consumed" error={errBars} hint={`Only this many come off the bar count · ${fmtNum(stockNow.bars)} bars in stock`}>
            <NumInput value={bars} onChange={setBars} bad={!!errBars} suffix="bars" />
          </Field>
        )}
        {!fromParts && (
          <Field label="Total Weight (KG)" required error={errKg} hint={autoKg && kgTyped === null ? `${fmtNum(plannedN)} × ${weightShown} g · ${fmtKg(stockNow.kg)} in stock` : `Taken from Raw Inventory · ${fmtKg(stockNow.kg)} in stock`}>
            <NumInput value={kgShown} onChange={setKgTyped} bad={!!errKg} suffix="KG" step="any" />
          </Field>
        )}
        <Field label="Die No.">
          <input className="input mono" list="job-die-list" value={dieNo} onChange={(e) => setDieNo(e.target.value)} placeholder="Optional — pick a forging die" />
          <datalist id="job-die-list">
            {dieData.forgingDies.filter((d) => d.status === 'Available' || d.status === 'In Production').map((d) => (
              <option key={d.code} value={d.code}>{d.status}</option>
            ))}
          </datalist>
        </Field>
        <Field label="Machine No.">
          <select value={machineNo} onChange={(e) => setMachineNo(e.target.value)}>
            <option value="">Optional</option>
            {[...masters.machines.cutting, ...masters.machines.forging, ...masters.machines.trimming].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </Field>
      </div>

      {soNo && soLines.length > 0 && (
        <div className={`callout ${soLines.some((l) => findProduct(l.product)) ? 'info' : 'warn'}`} style={{ marginBottom: 12 }}>
          <div style={{ flex: 1 }}>
            <b>{soNo}</b>
            {soLines.length > 1
              ? ` has ${soLines.length} items (${soLines.filter((l) => !l.sent).length} not sent yet) — this job card is for ONE item; send the others later:`
              : ':'}
            <div style={{ display: 'grid', gap: 4, marginTop: 6, maxHeight: 220, overflowY: 'auto' }}>
              {soLines.map((l, k) => {
                const p = findProduct(l.product);
                const on = l.id ? l.id === soItemId : !!p && p.id === productId;
                return (
                  <button
                    key={l.id ?? k}
                    type="button"
                    className={`btn btn-sm ${on ? 'btn-primary' : 'btn-subtle'}`}
                    style={{ justifyContent: 'flex-start', textAlign: 'left', opacity: l.sent && !on ? 0.65 : 1 }}
                    onClick={() => applyLine(l)}
                    title={l.sent ? `Already sent to production (${l.jobNos}) — pick it only to make another job card for it` : p ? `Use ${p.name}` : 'No product with this name in Product Master'}
                  >
                    {l.sent && <CheckCircle2 size={13} />}
                    {soLines.length > 1 ? `${k + 1}. ` : ''}
                    {l.product || '—'}
                    {l.qty ? ` — Qty: ${fmtNum(l.qty)} ${l.uom || 'PCS'}` : ''}
                    {l.sent ? ` · sent (${l.jobNos})` : ''}
                    {!p ? ' (not in Product Master)' : ''}
                  </button>
                );
              })}
            </div>
            {!soLines.some((l) => findProduct(l.product)) && <div style={{ marginTop: 6 }}>No product in Product Master has this name — choose the Item Name yourself.</div>}
          </div>
        </div>
      )}

      {fromParts ? (
        <div className={`callout ${partsAvail > 0 ? 'info' : 'warn'}`}>
          <PackagePlus size={16} />
          <div style={{ flex: 1 }}>
            {product.name} starts at <b>{STAGE_LABEL[entry]}</b>, so the pieces come from our stock of parts: <b>{fmtNum(partsAvail)} PCS</b> ready for {STAGE_LABEL[entry]}.
            {partsAvail === 0 && ' Add the stock on this product in Product Master first.'}
          </div>
          <button className="btn btn-sm btn-primary" onClick={() => leaveForm('products')}>
            Product Master
          </button>
        </div>
      ) : stockNow.kg <= 0 ? (
        <div className="callout warn">
          <PackagePlus size={16} />
          <div style={{ flex: 1 }}>
            No stock of <b>{mat.material} Ø{mat.od} mm</b>. Add a raw material inward first.
          </div>
          <button className="btn btn-sm btn-primary" onClick={() => openAction({ kind: 'inward', material: mat.material, od: mat.od })}>
            Add Raw Material Inward
          </button>
        </div>
      ) : (
        <FifoPreview keyId={matKey} bars={barsN} kg={cutKg} />
      )}
    </Modal>
  );
}
