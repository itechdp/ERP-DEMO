// The company block printed at the top of every accounting document (logo on the left, name and these lines centred).
// It is kept in the database (Settings → Company Profile) and loaded with the rest of the data; the lines are free — add or delete any.
export interface CompanyLine {
  /** printed before the value ("Mobile" → "Mobile: 98…"); empty = the value alone (an address) */
  label: string;
  value: string;
}
export interface CompanyProfile {
  name: string;
  lines: CompanyLine[];
}

export const DEFAULT_COMPANY: CompanyProfile = {
  name: 'Everest Auto Forge Pvt. Ltd.',
  lines: [
    { label: '', value: '' },
    { label: 'Mobile', value: '' },
    { label: 'Email', value: '' },
    { label: 'GSTIN', value: '' },
  ],
};

let current: CompanyProfile = DEFAULT_COMPANY;
export const getCompany = () => current;
export const setCompany = (c: CompanyProfile) => {
  current = c;
};
