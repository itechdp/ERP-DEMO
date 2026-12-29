// Credit Note · Debit Note form (Account Vouchers → Payments & Receipts). Voucher type (With / Without Stock), category (Debtors / Creditors),
// party, original invoice, reason, item / ledger lines with GST, remarks. Saved as a voucher (migrations 119 + 121); the list is the normal voucher list.
import { useEffect, useState } from 'react';
import { ArrowLeft, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useAccess } from '../../auth/access';
import { Confirm, Empty, Field, PageHeader, go } from '../../components/ui';
import { fmtDate } from '../../components/format';
import { DocButtons, DocMenu, listSpec } from '../../export/docOutput';
import { useStore } from '../../store/StoreContext';
import { billTotals, inr, lineExclTax, lineInclTax, lineTax, round2 } from '../engine';
import { defaultVoucherDate, useFy } from '../fy';
import { noteListDoc, noteSpec } from '../print';
import { DEFAULT_REASONS, deleteNoteReason, saveNoteReason, saveVoucher, useItems, useNoteReasons, type NoteReason } from '../service';
import { NOTE_IMPACTS, type Account, type NoteImpact, type Voucher, type VoucherKind } from '../types';
import { AccountPicker, BooksGate, FyDateHint, av, goBack, nextAccNo, useAccBooks } from '../components';
import { ComboBox } from '../ComboBox';
import { useUnits } from '../../units/useUnits';

const TAX_RATES = ['0', '5', '12', '18', '28'];
type Line = { key: string; pick: string; itemName: string; hsnCode: string; qty: string; unit: string; rate: string; gstType: 'CGST/SGST' | 'IGST'; taxRate: string };
let seq = 0;
const emptyLine = (): Line => ({ key: `n${++seq}`, pick: '', itemName: '', hsnCode: '', qty: '1', unit: '', rate: '', gstType: 'CGST/SGST', taxRate: '0' });

export function NoteForm({ kind, query }: { kind: Extract<VoucherKind, 'credit_note' | 'debit_note'>; query: URLSearchParams }) {
  const credit = kind === 'credit_note';
  const title = credit ? 'Credit Note' : 'Debit Note';
  const short = credit ? 'CN' : 'DN';
  const { books, loading, error, reload } = useAccBooks();
  const { items: itemList } = useItems();
  const { canWrite } = useAccess();
  const { toast, state } = useStore();
  const [fy] = useFy();
  const id = Number(query.get('id')) || null;
  const back = query.get('back');
  const [mode, setMode] = useState<'new' | 'view' | 'edit'>(id ? (query.get('mode') === 'edit' ? 'edit' : 'view') : 'new');
  const isView = mode === 'view';
  const write = canWrite('account_vouchers');
  const view = credit ? 'credit-note' : 'debit-note';
  const leave = () => goBack(back, av(view));
  const record: Voucher | undefined = id ? books?.vouchers.find((v) => v.id === id && v.kind === kind) : undefined;

  const [effect, setEffect] = useState<'With Stock' | 'Without Stock'>('With Stock');
  const [category, setCategory] = useState<'Debtors' | 'Creditors'>(credit ? 'Debtors' : 'Creditors');
  const [impact, setImpact] = useState<NoteImpact>(credit ? 'Decrease Sales' : 'Decrease Purchase');
  const [party, setParty] = useState<number | null>(null);
  const [date, setDate] = useState(defaultVoucherDate(fy));
  const [docNo, setDocNo] = useState('');
  const [docDate, setDocDate] = useState('');
  const [invNo, setInvNo] = useState('');
  const [invDate, setInvDate] = useState('');
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [loaded, setLoaded] = useState(!id);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id || loaded || !books || !record) return;
    setEffect(record.noteEffect === 'Without Stock' ? 'Without Stock' : 'With Stock');
    setCategory(record.noteCategory === 'Creditors' ? 'Creditors' : record.noteCategory === 'Debtors' ? 'Debtors' : credit ? 'Debtors' : 'Creditors');
    setImpact((NOTE_IMPACTS as readonly string[]).includes(record.noteImpact) ? (record.noteImpact as NoteImpact) : credit ? 'Decrease Sales' : 'Decrease Purchase');
    setParty(credit ? record.from : record.to);
    setDate(record.date);
    setDocNo(record.docNo);
    setDocDate(record.docDate);
    setInvNo(record.origInvoiceNo || record.billNo);
    setInvDate(record.origInvoiceDate);
    setReason(record.reason);
    setRemarks(record.remarks || record.narration);
    setLines(record.noteItems.length ? record.noteItems.map((i) => ({ key: `n${++seq}`, pick: '', itemName: i.itemName, hsnCode: i.hsnCode, qty: String(i.qty), unit: i.unit, rate: String(i.rate), gstType: i.gstType, taxRate: String(i.taxRate) })) : [emptyLine()]);
    setLoaded(true);
  }, [id, loaded, books, record, credit]);

  const accounts = books?.accounts ?? [];
  // customers AND suppliers are offered together; the party picked decides the category
  // the chosen category is listed first
  const firstGroup = category === 'Creditors' ? 'Sundry Creditors' : 'Sundry Debtors';
  const partyList = accounts
    .filter((a) => a.group === 'Sundry Debtors' || a.group === 'Sundry Creditors')
    .sort((a, b) => Number(b.group === firstGroup) - Number(a.group === firstGroup));
  // the other side of the note is found by itself: the Sales Account (Credit Note) or Purchase Account (Debit Note) — a "return" account first
  const counterGroup = impact.includes('Sales') ? 'Sales Account' : 'Purchase Account';
  const counters = accounts.filter((a) => a.group === counterGroup);
  const counter = counters.find((a) => /return/i.test(a.name)) ?? counters[0];
  const ledger = record ? (credit ? record.to : record.from) : counter?.id ?? null;
  const totals = billTotals(lines, 0);
  const igst = lines.some((l) => l.gstType === 'IGST');
  const rateOf = (i: { sellRate: number; purchaseRate: number }) => (credit ? i.sellRate : i.purchaseRate);
  const activeItems = itemList.filter((i) => i.active);
  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const pickItem = (key: string, v: string) => {
    if (v.startsWith('p:')) {
      const p = state.products.find((x) => x.id === v.slice(2));
      if (p) setLine(key, { pick: v, itemName: p.name, hsnCode: '', rate: p.salesRate && credit ? String(p.salesRate) : '', taxRate: '0' });
    } else if (v.startsWith('i:')) {
      const it = itemList.find((x) => x.id === Number(v.slice(2)));
      if (it) setLine(key, { pick: v, itemName: it.name, hsnCode: it.hsnCode, unit: it.unit || '', rate: String(rateOf(it)), taxRate: String(it.taxRate) });
    } else setLine(key, { pick: '' });
  };
  // One box: type to search or choose from the list; an exact match fills HSN / rate / tax.
  const typeItem = (key: string, text: string) => {
    const it = activeItems.find((x) => x.name === text);
    if (it) return pickItem(key, `i:${it.id}`);
    const pr = state.products.find((x) => x.name === text);
    if (pr) return pickItem(key, `p:${pr.id}`);
    setLine(key, { itemName: text, pick: '' });
  };
  const itemOptions = [...activeItems.map((i) => ({ value: i.name })), ...state.products.map((p) => ({ value: p.name, sub: p.code }))];
  const unitCodes = useUnits().all.filter((u) => u.active).map((u) => u.code);
  const { reasons } = useNoteReasons();
  const reasonList = reasons.some((r) => r.active) ? reasons.filter((r) => r.active).map((r) => r.name) : DEFAULT_REASONS;
  // Original Invoice Reference: the party's bills (sales bills for a customer, purchase bills for a supplier); a number not in the books can still be typed
  const billKind = category === 'Creditors' ? 'purchase' : 'sales';
  const invoiceBills = (books?.bills ?? []).filter((b) => b.kind === billKind && (!party || b.account === party)).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const linkedBill = invNo ? invoiceBills.find((b) => b.no === invNo) : undefined;
  const pickInvoice = (no: string) => {
    setInvNo(no);
    const found = invoiceBills.filter((b) => b.no === no);
    if (found.length !== 1) return; // two suppliers can use the same number: choose the party first
    setInvDate(found[0].date);
    if (!party && found[0].account != null) setParty(found[0].account);
  };
  const changeCategory = (c: 'Debtors' | 'Creditors') => {
    if (c === category) return;
    setCategory(c);
  };

  const save = async () => {
    if (!party) return toast({ kind: 'error', title: `Please select the ${category === 'Debtors' ? 'customer' : 'supplier'}` });
    if (!ledger) return toast({ kind: 'error', title: `Add an account under the group “${counterGroup}” first`, message: 'The note needs a Sales / Purchase account to post against (Account Vouchers → Account).' });
    if (party === ledger) return toast({ kind: 'error', title: 'The party and the posting account must be different' });
    if (!reason.trim()) return toast({ kind: 'error', title: 'Please give the reason for the note' });
    if (!lines.some((l) => l.itemName.trim())) return toast({ kind: 'error', title: 'Add at least one item or ledger detail' });
    if (!(totals.total > 0)) return toast({ kind: 'error', title: 'The total amount must be greater than 0' });
    setBusy(true);
    try {
      const r = await saveVoucher(
        kind,
        mode === 'edit' ? id : null,
        {
          from: credit ? party : ledger,
          to: credit ? ledger : party,
          amount: String(totals.total),
          date,
          narration: remarks || reason,
          refNo: '',
          billNo: invNo,
          chequeNo: '',
          txnType: '',
          drawnOn: '',
          denomination: null,
          returnDenomination: null,
          allocations: [],
          note: { effect, category, impact, origInvoiceNo: invNo, origInvoiceDate: invDate, reason, remarks, docNo, docDate, items: lines.filter((l) => l.itemName.trim()).map(({ itemName, hsnCode, qty, unit, rate, gstType, taxRate }) => ({ itemName, hsnCode, qty, unit, rate, gstType, taxRate })) },
        },
        null,
      );
      toast({ kind: 'success', title: `${title} ${r.voucher_no} saved` });
      leave();
    } catch (e) {
      toast({ kind: 'error', title: `Could not save the ${title.toLowerCase()}`, message: e instanceof Error ? e.message : String(e) });
      setBusy(false);
    }
  };

  const names = Object.fromEntries(accounts.map((a: Account) => [a.id, a.name])) as Record<number, string>;
  const notFound = !!id && !!books && !record;
  const seg = <T extends string>(value: T, set: (v: T) => void, opts: { v: T; label: string }[], aria: string) => (
    <div className="seg" role="tablist" aria-label={aria}>
      {opts.map((o) => (
        <button key={o.v} type="button" role="tab" aria-selected={value === o.v} className={value === o.v ? 'on' : ''} onClick={() => set(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <PageHeader
        eyebrow={`Accounting · ${title}`}
        title={`${isView ? 'View' : mode === 'edit' ? 'Edit' : 'Add'} ${title}`}
        actions={
          <>
            {isView && record && <DocButtons build={(u) => noteSpec(record, names, u, accounts.find((a) => a.id === (credit ? record.from : record.to)))} />}
            <button className="btn" onClick={leave}>
              <ArrowLeft size={15} /> Back
            </button>
          </>
        }
      />
      <BooksGate loading={(loading && !books) || (!loaded && !notFound)} error={error} reload={reload}>
        {notFound ? (
          <div className="card">
            <Empty title={`${title} not found`} text="It may have been deleted." action={<button className="btn" onClick={() => go(av(view))}>Back to the list</button>} />
          </div>
        ) : (
          <div className="card">
            <div className="card-body form-page">
              <fieldset className="ro-form" disabled={isView} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                <div className="acct-stack">
                  <div className="form-grid three">
                    <Field label="Voucher Type" required hint={effect === 'With Stock' ? 'The returned quantity is written on the note; inventory is not adjusted by it.' : undefined}>
                      {seg(effect, setEffect, [{ v: 'With Stock', label: `${short} With Stock` }, { v: 'Without Stock', label: `${short} Without Stock` }], 'Voucher type')}
                    </Field>
                    <Field label="Category" required>
                      {seg(category, changeCategory, [{ v: 'Debtors', label: 'Debtors' }, { v: 'Creditors', label: 'Creditors' }], 'Category')}
                    </Field>
                    <Field label="Effect" required hint="What this note does to the books.">
                      <select value={impact} onChange={(e) => setImpact(e.target.value as NoteImpact)}>
                        {NOTE_IMPACTS.map((x) => <option key={x}>{x}</option>)}
                      </select>
                    </Field>
                    <Field label="Voucher Number (Auto)">
                      <div className="acct-auto" title="Given when you save"><b className="mono">{record ? record.no : nextAccNo((books?.vouchers ?? []).map((v) => v.no), `${short}${effect === 'Without Stock' ? 'W' : 'S'}-`, date)}</b></div>
                    </Field>
                    <Field label="Voucher Date">
                      <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                      <FyDateHint date={date} />
                    </Field>
                    <Field label="Customer / Supplier Name and Code" required>
                      <AccountPicker groups={['Sundry Debtors', 'Sundry Creditors']} accounts={partyList} value={party} onChange={(v) => { setParty(v); const a = accounts.find((x) => x.id === v); if (a) setCategory(a.group === 'Sundry Creditors' ? 'Creditors' : 'Debtors'); }} placeholder="Select customer or supplier" disabled={isView} emptyText="No customers or suppliers — add one under Account Vouchers → Account" />
                    </Field>
                  </div>

                  <div className="form-grid three">
                    <Field label="Document No.">
                      <input className="input" placeholder="Document no." value={docNo} onChange={(e) => setDocNo(e.target.value)} />
                    </Field>
                    <Field label="Document Date">
                      <input className="input" type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
                    </Field>
                    <Field label="Original Invoice Reference">
                      <ComboBox value={invNo} onChange={pickInvoice} options={invoiceBills.map((b) => ({ value: b.no, sub: `${fmtDate(b.date)} · ${inr(b.total)}${party ? '' : ` · ${names[b.account ?? 0] ?? b.partyName}`}` }))} placeholder="Search or type invoice no." ariaLabel="Original invoice reference" />
                      {linkedBill && (
                        <a className="text-xs" style={{ display: 'inline-block', marginTop: 4, cursor: 'pointer' }} onClick={() => go(av(linkedBill.kind === 'sales' ? 'sales-bill' : 'purchase-bill', { id: linkedBill.id, mode: 'view' }))}>
                          Open {linkedBill.kind === 'sales' ? 'sales' : 'purchase'} bill {linkedBill.no}
                        </a>
                      )}
                    </Field>
                    <Field label="Original Invoice Date">
                      <input className="input" type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} />
                    </Field>
                    <Field label="Reason" required>
                      <ComboBox value={reason} onChange={setReason} options={reasonList.map((r) => ({ value: r }))} placeholder="Choose or type a reason" ariaLabel="Reason" footer={<button type="button" className="acct-pick-add" onMouseDown={(e) => e.preventDefault()} onClick={() => go(av('note-reasons'))}>Manage reasons in the master</button>} />
                    </Field>
                  </div>

                  <div>
                    <div className="acct-panel-h" style={{ justifyContent: 'space-between' }}>
                      <span>Item / Ledger Details</span>
                      {!isView && (
                        <button type="button" className="btn btn-sm" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
                          <Plus size={14} /> Add line
                        </button>
                      )}
                    </div>
<div className="table-wrap">
                      <table className="tbl form-tbl">
                        <thead>
                          <tr>
                            <th style={{ minWidth: 260 }}>Item / Ledger</th>
                            <th>HSN</th>
                            <th className="r">Quantity</th>
                            <th>Unit</th>
                            <th className="r">Rate</th>
                            <th>GST Type</th>
                            <th>Tax %</th>
                            <th className="r">Taxable Amount</th>
                            <th className="r">{igst ? 'IGST' : 'CGST / SGST'}</th>
                            <th className="r">Total Amount</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {lines.map((l) => (
                            <tr key={l.key}>
                              <td>
                                <ComboBox value={l.itemName} onChange={(t) => typeItem(l.key, t)} options={itemOptions} placeholder="Search or pick an item…" ariaLabel="Item or ledger detail" />
                              </td>
                              <td><input style={{ width: 90 }} value={l.hsnCode} onChange={(e) => setLine(l.key, { hsnCode: e.target.value })} aria-label="HSN code" /></td>
                              <td><input style={{ width: 80, textAlign: 'right' }} type="number" min={0} step="any" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} aria-label="Quantity" /></td>
                              <td>
                                <select value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })} aria-label="Unit" style={{ minWidth: 84 }}>
                                  <option value="">—</option>
                                  {[...new Set([...(l.unit ? [l.unit] : []), ...unitCodes])].map((u) => <option key={u} value={u}>{u}</option>)}
                                </select>
                              </td>
                              <td><input style={{ width: 110, textAlign: 'right' }} type="number" min={0} step="0.01" value={l.rate} onChange={(e) => setLine(l.key, { rate: e.target.value })} aria-label="Rate" /></td>
                              <td>
                                <select style={{ minWidth: 120 }} value={l.gstType} onChange={(e) => setLine(l.key, { gstType: e.target.value as Line['gstType'] })} aria-label="GST type">
                                  <option>CGST/SGST</option>
                                  <option>IGST</option>
                                </select>
                              </td>
                              <td>
                                <select style={{ minWidth: 90 }} value={l.taxRate} onChange={(e) => setLine(l.key, { taxRate: e.target.value })} aria-label="Tax rate">
                                  {[...new Set([...TAX_RATES, l.taxRate])].map((t) => <option key={t} value={t}>{t}%</option>)}
                                </select>
                              </td>
                              <td className="r num nowrap">{inr(lineExclTax(l))}</td>
                              <td className="r num nowrap">{inr(lineTax(l))}</td>
                              <td className="r num nowrap strong">{inr(lineInclTax(l))}</td>
                              <td>
                                {!isView && (
                                  <button type="button" className="icon-btn danger" disabled={lines.length === 1} title="Remove line" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))}>
                                    <Trash2 size={15} />
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="acct-totals">
                    <div>
                      <span className="muted">Taxable Amount</span>
                      <b className="num">{inr(totals.taxable)}</b>
                    </div>
                    {igst ? (
                      <div>
                        <span className="muted">IGST</span>
                        <b className="num">{inr(totals.tax)}</b>
                      </div>
                    ) : (
                      <>
                        <div>
                          <span className="muted">CGST</span>
                          <b className="num">{inr(round2(totals.tax / 2))}</b>
                        </div>
                        <div>
                          <span className="muted">SGST</span>
                          <b className="num">{inr(round2(totals.tax - round2(totals.tax / 2)))}</b>
                        </div>
                      </>
                    )}
                    <div className="big">
                      <span>Total Amount</span>
                      <span className="num">{inr(totals.total)}</span>
                    </div>
                  </div>

                  <Field label="Remarks" full>
                    <textarea className="input" placeholder={`Any remarks about this ${title.toLowerCase()}…`} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
                  </Field>
                </div>
              </fieldset>
              <div className="form-actions">
                <button className="btn" onClick={leave}>{isView ? 'Close' : 'Cancel'}</button>
                {isView
                  ? write && (
                      <button className="btn btn-primary" onClick={() => setMode('edit')}>
                        <Pencil size={15} /> Edit
                      </button>
                    )
                  : write && (
                      <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
                        <Save size={15} /> {mode === 'edit' ? 'Save Changes' : `Save ${title}`}
                      </button>
                    )}
              </div>
            </div>
          </div>
        )}
      </BooksGate>
    </>
  );
}

// ------------------------------------------------- register / report downloads ---
/** Excel and PDF of the Credit / Debit Note list: each asks With Stock or Without Stock first */
export function NoteListButtons({ kind, vouchers, accounts, fyLabel }: { kind: 'credit_note' | 'debit_note'; vouchers: Voucher[]; accounts: Account[]; fyLabel: string }) {
  const label = kind === 'credit_note' ? 'Credit Note' : 'Debit Note';
  const choices = (out: 'excel' | 'pdf') =>
    (['With Stock', 'Without Stock'] as const).map((stock) => ({
      label: stock,
      kind: out,
      build: (user: string) => listSpec(noteListDoc(kind, vouchers.filter((v) => (v.noteEffect || 'Without Stock') === stock), accounts, `${label} ${stock}`, fyLabel), user),
    }));
  return (
    <>
      <DocMenu compact={false} label="Excel" title="Download Excel" choices={choices('excel')} />
      <DocMenu compact={false} label="PDF" title="Download PDF" choices={choices('pdf')} />
    </>
  );
}

// ------------------------------------------------- reasons master (Credit / Debit Note) ---
export function NoteReasonsPage() {
  const { reasons, loading, error, reload } = useNoteReasons();
  const { canWrite } = useAccess();
  const { toast } = useStore();
  const write = canWrite('account_vouchers');
  const [name, setName] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [del, setDel] = useState<NoteReason | null>(null);
  const fail = (title: string) => (e: unknown) => toast({ kind: 'error', title, message: e instanceof Error ? e.message : String(e) });
  const add = () => saveNoteReason(null, name, true).then(() => { setName(''); void reload(); }).catch(fail('Could not add the reason'));
  const rename = (r: NoteReason) => saveNoteReason(r.id, editName, r.active).then(() => { setEditId(null); void reload(); }).catch(fail('Could not save the reason'));
  return (
    <>
      <PageHeader
        eyebrow="Accounting · Credit / Debit Note"
        title="Note Reasons"
        subtitle="The reasons offered on Credit Notes and Debit Notes. Add, rename or switch them off here."
        actions={<button className="btn" onClick={() => go(av())}><ArrowLeft size={15} /> Vouchers</button>}
      />
      <div className="card">
        {write && (
          <div className="card-head">
            <div className="table-search-row" style={{ display: 'flex', gap: 8 }}>
              <input className="input" placeholder="New reason…" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && void add()} />
              <button className="btn btn-primary" disabled={!name.trim()} onClick={() => void add()}><Plus size={15} /> Add Reason</button>
            </div>
          </div>
        )}
        {loading ? (
          <div className="card-center-msg">Loading reasons…</div>
        ) : error ? (
          <Empty title="Not available" text={`${error} — run migration 124_note_reasons.sql first.`} action={<button className="btn" onClick={() => void reload()}>Try again</button>} />
        ) : reasons.length === 0 ? (
          <Empty title="No reasons yet" text={`Until you add some, the forms offer: ${DEFAULT_REASONS.join(', ')}.`} />
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Reason</th><th>Status</th>{write && <th className="act">Actions</th>}</tr></thead>
              <tbody>
                {reasons.map((r) => (
                  <tr key={r.id}>
                    <td className="strong">
                      {editId === r.id ? <input className="input" autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void rename(r); if (e.key === 'Escape') setEditId(null); }} /> : r.name}
                    </td>
                    <td>
                      <span className={`badge ${r.active ? 'b-green' : 'b-neutral'}`}>{r.active ? 'Active' : 'Off'}</span>
                    </td>
                    {write && (
                      <td className="act">
                        <div className="icon-actions">
                          {editId === r.id ? (
                            <button className="icon-btn" title="Save" onClick={() => void rename(r)}><Save size={16} /></button>
                          ) : (
                            <button className="icon-btn" title="Rename" onClick={() => { setEditId(r.id); setEditName(r.name); }}><Pencil size={16} /></button>
                          )}
                          <button className="btn btn-sm" onClick={() => saveNoteReason(r.id, r.name, !r.active).then(() => reload()).catch(fail('Could not change the status'))}>{r.active ? 'Turn off' : 'Turn on'}</button>
                          <button className="icon-btn danger" title="Delete" onClick={() => setDel(r)}><Trash2 size={16} /></button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Confirm
        open={!!del}
        title={`Delete reason "${del?.name ?? ''}"?`}
        message="Notes already saved keep the reason they were given."
        confirmLabel="Delete"
        tone="danger"
        onClose={() => setDel(null)}
        onConfirm={() => { const r = del!; deleteNoteReason(r.id).then(() => { toast({ kind: 'success', title: `${r.name} deleted` }); void reload(); }).catch(fail('Could not delete')); }}
      />
    </>
  );
}
