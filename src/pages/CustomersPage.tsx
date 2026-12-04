import { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2, Users } from 'lucide-react';
import { Write } from '../auth/access';
import { Confirm, Empty, Field, Modal, PageHeader, Search } from '../components/ui';
import { deleteCustomer, saveCustomer } from '../masters/service';
import type { Customer } from '../masters/types';
import { useStore } from '../store/StoreContext';
import { matches } from '../components/format';
import { ListButtons } from '../export/docOutput';
import { FORM_FORMATS } from '../export/xlsxSheet';
import { usePaged } from '../components/Pager';

const BLANK: Customer = { id: 0, name: '', code: '', contact: '', phone: '', email: '', address: '', city: '', state: '', gstin: '', paymentTerms: '', notes: '', active: true };

/**
 * The code a new customer gets: the LOWEST free number of the series C-001, C-002 … — a code freed by a deleted customer (C-010) is
 * used again; with no gaps, the number after the highest (C-062). The database works it out the same way when the customer is saved
 * (migration 103), so this is what the form shows.
 */
export function nextCustomerCode(list: Pick<Customer, 'code'>[]): string {
  const used = new Set(list.map((c) => /^C-(\d+)$/i.exec(c.code.trim())?.[1]).filter(Boolean).map(Number));
  let n = 1;
  while (used.has(n)) n++;
  return `C-${String(n).padStart(3, '0')}`;
}

const cityKey = (c: string) => c.trim().toLowerCase();
/** C-001, C-002 … in number order; codes outside the series (or none) after them, A → Z by code, then by name */
const codeNo = (code: string) => Number(/^C-(\d+)$/i.exec(code.trim())?.[1] ?? NaN);
export function byCode(a: Pick<Customer, 'code' | 'name'>, b: Pick<Customer, 'code' | 'name'>) {
  const x = codeNo(a.code), y = codeNo(b.code);
  if (!isNaN(x) || !isNaN(y)) return isNaN(x) ? 1 : isNaN(y) ? -1 : x - y;
  return a.code.trim().localeCompare(b.code.trim()) || a.name.localeCompare(b.name);
}
const NO_CITY = '__none__';

/** Customers: the customer master. Forms pick from this list (no retyping), and reports can group and filter by customer. */
export function CustomersPage() {
  const { masters, refresh, toast } = useStore();
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'active' | 'all'>('active');
  const [city, setCity] = useState('all');
  const [editing, setEditing] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState<Customer | null>(null);
  const list = useMemo(() => [...masters.customerList].sort(byCode), [masters.customerList]);
  // the cities on the list, each once (Rajkot / rajkot / "Rajkot " are the same city), A → Z, with how many customers are there
  const cities = useMemo(() => {
    const by = new Map<string, { label: string; count: number }>();
    for (const c of list) {
      const k = cityKey(c.city);
      if (!k) continue;
      const e = by.get(k);
      if (e) e.count++;
      else by.set(k, { label: c.city.trim(), count: 1 });
    }
    return [...by.entries()].map(([key, v]) => ({ key, ...v })).sort((a, b) => a.label.localeCompare(b.label));
  }, [list]);
  const noCity = list.filter((c) => !cityKey(c.city)).length;
  const shown = useMemo(
    () =>
      list
        .filter((c) => (show === 'all' ? true : c.active))
        .filter((c) => city === 'all' || (city === NO_CITY ? !cityKey(c.city) : cityKey(c.city) === city))
        .filter((c) => matches(q, c.name, c.code, c.contact, c.phone, c.email, c.city, c.gstin)),
    [list, q, show, city],
  );
  const pg = usePaged(shown, shown.length);

  // the database refuses (with what still uses it) when a document points to this customer — shown as the error toast
  const remove = async (c: Customer) => {
    try {
      await deleteCustomer(c.id);
      await refresh();
      toast({ kind: 'success', title: 'Customer deleted', message: c.name });
    } catch (e) {
      toast({ kind: 'error', title: `Could not delete ${c.name}`, message: e instanceof Error ? e.message : String(e) });
    }
  };

  const add = (
    <Write res="customers">
      <button className="btn btn-primary" onClick={() => setEditing({ ...BLANK, code: nextCustomerCode(list) })}>
        <Plus size={15} /> Add Customer
      </button>
    </Write>
  );

  return (
    <>
      <PageHeader eyebrow="Accounting" title="Customers" subtitle="Everyone you sell to. Pick a customer in the forms instead of typing the name." actions={<>{list.length > 0 && <ListButtons doc={() => ({ filename: 'Customers', title: 'Customers', form: FORM_FORMATS.report, rows: list.map((c) => ({ ...c, active: c.active ? 'Active' : 'Inactive' })), cols: [{ label: 'Customer', key: 'name', width: 30 }, { label: 'Code', key: 'code' }, { label: 'Contact', key: 'contact' }, { label: 'Phone', key: 'phone' }, { label: 'E-mail', key: 'email', width: 26 }, { label: 'City', key: 'city' }, { label: 'State', key: 'state' }, { label: 'GSTIN', key: 'gstin', width: 18 }, { label: 'Payment Terms', key: 'paymentTerms', width: 22 }, { label: 'Status', key: 'active' }] })} />}{add}</>} />
      <div className="card">
        {list.length === 0 ? (
          <Empty icon={Users} title="No customers yet" text="Add your first customer, or add one straight from a quotation or order form." action={add} />
        ) : (
          <>
            <div className="card-head" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <Search value={q} onChange={setQ} placeholder="Search name, code, contact, city, GSTIN…" />
              <select value={city} onChange={(e) => setCity(e.target.value)} className="input" style={{ width: 'auto' }} aria-label="Filter by City" title="Filter by City">
                <option value="all">All cities</option>
                {cities.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label} ({c.count})
                  </option>
                ))}
                {noCity > 0 && <option value={NO_CITY}>No city ({noCity})</option>}
              </select>
              <select value={show} onChange={(e) => setShow(e.target.value as 'active' | 'all')} className="input" style={{ width: 'auto' }} aria-label="Show">
                <option value="active">Active only</option>
                <option value="all">All (incl. switched off)</option>
              </select>
              <span className="text-xs muted" style={{ marginLeft: 'auto' }}>{shown.length} of {list.length}</span>
            </div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Customer</th>
                    <th>Contact</th>
                    <th>Phone</th>
                    <th>E-mail</th>
                    <th>City</th>
                    <th>GSTIN</th>
                    <th>Status</th>
                    <th className="act">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((c) => (
                    <tr key={c.id} style={c.active ? undefined : { opacity: 0.6 }}>
                      <td className="mono nowrap">{c.code || '—'}</td>
                      <td className="strong">{c.name}</td>
                      <td>{c.contact || '—'}</td>
                      <td className="nowrap">{c.phone || '—'}</td>
                      <td>{c.email || '—'}</td>
                      <td>{c.city || '—'}</td>
                      <td className="mono">{c.gstin || '—'}</td>
                      <td>{c.active ? <span className="badge b-green">Active</span> : <span className="badge b-neutral">Switched off</span>}</td>
                      <td className="r nowrap">
                        <Write res="customers">
                          <button className="icon-btn" title="Edit" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}>
                            <Pencil size={17} />
                          </button>
                          <button className="icon-btn danger" title="Delete" aria-label={`Delete ${c.name}`} onClick={() => setDeleting(c)}>
                            <Trash2 size={17} />
                          </button>
                        </Write>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {pg.pager}
            </div>
          </>
        )}
      </div>
      <Confirm
        open={!!deleting}
        title="Delete customer"
        message={deleting ? <>Are you sure you want to delete <b>{deleting.name}</b>? This cannot be undone. A customer that is used on quotations, orders, job cards, dispatches or other documents is not deleted — switch it off instead.</> : ''}
        confirmLabel="Delete"
        tone="danger"
        onConfirm={() => deleting && void remove(deleting)}
        onClose={() => setDeleting(null)}
      />
      {editing && (
        <CustomerModal
          customer={editing}
          onClose={() => setEditing(null)}
          onSaved={async (name, isNew, code) => {
            await refresh();
            toast({ kind: 'success', title: isNew ? 'Customer added' : 'Customer updated', message: code ? `${code} · ${name}` : name });
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

function CustomerModal({ customer, onClose, onSaved }: { customer: Customer; onClose: () => void; onSaved: (name: string, isNew: boolean, code?: string) => void | Promise<void> }) {
  const { toast, masters } = useStore();
  const [c, setC] = useState(customer);
  const [busy, setBusy] = useState(false);
  const isNew = customer.id === 0;
  const set = <K extends keyof Customer>(k: K, v: Customer[K]) => setC((x) => ({ ...x, [k]: v }));
  const gstOk = c.gstin.trim() === '' || /^[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][0-9A-Za-z]Z[0-9A-Za-z]$/.test(c.gstin.trim());
  // the code suggested for a new customer: left as it is, the database gives the lowest free number when saving (the same one,
  // unless somebody else added a customer meanwhile — then the next free one), so two people adding at once never clash
  const suggested = isNew ? customer.code : '';
  const code = c.code.trim();
  const taken = code !== '' && masters.customerList.some((x) => x.id !== c.id && x.code.trim().toLowerCase() === code.toLowerCase());
  const valid = c.name.trim() !== '' && gstOk && !taken;

  const submit = async () => {
    setBusy(true);
    try {
      const auto = isNew && (code === '' || code === suggested);
      await saveCustomer(isNew ? null : c.id, { ...c, name: c.name.trim(), code: auto ? '' : code });
      await onSaved(c.name.trim(), isNew, auto ? undefined : code);
    } catch (e) {
      toast({ kind: 'error', title: 'Could not save the customer', message: e instanceof Error ? e.message : String(e) });
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      icon={Users}
      title={isNew ? 'Add Customer' : 'Edit Customer'}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!valid || busy} onClick={() => void submit()}>{busy ? 'Saving…' : isNew ? 'Add Customer' : 'Save Changes'}</button>
        </>
      }
    >
      <div className="section-label">Customer</div>
      <div className="form-grid three">
        <Field label="Customer / company name" required><input className="input" value={c.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field>
        <Field label="Code" hint={isNew ? 'Next free code, filled in automatically (a deleted customer’s code is used again) — you can type your own' : 'Leave as it is, or type another code'} error={taken ? 'Another customer already has this code' : null}>
          <input className="input mono" value={c.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder={isNew ? suggested : ''} />
        </Field>
        <Field label="GSTIN" error={gstOk ? null : 'Not a valid GSTIN (15 characters)'}><input className="input mono" value={c.gstin} onChange={(e) => set('gstin', e.target.value.toUpperCase())} maxLength={15} /></Field>
      </div>
      <div className="section-label">Contact</div>
      <div className="form-grid three">
        <Field label="Contact person"><input className="input" value={c.contact} onChange={(e) => set('contact', e.target.value)} /></Field>
        <Field label="Phone"><input className="input" value={c.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="E-mail"><input className="input" type="email" value={c.email} onChange={(e) => set('email', e.target.value)} /></Field>
      </div>
      <div className="section-label">Address & terms</div>
      <div className="form-grid three">
        <Field label="Address" full><input className="input" value={c.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="City"><input className="input" value={c.city} onChange={(e) => set('city', e.target.value)} /></Field>
        <Field label="State"><input className="input" value={c.state} onChange={(e) => set('state', e.target.value)} /></Field>
        <Field label="Payment terms" hint="Filled into new quotations and orders"><input className="input" value={c.paymentTerms} onChange={(e) => set('paymentTerms', e.target.value)} placeholder="e.g. 30 days from invoice" /></Field>
      </div>
      <Field label="Notes"><textarea rows={2} value={c.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      {!isNew && (
        <Field label="Status" hint="A switched-off customer is not offered in the forms; their old documents stay">
          <select value={c.active ? 'on' : 'off'} onChange={(e) => set('active', e.target.value === 'on')}>
            <option value="on">Active</option>
            <option value="off">Switched off</option>
          </select>
        </Field>
      )}
    </Modal>
  );
}
