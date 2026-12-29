// The accounting PDFs: one company heading (logo left, name / address / contact / GSTIN centred, a rule under it) on every document,
// and the TAX INVOICE layout for Sales / Purchase Bills.
import { esc } from '../sales/print';
import { getCompany } from './company';
import type { InvoiceData, LedgerPrint, SheetSpec, SlipPrint } from './xlsxSheet';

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
.ac .ids{margin-top:12px;font-size:12.5px;font-weight:700;line-height:1.7;color:#000}
.ac .sg .fo{font-weight:400;font-size:11px}
.ac .sg div:last-child{align-items:flex-end;text-align:right}
.ac .lt{width:100%;border-collapse:collapse;margin-top:6px}
.ac .lt th{font-weight:700;font-size:12.5px;letter-spacing:.02em;color:#000;text-align:left;padding:10px 7px;border-bottom:1px solid #6b7280;white-space:nowrap}
.ac .lt td{padding:12px 7px;border-bottom:1px solid #e5e7eb;vertical-align:top;font-size:12.5px;line-height:1.5}
.ac .lt .nw{white-space:nowrap}
.ac .lt .r{text-align:right;white-space:nowrap}
.ac .lt tr.b td{font-weight:700}
.ac .lt tr.tt td{font-weight:700;border-top:1.5px solid #6b7280;border-bottom:0}
.ac .dr{color:#dc2626}.ac .cr{color:#1e6b3a}
.ac .cl{text-align:right;font-size:15px;font-weight:700;color:#000;margin-top:14px}
.ac .fm{text-align:right;font-size:11px;color:#4b5563;margin-top:3px}
.ac .tg{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;font-size:13px;font-weight:700;margin:0 0 12px}
.ac .tg b:last-child{text-align:right}
.ac .tg .c{font-size:16px;letter-spacing:.02em;text-transform:uppercase}
.ac .pt{width:100%;border-collapse:collapse;margin-top:6px;border:1px solid #000}
.ac .pt th{font-weight:700;font-size:12.5px;color:#000;text-align:left;padding:7px 4px;border:1px solid #000;background:#fff;vertical-align:middle}
.ac .pt td{font-size:12.5px;padding:7px 4px;border:1px solid #000;vertical-align:top}
.ac .pt .r{text-align:right;white-space:nowrap}
.ac .pt .c{text-align:center}
.ac .pt tr.tt td{font-weight:700}
.ac .bot{display:grid;grid-template-columns:1fr 38%;gap:16px;margin-top:8px}
.ac .terms{font-size:11.5px;margin-top:10px}
.ac .terms div{margin:3px 0;white-space:pre-wrap}
.ac .terms.large b{font-size:16px;color:#000}
.ac .terms.large div{font-size:12px;padding-left:12px;color:#000}
.ac .terms.italic b{font-size:12.5px;color:#000}
.ac .terms.italic div{font-style:italic;color:#000}
.ac .wr{display:flex;gap:10px;border-top:1px solid #000;padding:8px 4px 14px;font-size:12.5px;color:#000}
.ac .wr b{flex:0 0 165px}
.ac .thin.wr-end{border-top-color:#000;margin-top:0}
.ac .sl-t{text-align:center;font-size:15px;font-weight:700;letter-spacing:.02em;text-transform:uppercase;margin:0}
.ac .sl-b{text-align:center;margin:6px 0 16px}
.ac .sl-b span{display:inline-block;border:1px solid #6b7280;border-radius:99px;padding:2px 12px;font-size:10px;font-weight:700;letter-spacing:.06em}
.ac .sl-top{display:grid;grid-template-columns:1fr 1fr;gap:14px 24px}
.ac .sl-top .k{font-weight:700;font-size:12.5px}
.ac .sl-top .v{font-size:12.5px;margin-top:4px;min-height:16px}
.ac .sl-ln{margin:0 0 14px;font-size:12.5px;line-height:1.5}
.ac .sl-ln b{font-weight:700}
.ac .sl-ln .fill{display:inline-block;min-width:190px;border-bottom:1px solid #6b7280;padding:0 6px 1px}
.ac .sl-am{display:flex;justify-content:space-between;align-items:baseline;font-size:12.5px}
.ac .sl-am .t{font-weight:700}
.ac .sl-sg{display:flex;justify-content:space-between;margin-top:auto;padding-top:16px;font-size:12.5px;page-break-inside:avoid}
.ac .sl-sg div{min-width:30%;padding-top:48px}
.ac .sl-sg div:last-child{text-align:right}
.ac .sv-top{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;font-size:12.5px;margin-bottom:14px}
.ac .sv-top div:nth-child(even){text-align:right}
.ac .sv-top .g,.ac .sv .g,.ac .sv-sg .g{color:#555;margin-right:22px}
.ac table.sv{width:100%;border-collapse:collapse;border:1px solid #000;font-size:12.5px}
.ac table.sv th{text-align:left;padding:7px 10px;border-bottom:1px solid #000;font-weight:700}
.ac table.sv th.r,.ac table.sv td.r{text-align:right;border-left:1px solid #000}
.ac table.sv td{vertical-align:top;padding:10px}
.ac table.sv td.pb{height:95mm;position:relative}
.ac .sv .pn{font-weight:700;font-size:13.5px;margin-bottom:4px}
.ac .sv .pd{font-size:11.5px;color:#444;margin:2px 0}
.ac .sv .pw{position:absolute;left:10px;bottom:12px}
.ac .sv-n{margin-top:10px;font-size:12.5px}
.ac .sv-sg{margin-top:auto;display:flex;justify-content:space-between;align-items:flex-end;font-size:12.5px;padding-top:20px}
.ac .sv-sg .g{font-size:10.5px;margin:0}
.ac .sv-sg .r{text-align:right;min-width:42%}
.ac .sv-sg .fo{font-weight:700;margin-bottom:40px}
.ac .sv-sg .ln{border-top:1px solid #000;padding-top:4px;text-align:center}
.ac .sl-ft{text-align:center;font-size:10px;color:#555;margin-top:12px}
.ac .afoot{margin-top:14px;font-size:9.5px;color:#6b7280;display:flex;justify-content:space-between}
/* ONE type scale for every accounting PDF: titles 16px, table headers 12.5px bold, everything else 12.5px — Arial, black */
.ac.sp,.ac.sp .sp-tbl,.ac.sp .sp-info td,.ac.sp .sp-note{font-size:12.5px;color:#000}
.ac.sp .sp-info .k{font-size:12.5px;font-weight:700;color:#000;text-transform:none;letter-spacing:0}
.ac.sp .sp-info .v{font-size:12.5px;font-weight:400;color:#000}
.ac.sp .sp-tbl th{font-size:12.5px;font-weight:700;color:#000;background:#fff;border-color:#000}
.ac.sp .sp-tbl td{font-size:12.5px;border-color:#000}
.ac.sp .sp-tbl tr.b td{background:#fff}
.ac.sp .sp-h{font-size:12.5px;background:#fff;border-color:#000}
.ac.sp .sp-note,.ac.sp .sp-sign td{border-color:#000;font-size:12.5px}
.ac .ti,.ac .sl-t{font-size:16px;font-weight:700;letter-spacing:.02em;text-transform:uppercase;color:#000}
.ac .it th,.ac .lt th,.ac .pt th,.ac table.sv th,.ac.sp .sp-tbl th{font-size:12.5px;font-weight:700;color:#000}
.ac .it td,.ac .lt td,.ac .pt td,.ac table.sv td{font-size:12.5px}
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

const inr = (n: number) => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 });

export function invoiceHtml(_spec: SheetSpec, inv: InvoiceData, letterhead = false): string {
  if (inv.purchase) return purchaseHtml(inv, letterhead);
  const party = (p: { label: string; lines: string[] }) => `<div><div class="h">${esc(p.label)}</div>${p.lines.map((l) => `<div class="ln">${esc(l)}</div>`).join('')}</div>`;
  const meta = inv.meta
    ? inv.meta.map(([k, v]) => `<div><b>${esc(k)}:</b> ${esc(v)}</div>`).join('')
    : [`<div><b>${esc(inv.noLabel)}:</b> ${esc(inv.no)}</div>`, inv.placeOfSupply ? `<div><b>Place of Supply:</b> ${esc(inv.placeOfSupply)}</div>` : '<div></div>', `<div><b>${esc(inv.dateLabel)}:</b> ${esc(inv.date)}</div>`, inv.extra ? `<div><b>${esc(inv.extra[0])}:</b> ${esc(inv.extra[1])}</div>` : '', ...(inv.eway !== undefined ? [`<div><b>E-Way Bill No.:</b> ${esc(inv.eway)}</div>`] : []), ...(inv.vehicle !== undefined ? [`<div><b>Vehicle No.:</b> ${esc(inv.vehicle)}</div>`] : [])].join('');
  const head = inv.taxCols
    ? '<th style="width:5%">No.</th><th>Description</th><th style="width:12%">HSN / SAC</th><th class="r" style="width:15%">Taxable Amount</th><th class="r" style="width:8%">GST %</th><th class="r" style="width:14%">Tax Amount</th><th class="r" style="width:16%">Net Amount</th>'
    : '<th style="width:6%">No.</th><th>Description</th><th class="r" style="width:12%">Qty</th><th class="r" style="width:16%">Rate</th><th class="r" style="width:18%">Amount</th>';
  const body = inv.items
    .map((i, k) =>
      inv.taxCols
        ? `<tr><td>${k + 1}</td><td>${esc(i.name)}</td><td>${esc(i.hsn ?? '')}</td><td class="r">${inr(i.amount)}</td><td class="r">${i.taxRate ?? 0}</td><td class="r">${inr(i.tax ?? 0)}</td><td class="r">${inr(i.net ?? i.amount)}</td></tr>`
        : `<tr><td>${k + 1}</td><td>${esc(i.name)}${i.hsn ? `<div class="sub">HSN: ${esc(i.hsn)}</div>` : ''}</td><td class="r">${qty(i.qty)}${i.unit ? ` ${esc(i.unit)}` : ''}</td><td class="r">${inr(i.rate)}</td><td class="r">${inr(i.amount)}</td></tr>`,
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
  ${inv.boxedWords
    ? [['GST Amount (in words)', inv.gstWords ?? ''], ['Bill Amount (in words)', inv.words]].map(([k, v]) => `<div class="wr"><b>${k} :</b><i>${esc(v)}</i></div>`).join('')
    : `${inv.gstWords ? `<div class="words"><b>Total GST:</b> ${esc(inv.gstWords)}</div>` : ''}
  <div class="words"><b>${inv.taxCols ? 'Bill Amount' : 'Amount in Words'}:</b> ${esc(inv.words)}</div>`}
  ${inv.remarks ? `<div class="words" style="white-space:pre-line"><b>Remarks:</b> ${esc(inv.remarks)}</div>` : ''}
  <div class="thin${inv.boxedWords ? ' wr-end' : ''}"></div>
  ${inv.terms?.length ? `<div class="terms ${inv.termStyle ?? ''}"><b>${inv.termStyle === 'large' ? 'Terms &amp; Conditions' : 'Terms &amp; Condition'} :</b>${inv.terms.map((t, i) => `<div>${i + 1}. ${esc(t)}</div>`).join('')}</div>` : ''}
  ${inv.leftLines?.length ? `<div class="ids">${inv.leftLines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>` : ''}
  <div class="sg"><div><span></span><span>${esc(inv.preparedBy !== undefined ? `Prepared By: ${inv.preparedBy}` : inv.leftSign)}</span></div><div><span class="fo">For ${esc(getCompany().name)}</span><span>Authorised Signatory</span></div></div>
</div>`;
}

/** a one-row header has no rowspan */
const headRows = (single: boolean, html: string) => (single ? html.replace(/rowspan="2"/g, 'rowspan="1"') : html);

function purchaseHtml(inv: InvoiceData, letterhead: boolean): string {
  const pu = inv.purchase!;
  const withQty = pu.showQty !== false;
  const single = pu.taxMode === 'single';
  const taxCells = (i: { tax?: number; central?: number; state?: number }) => (single ? `<td class="r">${num2(i.tax ?? 0)}</td>` : `<td class="r">${num2(i.central ?? 0)}</td>${pu.igst ? '' : `<td class="r">${num2(i.state ?? 0)}</td>`}`);
  const party = (p: { label: string; lines: string[] }) => `<div><div class="h">${esc(p.label)}</div>${p.lines.map((l) => `<div class="ln">${esc(l)}</div>`).join('')}</div>`;
  const sum = (k: 'amount' | 'net' | 'central' | 'state') => inv.items.reduce((t, i) => t + (k === 'amount' ? i.amount : (i[k] ?? 0)), 0);
  const body = inv.items
    .map((i, k) => `<tr><td class="c">${k + 1}</td><td>${esc(i.name)}</td><td>${esc(i.hsn ?? '')}</td>${withQty ? `<td class="r">${qty(i.qty)}</td><td class="r">${num2(i.rate)}</td><td class="r">${i.disc ? num2(i.disc) : ''}</td>` : ''}<td class="r">${num2(i.amount)}</td><td class="r">${i.taxRate ?? 0}</td>${taxCells(i)}<td class="r">${num2(i.net ?? i.amount)}</td></tr>`)
    .join('');
  // a note: the party on the left, the note's own numbers in a box on the right (like the client's Credit / Debit Note sheet); a bill: the numbers on a line above
  const top = inv.meta
    ? `<div class="thin"></div><div class="parties">${party(inv.billTo)}<div style="border-left:1px solid #9ca3af;padding-left:14px">${inv.meta.map(([k, v]) => `<div class="ln"><b>${esc(k)}</b> : ${esc(v)}</div>`).join('')}${inv.reason ? `<div class="ln" style="margin-top:6px"><b>Reason For</b> : ${esc(inv.reason)}</div>` : ''}</div></div>`
    : `<div class="meta">${[`<div><b>${esc(inv.noLabel)}:</b> ${esc(inv.no)}</div>`, inv.placeOfSupply ? `<div><b>Place of Supply:</b> ${esc(inv.placeOfSupply)}</div>` : '<div></div>', `<div><b>${esc(inv.dateLabel)}:</b> ${esc(inv.date)}</div>`, inv.extra ? `<div><b>${esc(inv.extra[0])}:</b> ${esc(inv.extra[1])}</div>` : ''].join('')}</div><div class="thin"></div><div class="parties">${party(inv.billTo)}<div></div></div>`;
  return `<div class="ac">
  ${accHeadHtml(letterhead)}
  <div class="tg"><b>${esc(pu.tags[0])}</b><b class="c">${esc(inv.title)}</b><b>${esc(pu.tags[1])}</b></div>
  ${top}
  <div class="thin"></div>
  <table class="pt"><thead>${headRows(single, `    <tr><th rowspan="2" style="width:4%">Sr.</th><th rowspan="2">${esc(pu.nameHead ?? 'Product Name')}</th><th rowspan="2" style="width:9%">HSN/SAC Code</th>${withQty ? '<th rowspan="2" class="r" style="width:8%">Qty</th><th rowspan="2" class="r" style="width:9%">Rate</th><th rowspan="2" class="r" style="width:6%">Disc</th>' : ''}<th rowspan="2" class="r" style="width:11%">Taxable Amount</th><th rowspan="2" class="r" style="width:6%">GST %</th>${single ? '<th rowspan="2" class="r" style="width:13%">Tax Amount</th>' : `<th colspan="${pu.igst ? 1 : 2}" class="c">Tax Amount</th>`}<th rowspan="2" class="r" style="width:11%">Net Amount</th></tr>
    ${single ? '' : `<tr><th class="r" style="width:9%">${pu.igst ? 'Integrated' : 'Central'}</th>${pu.igst ? '' : '<th class="r" style="width:9%">State/UT</th>'}</tr>`}
`)}
  </thead>
  <tbody>${body}
    <tr class="tt"><td colspan="${withQty ? 3 : 2}">${pu.companyGstin ? `GSTIN No.: ${esc(pu.companyGstin)}` : ''}</td><td colspan="${withQty ? 3 : 1}" class="r">Total</td><td class="r">${num2(sum('amount'))}</td><td></td>${single ? `<td class="r">${num2(inv.items.reduce((t, i) => t + (i.tax ?? 0), 0))}</td>` : `<td class="r">${num2(sum('central'))}</td>${pu.igst ? '' : `<td class="r">${num2(sum('state'))}</td>`}`}<td class="r">${num2(sum('net'))}</td></tr>
  </tbody></table>
  <div class="bot">
    <div>
      <div class="words"><b>Total GST:</b> <i>${esc(inv.gstWords ?? '')}</i></div>
      <div class="words" style="margin-top:12px"><b>Bill Amount:</b> <i>${esc(inv.words)}</i></div>
    </div>
    <div>
      ${(() => { const dc = inv.totals.find((t) => t.label === 'Discount'); return dc ? `<div class="tot" style="width:100%"><div><span>Discount:</span><span>${num2(dc.value)}</span></div></div>` : ''; })()}
      ${pu.roundOff ? `<div class="tot" style="width:100%"><div><span>Round Off:</span><span>${num2(pu.roundOff)}</span></div></div>` : ''}
      <div class="gt" style="border-top:1px solid #9ca3af"><span>Grand Total:</span><span>${inr(inv.grandTotal)}</span></div>
    </div>
  </div>
  <div class="thin"></div>
  <div class="terms"><b>Terms &amp; Condition :</b>${pu.terms.map((t, i) => `<div>${i + 1}. ${esc(t)}</div>`).join('')}${pu.noteText ? `<div style="margin-top:8px"><b>Note :</b> ${esc(pu.noteText)}</div>` : ''}</div>
  <div class="sg"><div><span></span><span>${esc(inv.leftSign)}</span></div><div><span class="fo">For ${esc(getCompany().name)}</span><span>Authorised Signatory</span></div></div>
</div>`;
}

export function slipHtml(sl: SlipPrint, letterhead = false): string {
  return `<div class="ac" style="border:1px solid #000;min-height:292mm">
  ${accHeadHtml(letterhead)}
  <div class="sl-t" style="margin:10px 0 14px">${esc(sl.title)}</div>
  <div class="sv-top"><div><span class="g">No.</span><b>${esc(sl.no)}</b></div><div><span class="g">Dated</span><b>${esc(sl.date)}</b></div>
  <div><span class="g">Ref.</span>${esc(sl.ref)}</div><div></div></div>
  <table class="sv"><thead><tr><th>Particulars</th><th class="r" style="width:24%">Amount</th></tr></thead>
  <tbody><tr><td class="pb"><div class="pn">${esc(sl.party)}</div>${sl.details.filter(Boolean).map((x) => `<div class="pd">${esc(x)}</div>`).join('')}
  <div class="pw"><div class="g">Amount (in words) :</div><b>${esc(sl.words)}</b></div></td><td class="r"><b>${esc(sl.amount)}</b></td></tr></tbody></table>
  ${sl.narration ? `<div class="sv-n"><b>Narration:</b> ${esc(sl.narration)}</div>` : ''}
  <div class="sv-sg"><div class="g">${esc(sl.footer ?? '')}</div><div class="r"><div class="fo">for ${esc(getCompany().name)}</div><div class="ln">Authorised Signatory</div></div></div>
</div>`;
}

export function ledgerHtml(spec: SheetSpec, lg: LedgerPrint, letterhead = false): string {
  const num = (n: number) => (n ? n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
  const side = (b: string) => (/ Dr$/.test(b) ? 'dr' : / Cr$/.test(b) ? 'cr' : '');
  const showBill = lg.rows.some((r) => r.bill);
  const showBank = lg.rows.some((r) => r.bank);
  const span = 3 + (showBill ? 1 : 0) + (showBank ? 1 : 0);
  return `<div class="ac">
  ${accHeadHtml(letterhead)}
  <div class="ti">${esc(lg.title)}</div>
  <div>${lg.details.map(([k, v]) => `<div style="margin:0 0 9px;font-size:12.5px"><b>${esc(k)}:</b> ${esc(v)}</div>`).join('')}</div>
  <div class="thin"></div>
  <table class="lt"><thead><tr><th>Date</th><th>Vch. No.</th><th>Particulars</th>${showBill ? '<th>Bill No.</th>' : ''}${showBank ? '<th>Bank / Txn Ref</th>' : ''}<th class="r">Debit (₹)</th><th class="r">Credit (₹)</th><th class="r">Balance (₹)</th></tr></thead>
  <tbody>${lg.rows.map((r) => `<tr class="${r.bold ? 'b' : ''}"><td class="nw">${esc(r.date)}</td><td class="nw">${esc(r.vch)}</td><td style="white-space:pre-line">${esc(r.particulars)}</td>${showBill ? `<td class="nw">${esc(r.bill)}</td>` : ''}${showBank ? `<td class="nw">${esc(r.bank)}</td>` : ''}<td class="r ${r.debit ? 'dr' : ''}">${num(r.debit)}</td><td class="r ${r.credit ? 'cr' : ''}">${num(r.credit)}</td><td class="r ${side(r.balance)}">${esc(r.balance)}</td></tr>`).join('')}
  <tr class="tt"><td colspan="${span}">Total</td><td class="r">${num(lg.totalDebit)}</td><td class="r">${num(lg.totalCredit)}</td><td></td></tr>
  <tr class="tt"><td class="nw">${esc(lg.closingDate)}</td><td colspan="${span - 1}">Closing Balance</td><td class="r dr">${num(lg.closingDebit)}</td><td class="r cr">${num(lg.closingCredit)}</td><td class="r ${side(lg.closing)}">${esc(lg.closing)}</td></tr>
  <tr class="tt"><td colspan="${span}">Grand Total</td><td class="r">${num(lg.grandTotal)}</td><td class="r">${num(lg.grandTotal)}</td><td></td></tr></tbody></table>
  <div class="thin"></div>
  <div class="sg"><div><span></span><span>Prepared By: ${esc(spec.checkedBy)}</span></div><div><span class="fo">For ${esc(getCompany().name)}</span><span>Authorised Signatory</span></div></div>
</div>`;
}
