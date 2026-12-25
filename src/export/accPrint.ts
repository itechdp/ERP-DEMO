// The accounting PDFs: one company heading (logo left, name / address / contact / GSTIN centred, a rule under it) on every document,
// and the TAX INVOICE layout for Sales / Purchase Bills.
import { esc } from '../sales/print';
import { getCompany } from './company';
import type { InvoiceData, LedgerPrint, SheetSpec } from './xlsxSheet';

export const ACC_PRINT_CSS = `
@page{size:A4;margin:0}
body{font-family:Arial,Helvetica,sans-serif;color:#1f2937;margin:0}
.ac,.ac *{font-family:Arial,Helvetica,sans-serif}
.ac{font-size:12px;width:210mm;max-width:100%;margin:0 auto;padding:13mm 14mm;box-sizing:border-box;display:flex;flex-direction:column;min-height:295mm}
.ac .push{margin-top:auto}
.ac .ah{position:relative;width:100%;min-height:50px}
.ac .ah .lg{position:absolute;left:-5mm;top:0;margin:0}
.ac .ah .lg img{width:165px;height:auto;display:block}
.ac .ah .co{text-align:center;line-height:1.5;padding:0 3px}
.ac .ah .co .n{font-family:Arial,Helvetica,sans-serif;line-height:1.1;margin-top:4px;font-size:19px;font-weight:700;color:#000;letter-spacing:.01em;white-space:nowrap;margin-bottom:6px;text-transform:uppercase}
.ac .ah .co .l{font-size:10.5px;color:#222;line-height:1.65;max-width:400px;margin:0 auto}
.ac .rule{border-top:1.5px solid #000;margin:12px 0 14px}
.ac .thin{border-top:1px solid #9ca3af;margin:9px 0}
.ac .ti{text-align:center;font-size:16px;font-weight:700;color:#000;letter-spacing:.02em;margin:0 0 10px;text-transform:uppercase}
.ac .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;font-size:12.5px}
.ac .meta b{font-weight:700}
.ac .meta > div:nth-child(even){text-align:right}
.ac .parties{display:grid;grid-template-columns:1fr 1fr;gap:6px 28px}
.ac .parties .h{font-weight:700;font-size:12.5px;color:#000;margin-bottom:8px;letter-spacing:.02em}
.ac .parties .ln{margin:0 0 7px;line-height:1.45;font-size:12.5px;white-space:pre-line;overflow-wrap:anywhere}
.ac .it{width:100%;border-collapse:collapse;margin-top:6px}
.ac .it th{font-weight:700;font-size:12.5px;letter-spacing:.02em;color:#000;text-align:left;padding:8px 6px;border-bottom:1px solid #d1d5db}
.ac .it td{font-size:12.5px;padding:8px 6px;border-bottom:1px solid #eef0f3;vertical-align:top}
.ac .it .r{text-align:right}
.ac .it .sub{font-size:10px;color:#6b7280}
.ac .tot{margin-left:auto;width:55%;margin-top:10px}
.ac .tot div{display:flex;justify-content:flex-end;gap:18px;padding:3px 6px;font-size:12.5px}
.ac .tot div span:last-child{min-width:110px;text-align:right}
.ac .gt{display:flex;justify-content:flex-end;gap:18px;font-size:15px;font-weight:700;color:#000;padding:8px 6px}
.ac .words{font-size:12.5px;margin:4px 0}
.ac .sg{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:auto;padding-top:16px;font-weight:700;font-size:12.5px;page-break-inside:avoid;break-inside:avoid}
.ac .sg div{height:64px;display:flex;flex-direction:column;justify-content:space-between}
.ac .sg .fo{font-weight:400;font-size:11px}
.ac .sg div:last-child{align-items:flex-end;text-align:right}
.ac .lt{width:100%;border-collapse:collapse;margin-top:6px}
.ac .lt th{font-weight:700;font-size:12.5px;letter-spacing:.02em;color:#000;text-align:left;padding:10px 7px;border-bottom:1px solid #6b7280;white-space:nowrap}
.ac .lt td{padding:12px 7px;border-bottom:1px solid #e5e7eb;vertical-align:top;font-size:12px;line-height:1.5}
.ac .lt .nw{white-space:nowrap}
.ac .lt .r{text-align:right;white-space:nowrap}
.ac .lt tr.b td{font-weight:700}
.ac .lt tr.tt td{font-weight:700;border-top:1.5px solid #6b7280;border-bottom:0}
.ac .dr{color:#dc2626}.ac .cr{color:#16a34a}
.ac .cl{text-align:right;font-size:14px;font-weight:700;color:#000;margin-top:14px}
.ac .fm{text-align:right;font-size:11px;color:#4b5563;margin-top:3px}
.ac .afoot{margin-top:14px;font-size:9.5px;color:#6b7280;display:flex;justify-content:space-between}
`;

/** logo + company lines + the rule under them */
/** `letterhead`: the page is printed on the company's own letterhead paper, so the logo / name / address are left out and only their space is kept */
export function accHeadHtml(letterhead = false): string {
  if (letterhead) return '<div style="height:42mm"></div>';
  const c = getCompany();
  const lines = c.lines.filter((l) => l.value.trim()).map((l) => (l.label.trim() ? `${l.label.trim()}: ${l.value.trim()}` : l.value.trim()));
  return `<div class="ah">
    <div class="lg"><img src="/everest-logo-transparent.png" alt="${esc(c.name)}"/></div>
    <div class="co"><div class="n">${esc(c.name)}</div>${lines.map((l) => `<div class="l">${esc(l)}</div>`).join('')}</div>
  </div><div class="rule"></div>`;
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const qty = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 });

export function invoiceHtml(_spec: SheetSpec, inv: InvoiceData, letterhead = false): string {
  const party = (p: { label: string; lines: string[] }) => `<div><div class="h">${esc(p.label)}</div>${p.lines.map((l) => `<div class="ln">${esc(l)}</div>`).join('')}</div>`;
  const meta = inv.meta
    ? inv.meta.map(([k, v]) => `<div><b>${esc(k)}:</b> ${esc(v)}</div>`).join('')
    : [`<div><b>${esc(inv.noLabel)}:</b> ${esc(inv.no)}</div>`, inv.placeOfSupply ? `<div><b>Place of Supply:</b> ${esc(inv.placeOfSupply)}</div>` : '<div></div>', `<div><b>${esc(inv.dateLabel)}:</b> ${esc(inv.date)}</div>`, inv.extra ? `<div><b>${esc(inv.extra[0])}:</b> ${esc(inv.extra[1])}</div>` : ''].join('');
  const head = inv.taxCols
    ? '<th style="width:5%">No.</th><th>Description</th><th style="width:12%">HSN / SAC</th><th class="r" style="width:15%">Taxable Amount</th><th class="r" style="width:8%">GST %</th><th class="r" style="width:14%">Tax Amount</th><th class="r" style="width:16%">Net Amount</th>'
    : '<th style="width:6%">No.</th><th>Description</th><th class="r" style="width:12%">Qty</th><th class="r" style="width:16%">Rate</th><th class="r" style="width:18%">Amount</th>';
  const body = inv.items
    .map((i, k) =>
      inv.taxCols
        ? `<tr><td>${k + 1}</td><td>${esc(i.name)}</td><td>${esc(i.hsn ?? '')}</td><td class="r">${inr(i.amount)}</td><td class="r">${i.taxRate ?? 0}</td><td class="r">${inr(i.tax ?? 0)}</td><td class="r">${inr(i.net ?? i.amount)}</td></tr>`
        : `<tr><td>${k + 1}</td><td>${esc(i.name)}${i.hsn ? `<div class="sub">HSN: ${esc(i.hsn)}</div>` : ''}</td><td class="r">${qty(i.qty)}</td><td class="r">${inr(i.rate)}</td><td class="r">${inr(i.amount)}</td></tr>`,
    )
    .join('');
  return `<div class="ac">
  ${accHeadHtml(letterhead)}
  <div class="ti">${esc(inv.title)}</div>
  <div class="meta">${meta}</div>
  <div class="thin"></div>
  <div class="parties">${party(inv.billTo)}${inv.shipTo ? party(inv.shipTo) : '<div></div>'}</div>
  ${inv.reason ? `<div style="margin-top:8px;font-size:12.5px"><b>Reason For:</b> ${esc(inv.reason)}</div>` : ''}
  <div class="thin"></div>
  <table class="it"><thead><tr>${head}</tr></thead>
  <tbody>${body}</tbody></table>
  <div class="tot">${inv.totals.map((t) => `<div><span>${esc(t.label)}:</span><span>${inr(t.value)}</span></div>`).join('')}</div>
  <div class="thin"></div>
  <div class="gt"><span>Grand Total:</span><span>${inr(inv.grandTotal)}</span></div>
  ${inv.gstWords ? `<div class="words"><b>Total GST:</b> ${esc(inv.gstWords)}</div>` : ''}
  <div class="words"><b>${inv.taxCols ? 'Bill Amount' : 'Amount in Words'}:</b> ${esc(inv.words)}</div>
  <div class="thin"></div>
  <div class="sg"><div><span></span><span>${esc(inv.leftSign)}</span></div><div><span class="fo">For ${esc(getCompany().name)}</span><span>Authorised Signatory</span></div></div>
</div>`;
}

export function ledgerHtml(spec: SheetSpec, lg: LedgerPrint, letterhead = false): string {
  const num = (n: number) => (n ? n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
  const side = (b: string) => (/ Dr$/.test(b) ? 'dr' : / Cr$/.test(b) ? 'cr' : '');
  const showBill = lg.rows.some((r) => r.bill);
  const showBank = lg.rows.some((r) => r.bank);
  const span = 3 + (showBill ? 1 : 0) + (showBank ? 1 : 0);
  return `<div class="ac">
  ${accHeadHtml(letterhead)}
  <div class="ti">${esc(lg.title)}</div>
  <div>${lg.details.map(([k, v]) => `<div style="margin:0 0 9px;font-size:12.5px"><b>${esc(k)}:</b> ${esc(v)}</div>`).join('')}</div>
  <div class="thin"></div>
  <table class="lt"><thead><tr><th>Date</th><th>Vch. No.</th><th>Particulars</th>${showBill ? '<th>Bill No.</th>' : ''}${showBank ? '<th>Bank / Txn Ref</th>' : ''}<th class="r">Debit</th><th class="r">Credit</th><th class="r">Balance</th></tr></thead>
  <tbody>${lg.rows.map((r) => `<tr class="${r.bold ? 'b' : ''}"><td class="nw">${esc(r.date)}</td><td class="nw">${esc(r.vch)}</td><td style="white-space:pre-line">${esc(r.particulars)}</td>${showBill ? `<td class="nw">${esc(r.bill)}</td>` : ''}${showBank ? `<td class="nw">${esc(r.bank)}</td>` : ''}<td class="r ${r.debit ? 'dr' : ''}">${num(r.debit)}</td><td class="r ${r.credit ? 'cr' : ''}">${num(r.credit)}</td><td class="r ${side(r.balance)}">${esc(r.balance)}</td></tr>`).join('')}
  <tr class="tt"><td colspan="${span}">Total</td><td class="r dr">${num(lg.totalDebit)}</td><td class="r cr">${num(lg.totalCredit)}</td><td></td></tr></tbody></table>
  <div class="cl">Closing Balance: <span class="${side(lg.closing)}">${esc(lg.closing)}</span></div>
  <div class="fm">${esc(lg.formula)}</div>
  <div class="thin"></div>
  <div class="sg"><div><span></span><span>Prepared By: ${esc(spec.checkedBy)}</span></div><div><span class="fo">For ${esc(getCompany().name)}</span><span>Authorised Signatory</span></div></div>
</div>`;
}
