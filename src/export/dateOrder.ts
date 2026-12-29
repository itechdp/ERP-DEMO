// Every downloaded table (Excel and PDF) runs date-wise, oldest first — whatever order the screen shows.

/** a date column that is not the record's own date (due, valid till, last / next …) does not decide the order */
const OTHER_DATE = /due|valid|last|latest|next|deliver|decided|responded|received on|reply/i;

/** the rows by their first own date column; the same date goes by the first column (usually the document number); rows without a date go last */
export function byDateAsc<T extends Record<string, unknown>>(rows: T[], cols: { key: string; label: string; kind?: string }[]): T[] {
  const date = cols.find((c) => c.kind === 'date' && !OTHER_DATE.test(c.label));
  if (!date) return rows;
  const first = cols[0].key;
  const s = (v: unknown) => (v == null ? '' : String(v));
  return [...rows].sort((a, b) => {
    const x = s(a[date.key]);
    const y = s(b[date.key]);
    if (!x || !y) return Number(!x) - Number(!y);
    return x.localeCompare(y) || s(a[first]).localeCompare(s(b[first]), undefined, { numeric: true });
  });
}
