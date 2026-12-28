// Charge Types master: the other charges (freight, packing …) offered on Sales / Purchase Bills.
import { useState } from 'react';
import { ArrowLeft, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useAccess } from '../../auth/access';
import { Confirm, Empty, PageHeader, go } from '../../components/ui';
import { useStore } from '../../store/StoreContext';
import { DEFAULT_CHARGES, deleteChargeType, saveChargeType, useChargeTypes, type ChargeType } from '../service';
import { av } from '../components';

export function ChargeTypesPage() {
  const { types: reasons, loading, error, reload } = useChargeTypes();
  const { canWrite } = useAccess();
  const { toast } = useStore();
  const write = canWrite('account_vouchers');
  const [name, setName] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [del, setDel] = useState<ChargeType | null>(null);
  const fail = (title: string) => (e: unknown) => toast({ kind: 'error', title, message: e instanceof Error ? e.message : String(e) });
  const add = () => saveChargeType(null, name, true).then(() => { setName(''); void reload(); }).catch(fail('Could not add the charge type'));
  const rename = (r: ChargeType) => saveChargeType(r.id, editName, r.active).then(() => { setEditId(null); void reload(); }).catch(fail('Could not save the charge type'));
  return (
    <>
      <PageHeader
        eyebrow="Accounting · Sales / Purchase Bill"
        title="Charge Types"
        subtitle="The other charges offered on Sales and Purchase Bills (freight, packing …). Add, rename or switch them off here."
        actions={<button className="btn" onClick={() => go(av())}><ArrowLeft size={15} /> Vouchers</button>}
      />
      <div className="card">
        {write && (
          <div className="card-head">
            <div className="table-search-row" style={{ display: 'flex', gap: 8 }}>
              <input className="input" placeholder="New charge type…" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && void add()} />
              <button className="btn btn-primary" disabled={!name.trim()} onClick={() => void add()}><Plus size={15} /> Add Charge Type</button>
            </div>
          </div>
        )}
        {loading ? (
          <div className="card-center-msg">Loading charge types…</div>
        ) : error ? (
          <Empty title="Not available" text={`${error} — run migration 130_bill_other_charges.sql first.`} action={<button className="btn" onClick={() => void reload()}>Try again</button>} />
        ) : reasons.length === 0 ? (
          <Empty title="No charge types yet" text={`Until you add some, the forms offer: ${DEFAULT_CHARGES.join(', ')}.`} />
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Charge Type</th><th>Status</th>{write && <th className="act">Actions</th>}</tr></thead>
              <tbody>
                {reasons.map((r) => (
                  <tr key={r.id}>
                    <td className="strong">
                      {editId === r.id ? <input className="input" autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void rename(r); if (e.key === 'Escape') setEditId(null); }} /> : r.name}
                    </td>
                    <td>
                      <span className={`badge ${r.active ? 'b-green' : 'b-neutral'}`}>{r.active ? 'Active' : 'Off'}</span>
                    </td>
                    {write && (
                      <td className="act">
                        <div className="icon-actions">
                          {editId === r.id ? (
                            <button className="icon-btn" title="Save" onClick={() => void rename(r)}><Save size={16} /></button>
                          ) : (
                            <button className="icon-btn" title="Rename" onClick={() => { setEditId(r.id); setEditName(r.name); }}><Pencil size={16} /></button>
                          )}
                          <button className="btn btn-sm" onClick={() => saveChargeType(r.id, r.name, !r.active).then(() => reload()).catch(fail('Could not change the status'))}>{r.active ? 'Turn off' : 'Turn on'}</button>
                          <button className="icon-btn danger" title="Delete" onClick={() => setDel(r)}><Trash2 size={16} /></button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Confirm
        open={!!del}
        title={`Delete charge type "${del?.name ?? ''}"?`}
        message="Bills already saved keep the charge they were given."
        confirmLabel="Delete"
        tone="danger"
        onClose={() => setDel(null)}
        onConfirm={() => { const r = del!; deleteChargeType(r.id).then(() => { toast({ kind: 'success', title: `${r.name} deleted` }); void reload(); }).catch(fail('Could not delete')); }}
      />
    </>
  );
}
