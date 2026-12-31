// ---------------------------------------------------------------------------
// Printouts of the accounting vouchers, in the company's document layout (src/export: one SheetSpec → Excel sheet and PDF).
// ---------------------------------------------------------------------------
import { dmy } from '../sales/print';
import type { ListDoc } from '../export/docOutput';
import type { FormFormat, SheetBlock, SheetSpec, SheetValue } from '../export/xlsxSheet';
import { getBillIds, getTerms } from '../export/company';
import { amountInWords, describeBalance, NOTES, round2, summarizeDenomination, type LedgerStatement } from './engine';
import type { FyRange } from './fy';
import { KIND_SOURCE, SOURCE_LABEL, TXN_TYPES, type Account, type Bill, type BillItem, type CashExchange, type Denomination, type Journal, type Voucher } from './types';

/** form numbers of the accounting documents (working numbers, like the other F AC forms) */
const ACC_FORMS_RAW: Record<string, FormFormat> = {
  voucher: { formNo: 'F AC 04', revision: '00 / 01.10.25' },
  journal: { formNo: 'F AC 05', revision: '00 / 01.10.25' },
  salesBill: { formNo: 'F AC 06', revision: '00 / 01.10.25' },
  purchaseBill: { formNo: 'F AC 07', revision: '00 / 01.10.25' },
  ledger: { formNo: 'F AC 08', revision: '00 / 01.10.25' },
  report: { formNo: 'F AC 09', revision: '00 / 01.10.25' },
  exchange: { formNo: 'F AC 10', revision: '00 / 01.10.25' },
};

export const ACC_FORMS: Record<string, FormFormat> = Object.fromEntries(Object.entries(ACC_FORMS_RAW).map(([k, f]) => [k, { ...f, company: true }]));

const d = (iso?: string | null) => (iso ? dmy(iso) : '');
/** "… Only" without the word Rupees, as the invoice and note forms write it */
const plainWords = (n: number) => amountInWords(n).replace(/ Rupees Only$/, ' Only');
const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-');

function denomRows(p: Denomination | null): { cells: SheetValue[] }[] {
  if (!p) return [];
  return NOTES.filter((n) => (p[String(n)] ?? 0) > 0).map((n, i) => ({ cells: [i + 1, `₹${n}`, p[String(n)], n * (p[String(n)] ?? 0)] }));
}

/** Cash / Bank Receipt, Cash / Bank Payment and Contra Entry */
export function voucherSpec(v: Voucher, names: Record<number, string>, user: string, settled: { no: string; amount: number }[] = []): SheetSpec {
  const label = SOURCE_LABEL[KIND_SOURCE[v.kind]];
  const receipt = v.kind === 'cash_receipt' || v.kind === 'bank_receipt';
  const bank = v.kind === 'bank_receipt' || v.kind === 'bank_payment';
  const party = receipt || v.kind === 'credit_note' ? names[v.from] : names[v.to];
  const info: string[][] = [
    [`Voucher No :- ${v.no}`, `Date :- ${d(v.date)}`, `Ref / Reg. No :- ${v.refNo}`],
    v.kind === 'credit_note'
      ? [`Credit Note To :- ${names[v.from] ?? ''}`, `Against Account :- ${names[v.to] ?? ''}`]
      : v.kind === 'debit_note'
        ? [`Debit Note To :- ${names[v.to] ?? ''}`, `Against Account :- ${names[v.from] ?? ''}`]
        : [`${receipt ? 'Received From' : v.kind === 'contra' ? 'Transfer From' : 'Paid From'} :- ${names[v.from] ?? ''}`, `${receipt ? 'Received Into' : v.kind === 'contra' ? 'Transfer To' : 'Paid To'} :- ${names[v.to] ?? ''}`],
  ];
  if (bank) info.push([`Transaction Type :- ${v.txnType}`, `${TXN_TYPES.find((t) => t.value === v.txnType)?.numberLabel.replace(/\.$/, '') ?? 'Reference No'} :- ${v.chequeNo}`]);
  if ((receipt || v.kind === 'credit_note' || v.kind === 'debit_note') && v.billNo) info.push([`Bill No :- ${v.billNo}`]);
  if (settled.length) info.push([`Against Bills :- ${settled.map((x) => `${x.no} (₹${x.amount.toLocaleString('en-IN')})`).join(', ')}`]);
  const given = denomRows(v.denomination);
  const back = denomRows(v.returnDenomination);
  const noteBlock = (heading: string, rows: { cells: SheetValue[] }[]): SheetBlock => ({ heading, headers: ['Sr. No.', 'Note', 'Count', 'Value (₹)'], align: ['center', 'left', 'right', 'right'], rows });
  return {
    filename: safe(v.no),
    sheet: v.no,
    form: ACC_FORMS.voucher,
    title: label,
    info,
    widths: [7, 46, 14, 20],
    blocks: [
      {
        headers: ['Sr. No.', 'Particulars', 'Amount (₹)'],
        spans: [1, 2, 1],
        align: ['center', 'left', 'right'],
        rows: [
          { cells: [1, `${label} ${receipt ? 'from' : 'to'} ${party ?? ''}${v.narration ? `\n${v.narration}` : ''}`, round2(v.amount)] },
          { cells: ['', `Amount in words: ${amountInWords(v.amount)}`, round2(v.amount)], bold: true },
        ],
      },
      ...(given.length ? [noteBlock(receipt ? 'Cash Tendered' : 'Cash Paid', given)] : []),
      ...(back.length ? [noteBlock(receipt ? 'Change Given Back' : 'Change Received Back', back)] : []),
    ],
    notes: [],
    ...(v.kind === 'bank_receipt' || v.kind === 'bank_payment' || v.kind === 'cash_receipt' || v.kind === 'cash_payment' || v.kind === 'contra'
      ? (() => {
          if (v.kind === 'contra') {
            const money = `₹ ${round2(v.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            return {
              slip: {
                title: 'CONTRA VOUCHER',
                no: v.no,
                ref: v.refNo,
                date: d(v.date),
                party: `${names[v.from] ?? ''} → ${names[v.to] ?? ''}`,
                details: [`Transfer From: ${names[v.from] ?? ''}`, `Transfer To: ${names[v.to] ?? ''}`, v.txnType && v.chequeNo ? `${v.txnType} No.: ${v.chequeNo}` : ''],
                amount: money,
                words: `INR ${amountInWords(v.amount).replace(/\s*Rupees\s+Only$/i, '').toUpperCase()} ONLY`,
                narration: v.narration,
                footer: 'Computer Generated Voucher',
              },
            };
          }
          const inM = receipt;
          const cashV = !bank;
          const bankName = names[inM ? v.to : v.from] ?? '';
          const partyName = party ?? '';
          const cheque = v.txnType === 'Cheque';
          const ref = settled.length ? settled.map((x) => x.no).join(', ') : v.billNo;
          const money = `₹ ${round2(v.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          return {
            slip: {
              title: `${cashV ? 'CASH' : 'BANK'} ${inM ? 'RECEIPT' : 'PAYMENT'} VOUCHER`,
              no: v.no,
              ref: cashV ? v.refNo : v.chequeNo,
              date: d(v.date),
              party: partyName,
              details: cashV
                ? [`${inM ? 'To' : 'By'}: ${bankName} (Cash)`, ref ? `Against Bill: ${ref}` : '']
                : [
                    `${inM ? 'To' : 'By'}: ${bankName}${v.txnType ? ` (${v.txnType})` : ''}`,
                    v.chequeDate ? `${cheque ? 'Cheque' : 'Ref'} Date: ${d(v.chequeDate)}` : '',
                    bankName ? `Bank Name: ${bankName}` : '',
                    ref ? `Against Bill: ${ref}` : '',
                  ],
              amount: money,
              words: `INR ${amountInWords(v.amount).replace(/\s*Rupees\s+Only$/i, '').toUpperCase()} ONLY`,
              narration: v.narration,
              footer: 'Computer Generated Voucher',
            },
          };
        })()
      : {}),
    checkedBy: user,
    reviewedBy: v.createdBy,
  };
}

export function journalSpec(j: Journal, names: Record<number, string>, user: string): SheetSpec {
  const credit = j.side === 'credit';
  const primaryRow: SheetValue[] = [1, names[j.primary] ?? '', credit ? '' : round2(j.amount), credit ? round2(j.amount) : ''];
  const lineRows = j.lines.map((l, i) => ({ cells: [i + 2, names[l.account] ?? '', credit ? round2(l.amount) : '', credit ? '' : round2(l.amount)] as SheetValue[] }));
  return {
    filename: safe(j.no),
    sheet: j.no,
    form: ACC_FORMS.journal,
    title: 'Journal Voucher',
    info: [[`Voucher No :- ${j.no}`, `Date :- ${d(j.date)}`, `Ref / Reg. No :- ${j.refNo}`]],
    widths: [7, 46, 17, 17],
    blocks: [
      {
        headers: ['Sr. No.', 'Account', 'Debit (₹)', 'Credit (₹)'],
        align: ['center', 'left', 'right', 'right'],
        rows: [{ cells: primaryRow }, ...lineRows, { cells: ['', 'Total', round2(j.amount), round2(j.amount)], bold: true }],
      },
    ],
    notes: [...(j.narration ? [`Narration : ${j.narration}`] : []), `Amount in words : ${amountInWords(j.amount)}`],
    checkedBy: user,
    reviewedBy: j.createdBy,
  };
}

export function billSpec(b: Bill, items: BillItem[], account: Account | undefined, user: string, shipAccount?: Account): SheetSpec {
  const sales = b.kind === 'sales';
  const igst = items.some((i) => i.gstType === 'IGST');
  const party = b.mode === 'Cash' ? (sales ? 'Cash Customer' : 'Cash Purchase') : account?.name || b.partyName;
  const addrOf = (a: Account) => (sales ? [a.area, a.pincode] : [a.area, a.city, a.state, a.pincode]).filter(Boolean).join(', ');
  const addr = account ? addrOf(account) : '';
  return {
    filename: safe(b.no),
    sheet: b.no,
    form: sales ? ACC_FORMS.salesBill : ACC_FORMS.purchaseBill,
    title: sales ? (b.billType === 'Job Work' ? 'Job Work' : 'Sales') : 'Purchase',
    info: [
      [`Bill No :- ${b.no}`, `Date :- ${d(b.date)}`],
      [`${sales ? 'Bill To' : 'Supplier'} :- ${party}`, `GSTIN :- ${account?.gstinNo ?? ''}`, `Ref / Reg. No :- ${b.refNo}`],
      ...(addr || b.dueDate ? [[addr ? `Address :- ${addr}` : '', b.dueDate ? `Due Date :- ${d(b.dueDate)} (${b.creditDays ?? 0} days)` : '']] : []),
      ...(sales ? [[`E-Way Bill No :- ${b.ewayBillNo}`, `Vehicle No :- ${b.vehicleNo}`]] : []),
    ],
    widths: [6, 28, 10, 9, 12, 14, 13, 8, 12, 14],
    blocks: [
      {
        headers: ['Sr. No.', 'Item', 'HSN', 'Qty', 'Rate (₹)', 'Taxable (₹)', 'GST Type', 'GST %', 'Tax (₹)', 'Amount (₹)'],
        align: ['center', 'left', 'center', 'right', 'right', 'right', 'center', 'center', 'right', 'right'],
        rows: [
          ...items.map((it, i) => ({ cells: [i + 1, it.itemName, it.hsnCode, it.qty, it.rate, it.taxable, it.gstType, `${it.taxRate}%`, it.tax, it.total] as SheetValue[] })),
          { cells: ['', '', '', '', '', '', '', '', 'Taxable', round2(b.taxable)] },
          ...(igst ? [{ cells: ['', '', '', '', '', '', '', '', 'IGST', round2(b.tax)] as SheetValue[] }] : [{ cells: ['', '', '', '', '', '', '', '', 'CGST', round2(b.tax / 2)] as SheetValue[] }, { cells: ['', '', '', '', '', '', '', '', 'SGST', round2(b.tax - round2(b.tax / 2))] as SheetValue[] }]),
          ...(b.discount > 0 ? [{ cells: ['', '', '', '', '', '', '', '', 'Discount', -round2(b.discount)] as SheetValue[] }] : []),
          ...b.otherCharges.map((c) => ({ cells: ['', '', '', '', '', '', '', '', c.name, round2(c.amount)] as SheetValue[] })),
          { cells: ['', '', '', '', '', '', '', '', 'Total', round2(b.total)], bold: true },
        ],
      },
    ],
    notes: [`Amount in words : ${amountInWords(b.total)}`, ...(!sales && b.remarks ? [`Remarks : ${b.remarks}`] : [])],
    invoice: {
      title: sales ? (b.billType === 'Job Work' ? 'Job Work Invoice' : 'Tax Invoice') : 'Purchase',
      noLabel: 'Invoice No.',
      no: b.no,
      dateLabel: 'Invoice Date',
      date: d(b.date),
      placeOfSupply: account?.state || '',
      extra: b.dueDate ? ['Due Date', `${d(b.dueDate)}${b.creditDays != null ? ` (${b.creditDays} days)` : ''}`] : undefined,
      billTo: { label: sales ? 'BILL TO' : 'BILL FROM', lines: [`${sales ? 'Customer' : 'Supplier'} Name: ${party}`, addr && `Address: ${addr}`, account?.gstinNo && `GSTIN: ${account.gstinNo}`].filter(Boolean) as string[] },
      shipTo: sales && b.shipTo.trim() ? (() => { const sa = shipAccount ?? account; const sAddr = sa ? addrOf(sa) : addr; return { label: 'SHIP TO', lines: [`Customer Name: ${shipAccount ? shipAccount.name : party}`, sAddr && `Address: ${sAddr}`].filter(Boolean) as string[] }; })() : undefined,
      items: items.map((it) => ({ name: it.itemName, hsn: it.hsnCode, unit: it.unit, qty: it.qty, rate: it.rate, amount: it.taxable, taxRate: it.taxRate, tax: it.tax, net: it.total, central: igst ? it.tax : round2(it.tax / 2), state: igst ? 0 : round2(it.tax - round2(it.tax / 2)) })),
      totals: [
        { label: 'Subtotal', value: round2(b.taxable) },
        ...(() => {
          const rates = [...new Set(items.map((i) => i.taxRate))];
          const pct = (div: number) => (rates.length === 1 ? ` (${rates[0] / div}%)` : '');
          return igst ? [{ label: `IGST${pct(1)}`, value: round2(b.tax) }] : [{ label: `CGST${pct(2)}`, value: round2(b.tax / 2) }, { label: `SGST${pct(2)}`, value: round2(b.tax - round2(b.tax / 2)) }];
        })(),
        ...(b.discount > 0 ? [{ label: 'Discount', value: -round2(b.discount) }] : []),
        ...b.otherCharges.map((c) => ({ label: c.name, value: round2(c.amount) })),
      ],
      grandTotal: round2(b.total),
      words: sales ? plainWords(b.total) : amountInWords(b.total),
      ...(sales ? { gstWords: plainWords(b.tax), boxedWords: true, termStyle: 'large' as const } : {}),
      leftSign: sales ? 'Customer Signature' : 'Supplier Signature',
      preparedBy: sales ? b.createdBy || user : undefined,
      eway: sales ? b.ewayBillNo : undefined,
      vehicle: sales ? b.vehicleNo : undefined,
      remarks: sales ? undefined : b.remarks,
      leftLines: sales ? getBillIds() : undefined,
      terms: getTerms(sales ? 'sales_bill' : 'purchase_bill'),
    },
    checkedBy: user,
    reviewedBy: b.createdBy,
  };
}

export function exchangeSpec(e: CashExchange, names: Record<number, string>, user: string): SheetSpec {
  return {
    filename: safe(e.no),
    sheet: e.no,
    form: ACC_FORMS.exchange,
    title: 'Cash Exchange',
    info: [[`Voucher No :- ${e.no}`, `Date :- ${d(e.date)}`, `Cash Account :- ${names[e.cashAccount] ?? ''}`]],
    widths: [7, 54, 20],
    blocks: [
      {
        headers: ['Sr. No.', 'Notes', 'Value (₹)'],
        align: ['center', 'left', 'right'],
        rows: [
          { cells: [1, `Given: ${summarizeDenomination(e.given)}`, e.amount] },
          { cells: [2, `Received: ${summarizeDenomination(e.received)}`, e.amount] },
        ],
      },
    ],
    notes: e.narration ? [`Narration : ${e.narration}`] : [],
    checkedBy: user,
    reviewedBy: e.createdBy,
  };
}

/** the Credit Note / Debit Note list as a sheet (the register and the report share it): GST split into SGST / CGST / IGST, party GSTIN and place */
export function noteListDoc(kind: 'credit_note' | 'debit_note', vouchers: Voucher[], accounts: Account[], title: string, fyLabel: string): ListDoc {
  const label = kind === 'credit_note' ? 'Credit Note' : 'Debit Note';
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const rows = vouchers.map((v) => {
    const party = byId.get(kind === 'credit_note' ? v.from : v.to);
    const tax = round2(v.tax);
    // IGST by the item lines; a note saved without lines goes by the party's state (the company is in Gujarat)
    const igst = v.noteItems.length
      ? round2(v.noteItems.filter((i) => i.gstType === 'IGST').reduce((t, i) => t + i.tax, 0))
      : party?.state.trim() && !/^gujarat$/i.test(party.state.trim()) ? tax : 0;
    const sgst = round2((tax - igst) / 2);
    return {
      date: v.date, no: v.no, type: `${label} ${v.noteEffect || 'Without Stock'}`, party: party?.name ?? '', city: party?.city ?? '', state: party?.state ?? '', gstin: party?.gstinNo ?? '',
      taxable: v.taxable || v.amount - v.tax, sgst, cgst: round2(tax - igst - sgst), igst, gross: v.amount, noteNo: v.docNo,
    };
  });
  return {
    filename: title, title, form: ACC_FORMS.report, info: [[`FY :- ${fyLabel}`]], rows,
    cols: [{ label: 'Voucher Date', key: 'date', kind: 'date' }, { label: 'Voucher No.', key: 'no', width: 18 }, { label: 'Voucher Type', key: 'type', width: 26 }, { label: 'Party Name', key: 'party', width: 28 }, { label: 'City Name', key: 'city', width: 16 }, { label: 'State', key: 'state', width: 16 }, { label: 'Party GSTIN', key: 'gstin', width: 19 }, { label: 'Taxable Value', key: 'taxable', kind: 'money', width: 15 }, { label: 'SGST Amount', key: 'sgst', kind: 'money' }, { label: 'CGST Amount', key: 'cgst', kind: 'money' }, { label: 'IGST Amount', key: 'igst', kind: 'money' }, { label: 'Gross Value', key: 'gross', kind: 'money' }, { label: `${label} No.`, key: 'noteNo', width: 18 }],
    totals: ['taxable', 'sgst', 'cgst', 'igst', 'gross'],
  };
}

/** an account's ledger statement for a range */
export function ledgerSpec(a: Account, st: LedgerStatement, range: FyRange, user: string): SheetSpec {
  const addr = [a.area, a.city, a.state, a.pincode].filter(Boolean).join(', ');
  const bal = (n: number) => {
    const { abs, type } = describeBalance(n);
    return `${abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${type}`;
  };
  // both sides including the opening balance; the closing balance goes on the smaller side so the two sides tally (Grand Total)
  const sideDr = round2(st.totalDebit + Math.max(st.opening, 0));
  const sideCr = round2(st.totalCredit + Math.max(-st.opening, 0));
  const closeDr = round2(Math.max(sideCr - sideDr, 0));
  const closeCr = round2(Math.max(sideDr - sideCr, 0));
  const grand = round2(Math.max(sideDr, sideCr));
  return {
    filename: safe(`Ledger-${a.name}`),
    sheet: 'Ledger',
    form: ACC_FORMS.ledger,
    title: 'Ledger Account',
    info: [
      [`Party Name :- ${a.name}`, `GST No. :- ${a.gstinNo ?? ''}`, `Group :- ${a.group}`],
      [`Address :- ${addr}`, `Ledger Period :- ${d(range.start)} to ${d(range.end)}`],
    ],
    widths: [7, 12, 16, 36, 16, 18, 14, 14, 18],
    blocks: [
      {
        headers: ['Sr. No.', 'Date', 'Voucher No.', 'Particulars', 'Bill No.', 'Bank / Txn Ref', 'Debit (₹)', 'Credit (₹)', 'Balance (₹)'],
        align: ['center', 'center', 'left', 'left', 'left', 'left', 'right', 'right', 'right'],
        rows: [
          { cells: ['', d(range.start), 'OB', 'Opening Balance', '', '', st.opening > 0 ? st.opening : '', st.opening < 0 ? -st.opening : '', bal(st.opening)], bold: true },
          ...st.rows.map((r, i) => ({ cells: [i + 1, d(r.date), r.voucherNo, `${r.particulars}${r.narration ? `\n${r.narration}` : ''}`, r.billNo ?? '', r.bankRef ?? '', r.debit || '', r.credit || '', bal(r.balance)] as SheetValue[] })),
          { cells: ['', '', '', '', '', '', '', '', ''] },
          { cells: ['', '', '', '', '', 'Total', sideDr, sideCr, ''], bold: true },
          { cells: ['', '', '', '', '', 'Closing Balance', closeDr || '', closeCr || '', ''], bold: true, colors: { 6: '#dc2626', 7: '#1e6b3a' } },
          { cells: ['', '', '', '', '', 'Grand Total', grand, grand, ''], bold: true },
        ],
      },
    ],
    ledger: {
      title: ['Sundry Debtors', 'Sundry Creditors'].includes(a.group) ? 'Party Ledger' : 'Ledger Account',
      details: [['Party Name', a.name], ...(addr ? [['Address', addr] as [string, string]] : []), ...(a.gstinNo ? [['GST No.', a.gstinNo] as [string, string]] : []), ['Ledger Period', `${d(range.start)} to ${d(range.end)}`]],
      rows: [
        { date: d(range.start), vch: 'OB', particulars: 'Opening Balance', bill: '', bank: '', debit: Math.max(st.opening, 0), credit: Math.max(-st.opening, 0), balance: bal(st.opening), bold: true },
        ...st.rows.map((r) => ({ date: d(r.date), vch: r.voucherNo, particulars: `${r.particulars}${r.narration ? `\n${r.narration}` : ''}`, bill: r.billNo ?? '', bank: r.bankRef ?? '', debit: r.debit, credit: r.credit, balance: bal(r.balance) })),
      ],
      totalDebit: sideDr,
      totalCredit: sideCr,
      closing: bal(st.closing),
      closingDebit: closeDr,
      closingCredit: closeCr,
      grandTotal: grand,
      closingDate: d(range.end),
    },
    checkedBy: user,
  };
}

/** a Credit Note / Debit Note: header details, the item / ledger lines with GST, totals, reason and remarks */
export function noteSpec(v: Voucher, names: Record<number, string>, user: string, partyAccount?: Account): SheetSpec {
  const credit = v.kind === 'credit_note';
  const party = credit ? names[v.from] : names[v.to];
  const ledger = credit ? names[v.to] : names[v.from];
  const igst = v.noteItems.some((i) => i.gstType === 'IGST');
  const rows: SheetValue[][] = v.noteItems.map((i, k) => [k + 1, i.itemName, i.hsnCode, i.qty, i.rate, i.taxable, `${i.taxRate}%${i.gstType === 'IGST' ? ' IGST' : ''}`, i.tax, i.total]);
  const half = round2(v.tax / 2);
  return {
    filename: safe(v.no),
    sheet: v.no,
    form: ACC_FORMS.voucher,
    title: credit ? 'Credit Note' : 'Debit Note',
    info: [
      [`Voucher No :- ${v.no}`, `Date :- ${d(v.date)}`, `Type :- ${credit ? 'CN' : 'DN'} ${v.noteEffect || 'Without Stock'}`],
      [`${v.noteCategory === 'Creditors' ? 'Supplier' : 'Customer'} :- ${party ?? ''}`, `Category :- ${v.noteCategory || (credit ? 'Debtors' : 'Creditors')}`, `Ledger :- ${ledger ?? ''}`],
      [`Document No :- ${v.docNo}`, `Document Date :- ${d(v.docDate)}`],
      [`Effect :- ${v.noteImpact || (credit ? 'Decrease Sales' : 'Decrease Purchase')}`],
      [`Original Invoice :- ${v.origInvoiceNo || v.billNo || ''}`, `Invoice Date :- ${v.origInvoiceDate ? d(v.origInvoiceDate) : ''}`, `Reason :- ${v.reason}`],
    ],
    widths: [6, 30, 10, 9, 12, 14, 10, 12, 14],
    blocks: [
      {
        headers: ['Sr. No.', 'Item / Ledger Details', 'HSN', 'Qty', 'Rate (₹)', 'Taxable (₹)', 'GST %', 'Tax (₹)', 'Amount (₹)'],
        align: ['center', 'left', 'center', 'right', 'right', 'right', 'center', 'right', 'right'],
        money: [false, false, false, false, true, true, false, true, true],
        rows: [
          ...rows.map((cells) => ({ cells })),
          { cells: ['', '', '', '', '', '', '', 'Taxable', round2(v.taxable)] },
          ...(igst ? [{ cells: ['', '', '', '', '', '', '', 'IGST', round2(v.tax)] as SheetValue[] }] : [{ cells: ['', '', '', '', '', '', '', 'CGST', half] as SheetValue[] }, { cells: ['', '', '', '', '', '', '', 'SGST', round2(v.tax - half)] as SheetValue[] }]),
          { cells: ['', '', '', '', '', '', '', 'Total Amount', round2(v.amount)], bold: true },
        ],
      },
    ],
    notes: v.remarks ? [`Remarks :- ${v.remarks}`] : undefined,
    invoice: {
      title: `${credit ? 'Credit Note' : 'Debit Note'} ${v.noteEffect || 'Without Stock'}`,
      noLabel: '',
      no: v.no,
      dateLabel: '',
      date: d(v.date),
      meta: [
        [`${credit ? 'Credit Note' : 'Debit Note'} No.`, v.no],
        [`${credit ? 'Credit Note' : 'Debit Note'} Dt.`, d(v.date)],
        ['Document No.', v.docNo],
        ['Document Dt.', d(v.docDate)],
        ['Original Bill No.', v.origInvoiceNo || v.billNo || ''],
        ['Original Bill Dt.', v.origInvoiceDate ? d(v.origInvoiceDate) : ''],
      ],
      reason: v.reason,
      billTo: {
        label: 'M/s.',
        lines: [party ?? '', partyAccount && [partyAccount.area, partyAccount.city, partyAccount.state, partyAccount.pincode].filter(Boolean).join(', '), partyAccount?.state && `Place of Supply: ${partyAccount.state}`, partyAccount?.gstinNo && `GSTIN No.: ${partyAccount.gstinNo}`].filter(Boolean) as string[],
      },
      items: v.noteItems.map((i) => ({ name: i.itemName, hsn: i.hsnCode, unit: i.unit, qty: i.qty, rate: i.rate, amount: i.taxable, taxRate: i.taxRate, tax: i.tax, net: i.total, central: igst ? i.tax : round2(i.tax / 2), state: igst ? 0 : round2(i.tax - round2(i.tax / 2)) })),
      totals: [
        { label: 'Subtotal', value: round2(v.taxable) },
        ...(() => {
          const rates = [...new Set(v.noteItems.map((i) => i.taxRate))];
          const pct = (div: number) => (rates.length === 1 ? ` (${rates[0] / div}%)` : '');
          return igst ? [{ label: `IGST${pct(1)}`, value: round2(v.tax) }] : [{ label: `CGST${pct(2)}`, value: half }, { label: `SGST${pct(2)}`, value: round2(v.tax - half) }];
        })(),
      ],
      grandTotal: round2(v.amount),
      words: plainWords(v.amount),
      gstWords: plainWords(v.tax),
      boxedWords: true,
      termStyle: 'italic',
      leftSign: 'Received By',
      terms: getTerms(credit ? 'credit_note' : 'debit_note'),
    },
    checkedBy: user,
  };
}
