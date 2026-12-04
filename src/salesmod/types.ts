export const LOST_REASONS = ['Price High', 'Delivery Time High', 'Customer Cancelled', 'Competitor Price Lower', 'Quality Issue', 'Customer Requirement Changed', 'Other'] as const;
export const UOMS = ['PCS', 'KG', 'SET', 'NOS', 'MTR', 'TON'];
export const ORDER_NEXT: Record<string, string | undefined> = { Draft: 'Confirmed', Confirmed: 'In Production', 'In Production': 'Delivered' };

export interface QuotationRow {
  id: number;
  docNo: string;
  qtNo: string | null;
  draftNo: string;
  qtDate: string;
  status: string;
  displayStatus: string;
  isExpired: boolean;
  validUntil: string | null;
  enquiryNo: string;
  salesperson: string;
  paymentTerms: string;
  deliveryTerms: string;
  remarks: string;
  approvedBy: string | null;
  approvedAt: string | null;
  decisionNote: string | null;
  sentAt: string | null;
  responseDate: string | null;
  lostReason: string | null;
  responseNote: string | null;
  legacy: boolean;
  lineCount: number;
  products: string;
  totalQty: number;
  customer: string;
  contact: string;
  phone: string;
  email: string;
  amount: number | null;
  discountValue: number | null;
  costTotal: number | null;
  profit: number | null;
  marginPct: number | null;
  belowMin: boolean | null;
  minMargin: number;
  daysPending: number | null;
  lastFollowup: string | null;
  nextFollowup: string | null;
  followupCount: number;
  orderId: number | null;
  orderNo: string | null;
  submittedAt: string | null;
}

/** One row of a line's cost sheet (the "detailed" quotation). Rows are numbered by their position, so they can be added, deleted and moved freely. */
export interface CostRow {
  label: string;
  basis: string;
  amount: number | null;
  bold?: boolean;
  // Only on rows of the structured 14-row costing table (src/salesmod/costing.ts). Older free-form cost sheets do not have them.
  /** which of the 14 rows this is */
  key?: string;
  /** the fixed row number, 1-14 */
  no?: number;
  /** what the person typed on this row (weight, material rate, an amount, a rate or a percentage) */
  input?: number | null;
  /** a second typed value (scrap weight in grams, when scrap is entered as rate × weight) */
  input2?: number | null;
  /** a third typed value (the scrap amount, kept while Scrap Recovery is entered as rate × weight) */
  input3?: number | null;
  /** how a Forging Labour / Scrap Recovery row was entered: 'kg' (₹ per kg × weight), 'weight' (₹ per kg × grams) or 'amt' (an amount) */
  mode?: string;
  /** weight unit, on the Input Weight row */
  unit?: 'kg' | 'g';
  /** an optional row the person removed: it counts for nothing and is not printed */
  removed?: boolean;
  /** a custom cost row (key 'custom'): the typed name (the label shows "Custom cost" when it was left blank) and its position in the added rows, 1, 2, 3 ... (its number in the table is 14, 15 ... with the Final Cost after it) */
  name?: string;
  sub?: number;
}

export interface QuotationLine {
  id?: number;
  product: string;
  grade: string;
  size: string;
  uom: string;
  qty: number | null;
  rate: number | null;
  discountPct: number | null;
  materialCost: number | null;
  processingCost: number | null;
  otherCost: number | null;
  costing?: CostRow[] | null;
  // computed by the database (view) — only for reading
  netRate?: number | null;
  amount?: number | null;
  unitCost?: number | null;
  marginPct?: number | null;
}

export interface QuotationAction { id: number; action: string; actor: string; note: string; marginPct: number | null; actedAt: string }
export interface QuotationFollowup { id: number; date: string; note: string; nextDate: string | null; by: string }

export interface QuotationHeader {
  customer: string; contact: string; phone: string; email: string; enquiryNo: string;
  paymentTerms: string; deliveryTerms: string; validUntil: string; remarks: string; qtDate: string;
}

export interface OrderRow {
  id: number; soNo: string; soDate: string; quotationId: number | null; quotationNo: string | null; extRef: string; deliveryDate: string | null;
  paymentTerms: string; deliveryTerms: string; remarks: string; status: string; cancelReason: string | null; legacy: boolean;
  customer: string; contact: string; phone: string; email: string; lineCount: number; products: string; totalQty: number; amount: number | null;
  /** every line with whether it has gone to production (migration 97; empty before it) */
  items: OrderItem[];
  /** lines with no job card yet, and their total quantity (before migration 97: every line) */
  pendingLines: number; pendingQty: number;
}
/** one line of an order as the order lists show it (no rate) — `sent` = all of it has gone to production (migration 104: by pieces;
 *  before that, one job card); sentQty = pieces on its job cards so far, pendingQty = what is still to send */
export interface OrderItem { id: number; lineNo: number; product: string; grade: string; size: string; uom: string; qty: number; sent: boolean; jobNos: string; sentQty: number; pendingQty: number }
/** id / sent / jobNos are filled when the line is read from the database (migration 97), not when it is being typed */
export interface OrderLine { id?: number; product: string; grade: string; size: string; uom: string; qty: number | null; rate: number | null; sent?: boolean; jobNos?: string; sentQty?: number; pendingQty?: number }

export interface PriceHistoryRow { quotationId: number; docNo: string; qtDate: string; customer: string; product: string; grade: string; size: string; uom: string; rate: number | null; previousRate: number | null }
export interface ItemRow { quotationId: number; docNo: string; status: string; qtDate: string; customer: string; salesperson: string; product: string; grade: string; size: string; qty: number; netRate: number | null; amount: number | null; unitCost: number | null; marginPct: number | null }

