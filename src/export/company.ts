// The company block printed at the top of every accounting document (logo on the left, name and these lines centred).
// It is kept in the database (Settings → Company Profile) and loaded with the rest of the data; the lines are free — add or delete any.
export interface CompanyLine {
  /** printed before the value ("Mobile" → "Mobile: 98…"); empty = the value alone (an address) */
  label: string;
  value: string;
}
export type TermDoc = 'sales_bill' | 'purchase_bill' | 'credit_note' | 'debit_note';
/** the PDFs a Terms & Condition line can be printed on */
export const TERM_DOCS: { key: TermDoc; label: string }[] = [
  { key: 'sales_bill', label: 'Sales Bill' },
  { key: 'purchase_bill', label: 'Purchase Bill' },
  { key: 'credit_note', label: 'Credit Note' },
  { key: 'debit_note', label: 'Debit Note' },
];
export interface CompanyTerm {
  text: string;
  docs: TermDoc[];
}
export interface CompanyProfile {
  name: string;
  lines: CompanyLine[];
  /** printed in this order, each only on the PDFs it is ticked for */
  terms: CompanyTerm[];
  /** label / value lines printed bottom-left of the Sales Bill (Company's GSTIN No., PAN No., MSME No. …) */
  billIds: CompanyLine[];
}

/** what was printed before the terms became a setting (kept until migration 129 is run) */
export const DEFAULT_TERMS: CompanyTerm[] = [
  { text: "Subject to 'SHAPAR' Jurisdiction only.", docs: ['purchase_bill'] },
  { text: 'Goods once sold will not be taken back.', docs: ['sales_bill'] },
  { text: 'Interest @18% p.a. will be charged if payment is not received within Due date', docs: ['sales_bill'] },
  { text: 'Our risk and responsibility ceases as soon as the material leaves our premises.', docs: ['sales_bill'] },
  { text: 'Subject To SHAPAR Jurisdiction Only.   E. & O.E.', docs: ['sales_bill'] },
  { text: 'Goods once sold will not be taken back.', docs: ['credit_note', 'debit_note'] },
  { text: "\"Subject to 'SHAPAR' Jurisdiction only.   E.&.O.E\"", docs: ['credit_note', 'debit_note'] },
];

export const DEFAULT_COMPANY: CompanyProfile = {
  name: 'Everest Auto Forge Pvt. Ltd.',
  lines: [
    { label: '', value: '' },
    { label: 'Mobile', value: '' },
    { label: 'Email', value: '' },
    { label: 'GSTIN', value: '' },
  ],
  terms: DEFAULT_TERMS,
  billIds: [],
};

let current: CompanyProfile = DEFAULT_COMPANY;
export const getCompany = () => current;
export const setCompany = (c: CompanyProfile) => {
  current = c;
};

/** the "Label : value" lines printed bottom-left of the Sales Bill */
export const getBillIds = (): string[] => (current.billIds ?? []).filter((l) => l.value.trim()).map((l) => `${l.label.trim() || 'No.'} : ${l.value.trim()}`);

/** the Terms & Condition lines for one kind of PDF, in order */
export const getTerms = (doc: TermDoc): string[] => (current.terms ?? []).filter((t) => t.text.trim() && t.docs.includes(doc)).map((t) => t.text.trim());
