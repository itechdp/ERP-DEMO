// Accounting Report — Day Book, Bank Book, Receivable, Payable, Balance Sheet and Profit & Loss.
import { useMemo, useState } from 'react';
import { FileMinus, AlertTriangle, ArrowLeft, BarChart3, Calendar, ChevronDown, ChevronRight, Clock, ScrollText, IndianRupee, Landmark, Scale, Target, TrendingDown, TrendingUp } from 'lucide-react';
import { Empty, Kpi, PageHeader, Search, Tabs, go } from '../../components/ui';
import { fmtDate, matches } from '../../components/format';
import { usePaged } from '../../components/Pager';
import { DocButtons, ListButtons } from '../../export/docOutput';
import { balanceSheet, dayBookDays, dayBookEntries, dueText, earliestDate, inr, placeOf, profitLoss, receivableAging, receivablePayable, type AgingRow, type DueStatus, type GroupLine } from '../engine';
import { dateOf, inFy, useFy } from '../fy';
import { ACC_FORMS } from '../print';
import { NoteListButtons } from './NotePages';
import type { SheetSpec } from '../../export/xlsxSheet';
import { BooksGate, FySelector, HubCard, ar, av, fyText, useAccBooks, type HubCardDef } from '../components';
import { EntryActions } from './LedgerPages';
import type { DayBookEntry } from '../engine';

const REPORT_CARDS: HubCardDef[] = [
  { title: 'Day Book', description: 'Pick a date and see every transaction recorded that day — sales, purchases, receipts, payments, journals and contra entries, with Debit and Credit side by side.', icon: Calendar, tone: 'amber', to: ar('day-book'), linkText: 'View Day Book' },
  { title: 'Bank Book', description: 'Bank Receipts and Bank Payments only, date-wise — voucher, party, Debit and Credit, with an Excel / PDF export.', icon: Landmark, tone: 'blue', to: ar('bank-book'), linkText: 'View Bank Book' },
  { title: 'Receivable', description: 'Every account that owes you money — all outstanding Debit balances of Sundry Debtors / Creditors in one place.', icon: TrendingUp, tone: 'green', to: ar('receivable'), linkText: 'View Receivable' },
  { title: 'Payable', description: 'Every account you owe money to — all outstanding Credit balances of Sundry Debtors / Creditors in one place.', icon: TrendingDown, tone: 'red', to: ar('payable'), linkText: 'View Payable' },
  { title: 'Credit Note Report', description: 'Every Credit Note of the year, With Stock and Without Stock — party, reason, effect on sales, taxable amount, GST and total, with an Excel / PDF export.', icon: FileMinus, tone: 'green', to: ar('credit-notes'), linkText: 'View Credit Notes' },
  { title: 'Debit Note Report', description: 'Every Debit Note of the year, With Stock and Without Stock — party, reason, effect on purchase, taxable amount, GST and total, with an Excel / PDF export.', icon: FileMinus, tone: 'red', to: ar('debit-notes'), linkText: 'View Debit Notes' },
  { title: 'Balance Sheet', description: "Assets vs. Liabilities & Capital, computed live from every account's closing balance — with Net Profit / Loss folded in and a balance check.", icon: Scale, tone: 'blue', to: ar('balance-sheet'), linkText: 'View Balance Sheet' },
  { title: 'Profit & Loss Account', description: 'Gross Profit from Trading, then Indirect Income vs. Indirect Expense down to Net Profit — every ledger account shown under its group.', icon: BarChart3, tone: 'amber', to: ar('profit-loss'), linkText: 'View Profit & Loss Account' },
];

export function ReportHub() {
  const { books } = useAccBooks();
  return (
    <>
      <PageHeader eyebrow="Accounting" title="Accounting Report" actions={<FySelector earliest={books ? earliestDate(books) : null} />} />
      <div className="acct-cards">
        {REPORT_CARDS.map((c) => (
          <HubCard key={c.title} c={c} />
        ))}
      </div>
    </>
  );
}

const backToReports = (
  <button className="btn btn-subtle" onClick={() => go(ar())}>
    <ArrowLeft size={15} /> Reports
  </button>
);

// --------------------------------------------------------------- day book ---
export function DayBookList() {
  const { books, loading, error, reload } = useAccBooks();
  const [fy] = useFy();
  const [date, setDate] = useState('');
  const days = useMemo(() => (books ? dayBookDays(dayBookEntries(books), fy) : []), [books, fy]);
  const shown = days.filter((d) => !date || d.date === date);
  const pg = usePaged(shown, `${fy.startYear}${date}`);
  return (
    <>
      <PageHeader
        eyebrow="Accounting · Accounting Report"
        title="Day Book"
        subtitle={`Every day of ${fyText(fy)} with transactions. Pick a day to see them.`}
        actions={
          <>
            <FySelector earliest={books ? earliestDate(books) : null} />
            {backToReports}
            <ListButtons doc={() => ({ filename: 'Day Book', title: 'Day Book Summary', form: ACC_FORMS.report, info: [[`FY :- ${fy.label}`]], rows: shown, cols: [{ label: 'Date', key: 'date', kind: 'date' }, { label: 'Voucher No.', key: 'vouchers', width: 40 }, { label: 'Transactions', key: 'count', kind: 'num' }, { label: 'Total (₹)', key: 'total', kind: 'money' }], totals: ['count', 'total'] })} />
          </>
        }
      />
      <BooksGate loading={loading && !books} error={error} reload={reload}>
        <div className="card">
          <div className="card-head">
            <div className="table-search-row">
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Jump to a date" style={{ maxWidth: 200 }} />
              {date && (
                <button className="btn btn-primary" onClick={() => go(ar('day-book', { date }))}>
                  Open {fmtDate(date)} <ChevronRight size={15} />
                </button>
              )}
            </div>
            <div className="right text-xs muted">{shown.length} days</div>
          </div>
          {shown.length === 0 ? (
            <Empty icon={Calendar} title="No transactions" text={date ? 'Nothing was recorded on that date.' : `Nothing recorded in ${fyText(fy)}.`} />
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Voucher No.</th>
                    <th className="r">Transactions</th>
                    <th className="r">Total Debit</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((d) => (
                    <tr key={d.date} className="row-click" onClick={() => go(ar('day-book', { date: d.date }))}>
                      <td className="strong nowrap">{fmtDate(d.date)}</td>
                      <td className="acct-no">{d.vouchers}</td>
                      <td className="r num">{d.count}</td>
                      <td className="r num strong nowrap">{inr(d.total)}</td>
                      <td className="muted">
                        <ChevronRight size={16} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {pg.pager}
            </div>
          )}
        </div>
      </BooksGate>
    </>
  );
}

// -------------------------------------------------------------- bank book ---
/** Bank Payments in the Debit column and Bank Receipts in the Credit column (as the client keeps their book), oldest first */
export function BankBook() {
  const { books, loading, error, reload } = useAccBooks();
  const [fy] = useFy();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [bank, setBank] = useState('');
  const [q, setQ] = useState('');
  const all = useMemo(() => {
    const names = new Map((books?.accounts ?? []).map((a) => [a.id, a.name]));
    return (books?.vouchers ?? [])
      .filter((v) => (v.kind === 'bank_receipt' || v.kind === 'bank_payment') && inFy(dateOf(v.date, v.createdAt), fy))
      .map((v) => {
        const receipt = v.kind === 'bank_receipt';
        const bankId = receipt ? v.to : v.from;
        return { id: v.id, date: v.date, no: v.no, party: names.get(receipt ? v.from : v.to) ?? '', bankId, bank: names.get(bankId) ?? '', type: receipt ? 'Bank Receipt' : 'Bank Payment', debit: receipt ? null : v.amount, credit: receipt ? v.amount : null };
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no, undefined, { numeric: true }));
  }, [books, fy]);
  const banks = [...new Map(all.map((r) => [r.bankId, r.bank])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const rows = all.filter((r) => (!from || r.date >= from) && (!to || r.date <= to) && (!bank || String(r.bankId) === bank) && matches(q, r.no, r.party, r.type, r.bank));
  const pg = usePaged(rows, `${fy.startYear}${from}${to}${bank}${q}`);
  const debit = rows.reduce((s, r) => s + (r.debit ?? 0), 0);
  const credit = rows.reduce((s, r) => s + (r.credit ?? 0), 0);
  const bankName = banks.find(([id]) => String(id) === bank)?.[1];
  return (
    <>
      <PageHeader
        eyebrow="Accounting · Accounting Report"
        title="Bank Book"
        subtitle={`Bank Receipts and Bank Payments of ${fyText(fy)}, date-wise.`}
        actions={
          <>
            <FySelector earliest={books ? earliestDate(books) : null} />
            {backToReports}
            <ListButtons doc={() => ({ filename: 'Bank Book', title: 'Bank Book', form: ACC_FORMS.report, info: [[`FY :- ${fy.label}`, ...(from ? [`From :- ${fmtDate(from)}`] : []), ...(to ? [`To :- ${fmtDate(to)}`] : []), ...(bankName ? [`Bank :- ${bankName}`] : [])]], rows, cols: [{ label: 'Date', key: 'date', kind: 'date' }, { label: 'Voucher No.', key: 'no', width: 18 }, { label: 'Party', key: 'party', width: 32 }, { label: 'Voucher', key: 'type', width: 16 }, { label: 'Debit (₹)', key: 'debit', kind: 'money', width: 16 }, { label: 'Credit (₹)', key: 'credit', kind: 'money', width: 16 }], totals: ['debit', 'credit'] })} />
          </>
        }
      />
      <BooksGate loading={loading && !books} error={error} reload={reload}>
        <div className="card">
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div className="table-search-row" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <Search value={q} onChange={setQ} placeholder="Search by voucher no. or party…" />
              <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" title="From date" style={{ maxWidth: 170 }} />
              <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" title="To date" style={{ maxWidth: 170 }} />
              <select className="input" value={bank} onChange={(e) => setBank(e.target.value)} aria-label="Bank account" style={{ width: 'auto', minWidth: 210, maxWidth: 260 }}>
                <option value="">All bank accounts</option>
                {banks.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </div>
            <div className="right text-xs muted">{rows.length} voucher{rows.length === 1 ? '' : 's'}</div>
          </div>
          {rows.length === 0 ? (
            <Empty icon={Landmark} title="No bank entries" text={`No Bank Receipt or Bank Payment matches in ${fyText(fy)}.`} />
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Voucher No.</th>
                    <th>Party</th>
                    <th>Voucher</th>
                    <th className="r">Debit</th>
                    <th className="r">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((r) => (
                    <tr key={r.id} className="row-click" onClick={() => go(av(r.type === 'Bank Receipt' ? 'bank-receipt' : 'bank-payment', { id: r.id, mode: 'view', back: ar('bank-book') }))}>
                      <td className="nowrap">{fmtDate(r.date)}</td>
                      <td className={`acct-no ${r.type === 'Bank Receipt' ? 'in' : 'out'}`}>{r.no}</td>
                      <td>{r.party || '—'}</td>
                      <td>{r.type}</td>
                      <td className="r num nowrap">{r.debit != null ? <span className="loss">{inr(r.debit)}</span> : ''}</td>
                      <td className="r num nowrap">{r.credit != null ? <span className="gain">{inr(r.credit)}</span> : ''}</td>
                    </tr>
                  ))}
                  <tr className="total-row">
                    <td colSpan={4} className="strong">Total</td>
                    <td className="r num strong nowrap"><span className="loss">{inr(debit)}</span></td>
                    <td className="r num strong nowrap"><span className="gain">{inr(credit)}</span></td>
                  </tr>
                </tbody>
              </table>
              {pg.pager}
            </div>
          )}
        </div>
      </BooksGate>
    </>
  );
}

export function DayBookView({ date }: { date: string }) {
  const { books, loading, error, reload } = useAccBooks();
  const [detail, setDetail] = useState<DayBookEntry | null>(null);
  const rows = useMemo(() => (books ? dayBookEntries(books).filter((e) => e.date === date) : []), [books, date]);
  const total = rows.reduce((s, r) => s + r.amount, 0);
  return (
    <>
      <PageHeader
        eyebrow="Accounting · Day Book"
        title={`Day Book — ${fmtDate(date)}`}
        actions={
          <>
            <ListButtons doc={() => ({ filename: `Day Book ${date}`, title: 'Day Book', form: ACC_FORMS.report, info: [[`Date :- ${fmtDate(date)}`]], rows: rows.map((r) => ({ type: r.voucherType, no: r.voucherNo, dr: r.debitLabel, cr: r.creditLabel, amount: r.amount })), cols: [{ label: 'Voucher Type', key: 'type' }, { label: 'Voucher No.', key: 'no' }, { label: 'Debit', key: 'dr', width: 28 }, { label: 'Credit', key: 'cr', width: 28 }, { label: 'Amount (₹)', key: 'amount', kind: 'money' }], totals: ['amount'] })} />
            <button className="btn" onClick={() => go(ar('day-book'))}>
              <ArrowLeft size={15} /> Back
            </button>
          </>
        }
      />
      <BooksGate loading={loading && !books} error={error} reload={reload}>
        <div className="card">
          {rows.length === 0 ? (
            <Empty icon={Calendar} title="No transactions on this date" />
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Voucher Type</th>
                    <th>Voucher No.</th>
                    <th>Debit</th>
                    <th>Credit</th>
                    <th className="r">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.sourceType}-${r.sourceId}`} className="row-click" onClick={() => setDetail(r)}>
                      <td>{r.voucherType}</td>
                      <td className="acct-no">{r.voucherNo}</td>
                      <td className="acct-debit">{r.debitLabel}</td>
                      <td className="acct-credit">{r.creditLabel}</td>
                      <td className="r num strong nowrap">{inr(r.amount)}</td>
                    </tr>
                  ))}
                  <tr className="total-row">
                    <td colSpan={4} className="strong">
                      Total
                    </td>
                    <td className="r num strong nowrap">{inr(total)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </BooksGate>
      {detail && (
        <EntryActions
          entry={{ sourceType: detail.sourceType, sourceId: detail.sourceId, voucherNo: detail.voucherNo, date: detail.date, particulars: `${detail.debitLabel} Dr / ${detail.creditLabel} Cr`, refNo: '', debit: detail.amount, credit: detail.amount }}
          onClose={() => setDetail(null)}
        />
      )}
    </>
  );
}

// --------------------------------------------------- receivable / payable ---
type DueTab = 'all' | 'overdue' | 'soon' | 'notdue';
const STATUS_BADGE: Record<DueStatus, string> = { Overdue: 'b-red', 'Due soon': 'b-amber', 'Not due': 'b-green', 'No due date': 'b-neutral' };
const statusLine = (r: AgingRow) =>
  r.status === 'Overdue' ? `Overdue ${r.maxOverdueDays} day${r.maxOverdueDays === 1 ? '' : 's'}` : r.status === 'Due soon' || r.status === 'Not due' ? (r.nextDue ? `Next due ${fmtDate(r.nextDue)}` : r.status) : 'No due date';

export function ReceivablePayable({ which }: { which: 'receivable' | 'payable' }) {
  const { books, loading, error, reload } = useAccBooks();
  const [fy] = useFy();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<DueTab>('all');
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const recv = which === 'receivable';
  const all = useMemo(() => (books ? receivableAging(books, receivablePayable(books, fy, which), which) : []), [books, fy, which]);
  const inTab = (r: AgingRow) => tab === 'all' || (tab === 'overdue' ? r.status === 'Overdue' : tab === 'soon' ? r.status === 'Due soon' : r.status === 'Not due' || r.status === 'No due date');
  const rows = all.filter((r) => inTab(r) && matches(q, r.account.name, r.account.group));
  const total = rows.reduce((s, r) => s + r.balance, 0);
  const overdueTotal = all.reduce((s, r) => s + r.overdue, 0);
  const soonTotal = all.reduce((s, r) => s + r.dueSoon, 0);
  const overdueAccounts = all.filter((r) => r.status === 'Overdue').length;
  const pg = usePaged(rows, `${q}${tab}${fy.startYear}`);
  const title = recv ? 'Receivable' : 'Payable';
  const cnt = (f: (r: AgingRow) => boolean) => all.filter(f).length;
  return (
    <>
      <PageHeader
        eyebrow="Accounting · Accounting Report"
        title={`${title} Report`}
        subtitle={`${recv ? 'What every debtor / creditor account owes you' : 'What you owe every debtor / creditor account'} at the end of ${fyText(fy)}, with the due date of each bill (bill date + credit days) and what is overdue today.`}
        actions={
          <>
            <FySelector earliest={books ? earliestDate(books) : null} />
            {backToReports}
            <ListButtons doc={() => ({ filename: `${title} Report`, title: `${title} Report`, form: ACC_FORMS.report, info: [[`FY :- ${fy.label}`]], rows: rows.map((r) => ({ name: r.account.name, group: r.account.group, city: r.account.city, state: r.account.state, amount: r.balance, overdue: r.overdue, status: statusLine(r) })), cols: [{ label: 'Account Name', key: 'name', width: 32 }, { label: 'Group Name', key: 'group', width: 22 }, { label: 'City', key: 'city', width: 18 }, { label: 'State', key: 'state', width: 16 }, { label: `${title} Amount (₹)`, key: 'amount', kind: 'money' }, { label: 'Overdue (₹)', key: 'overdue', kind: 'money' }, { label: 'Due Status', key: 'status', width: 24 }], totals: ['amount', 'overdue'] })} />
          </>
        }
      />
      <BooksGate loading={loading && !books} error={error} reload={reload}>
        <div className="kpis compact">
          <Kpi label={`Total ${title}`} value={inr(all.reduce((s, r) => s + r.balance, 0), 0)} icon={IndianRupee} tone={recv ? 'green' : 'red'} hint={`${all.length} outstanding accounts`} />
          <Kpi label="Overdue" value={inr(overdueTotal, 0)} icon={AlertTriangle} tone="red" hint={`${overdueAccounts} account${overdueAccounts === 1 ? '' : 's'} past the due date`} />
          <Kpi label="Due in next 7 days" value={inr(soonTotal, 0)} icon={Clock} tone="amber" hint={`${cnt((r) => r.status === 'Due soon')} accounts`} />
          <Kpi label={recv ? 'Top Debtor' : 'Top Creditor'} value={all[0] ? inr(all[0].balance, 0) : '—'} icon={Target} tone="violet" hint={all[0]?.account.name ?? 'None'} />
        </div>
        <div className="card">
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 12 }}>
            <Tabs
              value={tab}
              onChange={setTab}
              items={[
                { value: 'all' as DueTab, label: 'All', count: all.length },
                { value: 'overdue' as DueTab, label: 'Overdue', count: overdueAccounts, tone: 'red' },
                { value: 'soon' as DueTab, label: 'Due Soon', count: cnt((r) => r.status === 'Due soon'), tone: 'amber' },
                { value: 'notdue' as DueTab, label: 'Not Due Yet', count: cnt((r) => r.status === 'Not due' || r.status === 'No due date') },
              ]}
            />
          </div>
          <div className="card-head">
            <div className="table-search-row">
              <Search value={q} onChange={setQ} placeholder="Search account…" />
            </div>
            <div className="right text-xs muted">{rows.length} accounts · click a row to see its bills</div>
          </div>
          {rows.length === 0 ? (
            <Empty icon={recv ? TrendingUp : TrendingDown} title={`Nothing ${recv ? 'receivable' : 'payable'}`} text={all.length ? 'No account matches your search or filter.' : `No Sundry Debtor / Creditor account has a ${recv ? 'Debit' : 'Credit'} balance.`} />
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th style={{ width: 28 }} />
                    <th>Account Name</th>
                    <th>Group Name</th>
                    <th>City / State</th>
                    <th className="r">{title} Amount</th>
                    <th className="r">Overdue</th>
                    <th>Due Status</th>
                    <th className="act" />
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((r) => (
                    <FragmentRow key={r.account.id} r={r} recv={recv} open={!!open[r.account.id]} toggle={() => setOpen((o) => ({ ...o, [r.account.id]: !o[r.account.id] }))} />
                  ))}
                  <tr className="total-row">
                    <td colSpan={4} className="strong">
                      Total
                    </td>
                    <td className="r num strong nowrap">{inr(total)}</td>
                    <td className="r num strong nowrap acct-debit">{inr(rows.reduce((s, r) => s + r.overdue, 0))}</td>
                    <td colSpan={2} />
                  </tr>
                </tbody>
              </table>
              {pg.pager}
            </div>
          )}
        </div>
      </BooksGate>
    </>
  );
}

function FragmentRow({ r, recv, open, toggle }: { r: AgingRow; recv: boolean; open: boolean; toggle: () => void }) {
  return (
    <>
      <tr className="row-click" onClick={toggle}>
        <td className="muted">{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
        <td className="strong">{r.account.name}</td>
        <td className="nowrap">{r.account.group}</td>
        <td>{[r.account.city, r.account.state].filter(Boolean).join(', ') || '—'}</td>
        <td className={`r num strong nowrap ${recv ? 'acct-debit' : 'acct-credit'}`}>{inr(r.balance)}</td>
        <td className={`r num nowrap ${r.overdue > 0 ? 'acct-debit' : 'muted'}`}>{r.overdue > 0 ? inr(r.overdue) : '—'}</td>
        <td className="nowrap"><span className={`badge ${STATUS_BADGE[r.status]}`}>{statusLine(r)}</span></td>
        <td className="act" onClick={(e) => e.stopPropagation()}>
          <button className="icon-btn" title="Ledger" onClick={() => go(av('ledger-view', { account: r.account.id }))}>
            <ScrollText size={16} />
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td />
          <td colSpan={7} style={{ paddingTop: 0 }}>
            <table className="tbl compact">
              <thead>
                <tr><th>Bill No.</th><th>Bill Date</th><th>Due Date</th><th className="r">Pending</th><th>Status</th></tr>
              </thead>
              <tbody>
                {r.rows.map((b, i) => (
                  <tr key={`${b.no}-${i}`}>
                    <td className="mono">{b.no}</td>
                    <td className="nowrap">{b.billDate ? fmtDate(b.billDate) : '—'}</td>
                    <td className="nowrap">{b.due ? fmtDate(b.due) : '—'}</td>
                    <td className="r num nowrap">{inr(b.pending)}</td>
                    <td className="nowrap">
                      {b.days == null ? <span className="muted">—</span> : <span className={`badge ${b.days < 0 ? 'b-red' : b.days <= 7 ? 'b-amber' : 'b-green'}`}>{dueText(b.days)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  );
}

// ------------------------------------------------- P&L and balance sheet ---
function Side({ title, tone, lead, groups, trail, total }: { title: string; tone: string; lead?: { label: string; amount: number; sub?: string }[]; groups: GroupLine[]; trail?: { label: string; amount: number }[]; total: number }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <div className={`acct-side acct-tone-${tone}`}>
      <div className="acct-side-h">{title}</div>
      <div className="acct-side-b">
        {lead?.map((l) => (
          <div key={l.label} className="acct-single">
            <span>
              {l.label}
              {l.sub && <small>{l.sub}</small>}
            </span>
            <span className="num">{inr(l.amount)}</span>
          </div>
        ))}
        {groups.length === 0 && !lead?.length && !trail?.length && <div className="card-center-msg">Nothing here.</div>}
        {groups.map((g) => (
          <div key={g.group} className="acct-grp">
            <button type="button" className="acct-grp-h" onClick={() => setOpen((o) => ({ ...o, [g.group]: !o[g.group] }))} aria-expanded={!open[g.group]}>
              <span>{g.group}</span>
              <span className="num">{inr(g.amount)}</span>
            </button>
            {!open[g.group] &&
              g.accounts.map((a) => (
                <div key={a.name} className="acct-grp-a">
                  <span>{a.name}</span>
                  <span className="num">{inr(a.amount)}</span>
                </div>
              ))}
          </div>
        ))}
        {trail?.map((l) => (
          <div key={l.label} className="acct-single">
            <span>{l.label}</span>
            <span className="num">{inr(l.amount)}</span>
          </div>
        ))}
      </div>
      <div className="acct-side-f">
        <span>Total</span>
        <span className="num">{inr(total)}</span>
      </div>
    </div>
  );
}

const groupRows = (gs: GroupLine[]) => gs.flatMap((g) => [{ cells: ['', g.group, g.amount], bold: true }, ...g.accounts.map((a) => ({ cells: ['', `    ${a.name}`, a.amount] }))]);
const tSpec = (title: string, fy: string, left: { title: string; rows: { cells: (string | number)[]; bold?: boolean }[]; total: number }, right: { title: string; rows: { cells: (string | number)[]; bold?: boolean }[]; total: number }, user: string): SheetSpec => ({
  filename: title,
  sheet: title,
  form: ACC_FORMS.report,
  title,
  info: [[`FY :- ${fy}`]],
  widths: [7, 46, 20],
  blocks: [left, right].map((s) => ({ heading: s.title, headers: ['', 'Particulars', 'Amount (₹)'], align: ['center', 'left', 'right'] as ('left' | 'center' | 'right')[], rows: [...s.rows, { cells: ['', 'Total', s.total], bold: true }] })),
  checkedBy: user,
});

export function ProfitLoss() {
  const { books, loading, error, reload } = useAccBooks();
  const [fy] = useFy();
  const pl = useMemo(() => (books ? profitLoss(books, fy) : null), [books, fy]);
  const gp = pl && pl.tradingIncomeTotal ? (pl.grossProfit / pl.tradingIncomeTotal) * 100 : 0;
  return (
    <>
      <PageHeader
        eyebrow="Accounting · Accounting Report"
        title="Profit & Loss Account"
        subtitle={`${fyText(fy)} — Income vs. Expense, computed from every account's movements in the year.`}
        actions={
          <>
            <FySelector earliest={books ? earliestDate(books) : null} />
            {backToReports}
            {pl && (
              <DocButtons
                build={(u) =>
                  tSpec(
                    'Profit & Loss Account',
                    fy.label,
                    { title: 'Income', rows: [{ cells: ['', `Gross Profit (GP ${gp.toFixed(2)}%)`, pl.grossProfit], bold: true }, ...groupRows(pl.incomeGroups), ...(pl.netProfit < 0 ? [{ cells: ['', 'Net Loss b/f from P&L', -pl.netProfit], bold: true }] : [])], total: pl.incomeSideTotal },
                    { title: 'Expense', rows: [...groupRows(pl.expenseGroups), ...(pl.netProfit >= 0 ? [{ cells: ['', 'Net Profit c/o to Capital A/c', pl.netProfit], bold: true }] : [])], total: pl.expenseSideTotal },
                    u,
                  )
                }
              />
            )}
          </>
        }
      />
      <BooksGate loading={loading && !books} error={error} reload={reload}>
        {pl && (
          <>
            <div className="kpis compact">
              <Kpi label="Trading Income" value={inr(pl.tradingIncomeTotal, 0)} icon={TrendingUp} tone="green" hint="Sales bills + trading income groups" />
              <Kpi label="Trading Expense" value={inr(pl.tradingExpenseTotal, 0)} icon={TrendingDown} tone="red" hint="Purchase bills + direct expense groups" />
              <Kpi label="Gross Profit" value={inr(pl.grossProfit, 0)} icon={BarChart3} tone="blue" hint={`GP: ${gp.toFixed(2)}%`} />
              <Kpi label={pl.netProfit >= 0 ? 'Net Profit' : 'Net Loss'} value={inr(Math.abs(pl.netProfit), 0)} icon={IndianRupee} tone={pl.netProfit >= 0 ? 'green' : 'red'} />
            </div>
            <div className="acct-t">
              <Side title="Income" tone="green" lead={[{ label: 'Gross Profit', amount: pl.grossProfit, sub: `GP: ${gp.toFixed(2)}%` }]} groups={pl.incomeGroups} trail={pl.netProfit < 0 ? [{ label: 'Net Loss b/f from P&L', amount: -pl.netProfit }] : undefined} total={pl.incomeSideTotal} />
              <Side title="Expense" tone="red" groups={pl.expenseGroups} trail={pl.netProfit >= 0 ? [{ label: 'Net Profit c/o to Capital A/c', amount: pl.netProfit }] : undefined} total={pl.expenseSideTotal} />
            </div>
          </>
        )}
      </BooksGate>
    </>
  );
}

export function BalanceSheet() {
  const { books, loading, error, reload } = useAccBooks();
  const [fy] = useFy();
  const bs = useMemo(() => (books ? balanceSheet(books, fy) : null), [books, fy]);
  const diff = bs ? Math.round((bs.totalAssets - bs.liabilitiesSideTotal) * 100) / 100 : 0;
  const plLine = bs ? { label: bs.netProfit >= 0 ? 'Profit & Loss A/c (Net Profit)' : 'Profit & Loss A/c (Net Loss)', amount: bs.netProfit } : null;
  return (
    <>
      <PageHeader
        eyebrow="Accounting · Accounting Report"
        title="Balance Sheet"
        subtitle={`${fyText(fy)} — Assets vs. Liabilities & Capital, from every account's closing balance.`}
        actions={
          <>
            <FySelector earliest={books ? earliestDate(books) : null} />
            {backToReports}
            {bs && plLine && (
              <DocButtons
                build={(u) =>
                  tSpec(
                    'Balance Sheet',
                    fy.label,
                    { title: 'Liabilities & Capital', rows: [...groupRows(bs.capitalGroups), ...(bs.openingProfit ? [{ cells: ['', 'Opening Profit (prior years)', bs.openingProfit], bold: true }] : []), { cells: ['', plLine.label, plLine.amount], bold: true }, ...groupRows(bs.liabilityGroups)], total: bs.liabilitiesSideTotal },
                    { title: 'Assets', rows: groupRows(bs.assetGroups), total: bs.totalAssets },
                    u,
                  )
                }
              />
            )}
          </>
        }
      />
      <BooksGate loading={loading && !books} error={error} reload={reload}>
        {bs && plLine && (
          <>
            <div className={`callout ${Math.abs(diff) < 0.01 ? 'ok' : 'warn'}`} style={{ marginTop: 0, marginBottom: 16 }}>
              <Scale size={14} />
              <span>
                Assets: <b>{inr(bs.totalAssets)}</b> &nbsp;|&nbsp; Liabilities + Capital + Profit: <b>{inr(bs.liabilitiesSideTotal)}</b> &nbsp;—&nbsp;
                {Math.abs(diff) < 0.01 ? <b>Balanced ✓</b> : <b>Difference {inr(Math.abs(diff))}</b>}
              </span>
            </div>
            <div className="acct-t">
              <Side
                title="Liabilities & Capital"
                tone="blue"
                groups={[...bs.capitalGroups, ...bs.liabilityGroups]}
                lead={[...(bs.openingProfit ? [{ label: 'Opening Profit (prior years)', amount: bs.openingProfit }] : []), plLine]}
                total={bs.liabilitiesSideTotal}
              />
              <Side title="Assets" tone="green" groups={bs.assetGroups} total={bs.totalAssets} />
            </div>
            <div className="kpis compact" style={{ marginTop: 18 }}>
              <Kpi label="Total Income" value={inr(bs.totalIncome, 0)} icon={TrendingUp} tone="green" />
              <Kpi label="Total Expense" value={inr(bs.totalExpense, 0)} icon={TrendingDown} tone="red" />
              <Kpi label={bs.netProfit >= 0 ? 'Net Profit' : 'Net Loss'} value={inr(Math.abs(bs.netProfit), 0)} icon={IndianRupee} tone={bs.netProfit >= 0 ? 'green' : 'red'} />
            </div>
          </>
        )}
      </BooksGate>
    </>
  );
}

// ------------------------------------------------------- credit / debit notes ---
type NoteTab = 'With Stock' | 'Without Stock';
export function NotesReport({ kind }: { kind: 'credit_note' | 'debit_note' }) {
  const label = kind === 'credit_note' ? 'Credit Note' : 'Debit Note';
  const { books, loading, error, reload } = useAccBooks();
  const [fy] = useFy();
  const [tab, setTab] = useState<NoteTab>('With Stock');
  const [q, setQ] = useState('');
  const names = useMemo(() => Object.fromEntries((books?.accounts ?? []).map((a) => [a.id, a.name])) as Record<number, string>, [books]);
  const all = useMemo(
    () =>
      (books?.vouchers ?? [])
        .filter((v) => v.kind === kind && inFy(dateOf(v.date, v.createdAt), fy))
        .map((v) => {
          const partyId = v.kind === 'credit_note' ? v.from : v.to;
          const place = books ? placeOf(books, partyId) : { city: '', state: '' };
          return { id: v.id, no: v.no, date: v.date, type: v.kind === 'credit_note' ? 'Credit Note' : 'Debit Note', kind: v.kind, stock: v.noteEffect, party: names[partyId] ?? '', city: place.city, state: place.state, reason: v.reason, effect: v.noteImpact, invoice: v.origInvoiceNo || v.billNo, taxable: v.taxable || v.amount - v.tax, tax: v.tax, total: v.amount };
        })
        .sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no)),
    [books, fy, names, kind],
  );
  const rows = all.filter((r) => (r.stock || 'Without Stock') === tab && matches(q, r.no, r.party, r.reason, r.invoice, r.city, r.state));
  const sum = (k: 'taxable' | 'tax' | 'total', list = rows) => list.reduce((t, r) => t + r[k], 0);
  const pg = usePaged(rows, `${tab}${q}${fy.startYear}`);
  const count = (k: NoteTab) => all.filter((r) => (r.stock || 'Without Stock') === k).length;
  return (
    <>
      <PageHeader
        eyebrow="Accounting · Accounting Report"
        title={`${label} Report`}
        subtitle={`Every ${label.toLowerCase()} of ${fyText(fy)}, ${tab}.`}
        actions={
          <>
            <FySelector earliest={books ? earliestDate(books) : null} />
            {backToReports}
            <NoteListButtons kind={kind} vouchers={all.filter((r) => matches(q, r.no, r.party, r.reason, r.invoice, r.city, r.state)).flatMap((r) => books?.vouchers.find((v) => v.id === r.id) ?? [])} accounts={books?.accounts ?? []} fyLabel={fy.label} />
          </>
        }
      />
      <BooksGate loading={loading && !books} error={error} reload={reload}>
        <div className="kpis compact" style={{ marginBottom: 14 }}>
          <Kpi label={`${label}s — With Stock`} value={inr(sum('total', all.filter((r) => r.stock === 'With Stock')), 0)} icon={FileMinus} tone={kind === 'credit_note' ? 'green' : 'red'} hint={`${count('With Stock')} notes`} />
          <Kpi label={`${label}s — Without Stock`} value={inr(sum('total', all.filter((r) => r.stock !== 'With Stock')), 0)} icon={FileMinus} tone="violet" hint={`${count('Without Stock')} notes`} />
          <Kpi label="GST on shown notes" value={inr(sum('tax'), 0)} icon={IndianRupee} tone="blue" hint={`${rows.length} notes shown`} />
        </div>
        <div className="card">
          <div className="card-head">
            <Tabs value={tab} onChange={setTab} items={[{ value: 'With Stock', label: 'With Stock', count: count('With Stock') }, { value: 'Without Stock', label: 'Without Stock', count: count('Without Stock') }]} />
            <div className="table-search-row">
              <Search value={q} onChange={setQ} placeholder="Search by number, party, reason, city…" />
            </div>
          </div>
          {rows.length === 0 ? (
            <Empty icon={FileMinus} title="No notes" text={`No ${label.toLowerCase()}s ${tab.toLowerCase()} in ${fyText(fy)}.`} />
          ) : (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Voucher No.</th>
                    <th>Date</th>
                    <th>Party</th>
                    <th>City / State</th>
                    <th>Reason</th>
                    <th>Effect</th>
                    <th className="r">Taxable</th>
                    <th className="r">GST</th>
                    <th className="r">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((r) => (
                    <tr key={r.id} className="row-click" onClick={() => go(av(r.kind === 'credit_note' ? 'credit-note' : 'debit-note', { id: r.id }))}>
                      <td className="strong nowrap">{r.no}<div className="sub">{r.stock}</div></td>
                      <td className="nowrap">{fmtDate(r.date)}</td>
                      <td>{r.party}</td>
                      <td>{[r.city, r.state].filter(Boolean).join(', ') || '—'}</td>
                      <td>{r.reason || '—'}</td>
                      <td>{r.effect || '—'}</td>
                      <td className="r num nowrap">{inr(r.taxable)}</td>
                      <td className="r num nowrap">{inr(r.tax)}</td>
                      <td className="r num strong nowrap">{inr(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={6} className="strong">Total</td>
                    <td className="r num strong nowrap">{inr(sum('taxable'))}</td>
                    <td className="r num strong nowrap">{inr(sum('tax'))}</td>
                    <td className="r num strong nowrap">{inr(sum('total'))}</td>
                  </tr>
                </tfoot>
              </table>
              {pg.pager}
            </div>
          )}
        </div>
      </BooksGate>
    </>
  );
}
