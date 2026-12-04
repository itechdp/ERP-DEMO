// Packing list of a dispatch — printed in the company layout (logo header, ruled tables, signatures) and as an Excel form.
// Customer, vehicle, invoice and amount are left out for roles that may not see them.
import { canSee, colOk, currentUserName } from '../auth/access';
import { printHtml } from '../components/printHtml';
import { ROUTE_CARD_CSS } from '../components/routeCard';
import { FORM_FORMATS, downloadFormSheet } from '../export/xlsxSheet';
import { SALES_CSS, detailTable, dmy, esc, inr, party, type Pair } from '../sales/print';
import { dispatchGross, dispatchTare, getJob, getProduct } from '../store/engine';
import type { Dispatch, ERPState } from '../store/types';

const bagNo = (d: Dispatch, n: number) => `${d.dispatchNo}/B${String(n).padStart(2, '0')}`;
const kg = (n: number) => n.toFixed(3);

function pairs(s: ERPState, d: Dispatch): Pair[] {
  const job = getJob(s, d.jobNo);
  const p = getProduct(s, d.productId);
  return [
    ['Customer', party(d.customer || job.customer), true],
    ['Job No.', d.jobNo],
    ['Product', p.name],
    ['Part No.', p.code],
    ...(colOk('dispatch.vehicle') ? ([['Vehicle No.', d.vehicleNo], ['Driver', d.driver]] as Pair[]) : []),
    ...(canSee('invoices') && d.invoiceNo ? ([['Invoice No.', d.invoiceNo]] as Pair[]) : []),
    ['Total Quantity', `${d.qty} PCS`],
    ...(dispatchTare(d) > 0
      ? ([['Gross Weight', `${kg(dispatchGross(d))} KG`], ['Empty Crates / Bags', `${kg(dispatchTare(d))} KG`], ['Net Material Weight', `${kg(d.weight)} KG`]] as Pair[])
      : ([['Total Weight', `${kg(d.weight)} KG`]] as Pair[])),
    ['Bags', String(d.bags.length)],
    ['Status', d.status],
  ];
}

export function packingListHtml(s: ERPState, d: Dispatch) {
  const p = getProduct(s, d.productId);
  const tare = dispatchTare(d) > 0;
  // with an empty crate / bag deducted, the scale reading and the crate are shown beside the NET weight
  const wCells = (b: { weight: number; tare?: number }) => (tare ? `<td>${kg(b.weight + (b.tare ?? 0))}</td><td>${kg(b.tare ?? 0)}</td>` : '') + `<td>${kg(b.weight)}</td>`;
  const rows = d.bags.map((b) => `<tr><td class="n">${b.no}</td><td>${esc(bagNo(d, b.no))}</td><td>${esc(p.name)}</td><td>${b.qty}</td>${wCells(b)}</tr>`).join('');
  return `<div class="rc sd pl">
  <table class="hd">
    <tr><td style="width:34%"><div class="brand"><img class="logo-img" src="/everest-logo.png" alt="Everest Auto Forge"/></div></td>
        <td class="ttl">PACKING LIST</td>
        <td class="fm" style="width:24%">Form No. : ${FORM_FORMATS.packingList.formNo}<br/>Rev. No. &amp; Date : ${FORM_FORMATS.packingList.revision}</td></tr>
  </table>
  <table class="no"><tr><td class="l" style="width:50%">Dispatch No. &nbsp;<span class="v">${esc(d.dispatchNo)}</span></td><td class="l" style="text-align:right">Date : <span class="v">${dmy(d.date)}</span></td></tr></table>
  ${detailTable(pairs(s, d))}
  <table class="pt">
    <tr><th style="width:50px">Sr.</th><th>Bag No.</th><th>Product</th><th>Quantity (PCS)</th>${tare ? '<th>Gross (KG)</th><th>Crate / Bag (KG)</th><th>Net Weight (KG)</th>' : '<th>Weight (KG)</th>'}</tr>
    ${rows}
    <tr class="tot"><td colspan="3" style="text-align:right">Total</td><td>${d.qty}</td>${wCells({ weight: d.weight, tare: dispatchTare(d) })}</tr>
  </table>
  ${canSee('sales_rates') && d.salesRate ? `<table class="pt"><tr class="tot"><td class="l" style="text-align:left">Invoice value : <b>${inr(d.qty * d.salesRate)}</b></td></tr></table>` : ''}
  <table class="rem"><tr><td class="l">Remarks : <span class="v" style="font-weight:600;font-size:13px"></span></td></tr></table>
  <table class="sign"><tr><td>Packed By:<small>Signature &amp; date</small></td><td>Checked By: ${esc(currentUserName())}<small>Signature &amp; date</small></td><td>Received By:<small>Signature &amp; date</small></td></tr></table>
  <div class="foot"><span>Everest Auto Forge Pvt. Ltd.</span><span>${esc(d.dispatchNo)} · printed ${dmy(new Date().toISOString())}</span></div>
</div>`;
}

// equal signature boxes, and a compact remarks / signature area so the whole list stays on one page
const PACKING_CSS = `.pl .sign{table-layout:fixed;width:100%}.pl .sign td{width:33.33%!important;height:62px!important}.pl .rem td{height:56px!important}`;

export const printPackingList = (s: ERPState, d: Dispatch) => printHtml(`Packing List ${d.dispatchNo}`, packingListHtml(s, d), ROUTE_CARD_CSS + SALES_CSS + PACKING_CSS);

export async function exportPackingListXlsx(s: ERPState, d: Dispatch, user: string) {
  const p = getProduct(s, d.productId);
  const job = getJob(s, d.jobNo);
  const tare = dispatchTare(d) > 0;
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const w3 = (b: { weight: number; tare?: number }) => (tare ? [r3(b.weight + (b.tare ?? 0)), r3(b.tare ?? 0), r3(b.weight)] : [r3(b.weight)]);
  await downloadFormSheet({
    filename: `Packing-List-${d.dispatchNo}`,
    sheet: d.dispatchNo,
    form: FORM_FORMATS.packingList,
    title: 'Packing List',
    info: [
      [`Dispatch No :- ${d.dispatchNo}`, `Date :- ${dmy(d.date)}`, `Job No :- ${d.jobNo}`],
      [`Customer :- ${canSee('party_names') ? d.customer || job.customer || '' : ''}`, `Product :- ${p.name}`, `Part No :- ${p.code}`],
      ...(colOk('dispatch.vehicle') ? [[`Vehicle No :- ${d.vehicleNo || ''}`, `Driver :- ${d.driver || ''}`, ...(canSee('invoices') ? [`Invoice No :- ${d.invoiceNo || ''}`] : [])]] : []),
    ],
    widths: tare ? [8, 20, 28, 14, 14, 14, 14] : [8, 22, 34, 16, 16],
    blocks: [
      {
        headers: ['Sr. No.', 'Bag No.', 'Product', 'Quantity (PCS)', ...(tare ? ['Gross (KG)', 'Crate / Bag (KG)', 'Net Weight (KG)'] : ['Weight (KG)'])],
        align: ['center', 'left', 'left', 'right', 'right', ...(tare ? (['right', 'right'] as const) : [])],
        rows: [
          ...d.bags.map((b) => ({ cells: [b.no, bagNo(d, b.no), p.name, b.qty, ...w3(b)] })),
          { cells: ['', '', 'Total', d.qty, ...w3({ weight: d.weight, tare: dispatchTare(d) })], bold: true },
        ],
      },
    ],
    checkedBy: user,
  });
}
