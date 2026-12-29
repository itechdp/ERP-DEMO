// The two accounting addresses with sub-pages: #/account-vouchers?view=… and #/accounting-report?view=…
// (one sidebar entry each, like the reference; every sub-page follows its page's access level).
import { ArrowLeft, ArrowLeftRight, FileMinus, FilePlus, ArrowRight, ArrowUpFromLine, Banknote, BookOpen, Landmark, ScrollText, ShoppingBag, ShoppingCart, UserPlus, Wallet } from 'lucide-react';
import { PageHeader, go } from '../../components/ui';
import { NoAccess } from '../../pages/NoAccess';
import { useAccess } from '../../auth/access';
import { earliestDate } from '../engine';
import { FySelector, HubCard, av, useAccBooks, type HubCardDef } from '../components';
import { VIEW_KIND, VoucherForm, VoucherList } from './VoucherPages';
import { JournalForm, JournalList } from './JournalPages';
import { NoteForm, NoteReasonsPage } from './NotePages';
import { ChargeTypesPage } from './ChargeTypesPage';
import { BillForm, BillList, ItemsPage } from './BillPages';
import { AccountForm, AccountsList } from './AccountPages';
import { LedgerList, LedgerView } from './LedgerPages';
import { BalanceSheet, BankBook, DayBookList, DayBookView, NotesReport, ProfitLoss, ReceivablePayable, ReportHub } from './ReportPages';

const SECTIONS: { label: string; cards: HubCardDef[] }[] = [
  {
    label: 'Accounts & Billing',
    cards: [
      { title: 'Account', description: 'View all ledger accounts and add a new account — linked to a customer or supplier, or any other head.', icon: UserPlus, tone: 'violet', to: av('accounts'), linkText: 'View Accounts' },
      { title: 'Ledger', description: 'Pick an account and see its full statement — opening balance, every entry in order, and the running closing balance.', icon: ScrollText, tone: 'teal', to: av('ledger'), linkText: 'View Ledger' },
      { title: 'Sales Bill', description: 'Quickly record bills for customers with GST lines and record sales transactions.', icon: ShoppingCart, tone: 'blue', to: av('sales-bill') },
      { title: 'Purchase Bill', description: 'Record purchase bills from vendors and the purchase transactions.', icon: ShoppingBag, tone: 'green', to: av('purchase-bill') },
    ],
  },
  {
    label: 'Payments & Receipts',
    cards: [
      { title: 'Bank Receipt', description: 'Record money received into the bank.', icon: Landmark, tone: 'amber', to: av('bank-receipt') },
      { title: 'Bank Payment', description: 'Make payments from the bank for expenses and other payments.', icon: ArrowUpFromLine, tone: 'red', to: av('bank-payment') },
      { title: 'Cash Receipt', description: 'Record cash received from customers or other sources, with the notes received.', icon: Wallet, tone: 'amber', to: av('cash-receipt') },
      { title: 'Cash Payment', description: 'Handle cash payments for expenses and other payments, with the notes paid out.', icon: Banknote, tone: 'violet', to: av('cash-payment') },
      { title: 'Credit Note', description: 'Credit a customer for returned goods or a discount — lowers what they owe, optionally against a sales bill.', icon: FileMinus, tone: 'green', to: av('credit-note') },
      { title: 'Debit Note', description: 'Debit a supplier for goods sent back — lowers what you owe, optionally against a purchase bill.', icon: FilePlus, tone: 'red', to: av('debit-note') },
    ],
  },
  {
    label: 'Cash & Journal Vouchers',
    cards: [
      { title: 'Journal Voucher', description: 'The most general voucher, used to record adjustments as journal entries.', icon: BookOpen, tone: 'blue', to: av('journal-voucher') },
      { title: 'Contra Entry', description: 'Transfer funds between cash and bank accounts.', icon: ArrowLeftRight, tone: 'teal', to: av('contra-entry') },
    ],
  },
];

/** the cards in the order of the hub: Account → Ledger → Sales Bill → Purchase Bill → Bank Receipt … */
const ORDER = SECTIONS.flatMap((s) => s.cards.map((c) => ({ view: new URLSearchParams(c.to.split('?')[1] ?? '').get('view') ?? '', card: c })));

/** "Next: Ledger →" above a list page — moves on to the next card of the hub */
function NextBar({ view, children }: { view: string; children: React.ReactNode }) {
  const i = ORDER.findIndex((x) => x.view === view);
  const next = i >= 0 ? ORDER[i + 1] : undefined;
  const prev = i > 0 ? ORDER[i - 1] : undefined;
  if (i < 0) return <>{children}</>;
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
        {prev ? (
          <button type="button" className="btn btn-sm" onClick={() => go(prev.card.to)} title={`Go to ${prev.card.title}`}>
            <ArrowLeft size={14} /> Back: {prev.card.title}
          </button>
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => go(av())} title="Back to Account Vouchers">
            <ArrowLeft size={14} /> Back: Account Vouchers
          </button>
        )}
        {next ? (
          <button type="button" className="btn btn-sm btn-primary" onClick={() => go(next.card.to)} title={`Go to ${next.card.title}`}>
            Next: {next.card.title} <ArrowRight size={14} />
          </button>
        ) : <span />}
      </div>
      {children}
    </>
  );
}

function VouchersHub() {
  const { books } = useAccBooks();
  return (
    <>
      <PageHeader eyebrow="Accounting" title="Account Vouchers" actions={<FySelector earliest={books ? earliestDate(books) : null} />} />
      {SECTIONS.map((s) => (
        <section key={s.label} className="acct-sec">
          <h2 className="acct-sec-title">{s.label}</h2>
          <div className="acct-cards">
            {s.cards.map((c) => (
              <HubCard key={c.title} c={c} />
            ))}
          </div>
        </section>
      ))}
      <div className="acct-note-bar">
        <b>Note:</b> every voucher is saved in the books straight away, and can be viewed, printed, edited or deleted from its list or from the Ledger.
      </div>
    </>
  );
}

/** #/account-vouchers?view=… — a form opens with &new=1, &id=…(&mode=edit) or &draft=… */
export function AccountVouchersRouter({ query }: { query: URLSearchParams }) {
  const { canWrite } = useAccess();
  const view = query.get('view') ?? '';
  const isForm = query.has('new') || query.has('id') || query.has('draft');
  // a new / edited entry needs Write (a draft is approved with Write on Voucher Approvals) — even when typed into the address bar
  const needsWrite = query.has('new') || query.get('mode') === 'edit';
  if (needsWrite && !canWrite(query.has('draft') ? 'voucher_approvals' : 'account_vouchers')) return <NoAccess />;
  if (query.has('draft') && !canWrite('voucher_approvals')) return <NoAccess />;

  const kind = VIEW_KIND[view];
  if (kind === 'credit_note' || kind === 'debit_note') return isForm ? <NoteForm kind={kind} query={query} /> : <NextBar view={view}><VoucherList kind={kind} /></NextBar>;
  if (kind) return isForm ? <VoucherForm kind={kind} query={query} /> : <NextBar view={view}><VoucherList kind={kind} /></NextBar>;
  switch (view) {
    case 'journal-voucher':
      return isForm ? <JournalForm query={query} /> : <NextBar view={view}><JournalList /></NextBar>;
    case 'sales-bill':
      return isForm ? <BillForm kind="sales" query={query} /> : <NextBar view={view}><BillList kind="sales" /></NextBar>;
    case 'purchase-bill':
      return isForm ? <BillForm kind="purchase" query={query} /> : <NextBar view={view}><BillList kind="purchase" /></NextBar>;
    case 'accounts':
      return <NextBar view={view}><AccountsList /></NextBar>;
    case 'account':
      return <AccountForm query={query} />;
    case 'items':
      return <ItemsPage />;
    case 'charge-types':
      return <ChargeTypesPage />;
    case 'note-reasons':
      return <NoteReasonsPage />;
    case 'ledger':
      return <NextBar view={view}><LedgerList /></NextBar>;
    case 'ledger-view':
      return <LedgerView query={query} />;
    default:
      return <VouchersHub />;
  }
}

/** #/accounting-report?view=… */
export function AccountingReportRouter({ query }: { query: URLSearchParams }) {
  switch (query.get('view')) {
    case 'day-book':
      return query.get('date') ? <DayBookView date={query.get('date')!} /> : <DayBookList />;
    case 'bank-book':
      return <BankBook />;
    case 'receivable':
      return <ReceivablePayable which="receivable" />;
    case 'payable':
      return <ReceivablePayable which="payable" />;
    case 'credit-notes':
      return <NotesReport kind="credit_note" />;
    case 'debit-notes':
      return <NotesReport kind="debit_note" />;
    case 'notes':
      return <NotesReport kind="credit_note" />;
    case 'balance-sheet':
      return <BalanceSheet />;
    case 'profit-loss':
      return <ProfitLoss />;
    default:
      return <ReportHub />;
  }
}
