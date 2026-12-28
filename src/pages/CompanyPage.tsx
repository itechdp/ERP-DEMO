import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import { dbMessage, supabase } from '../db/client';
import { Field, PageHeader } from '../components/ui';
import { useStore } from '../store/StoreContext';
import { DEFAULT_COMPANY, DEFAULT_TERMS, TERM_DOCS, getCompany, setCompany, type CompanyLine, type CompanyTerm, type TermDoc } from '../export/company';

/** read the company profile into the printouts (called with the rest of the data; the defaults stay if migration 127 is not run yet) */
export async function loadCompany() {
  const { data } = await supabase.from('company_profile').select('*').eq('id', 1).maybeSingle();
  if (!data) return;
  const lines = Array.isArray(data.lines) ? (data.lines as Record<string, unknown>[]).map((l) => ({ label: String(l.label ?? ''), value: String(l.value ?? '') })) : [];
  const keys = TERM_DOCS.map((d) => d.key) as string[];
  const terms: CompanyTerm[] = Array.isArray(data.terms)
    ? (data.terms as Record<string, unknown>[]).map((t) => ({ text: String(t.text ?? ''), docs: (Array.isArray(t.docs) ? t.docs : []).filter((k) => keys.includes(String(k))) as TermDoc[] }))
    : DEFAULT_TERMS; // migration 129 not run yet
  const billIds: CompanyLine[] = Array.isArray(data.bill_ids) ? (data.bill_ids as Record<string, unknown>[]).map((l) => ({ label: String(l.label ?? ''), value: String(l.value ?? '') })) : [];
  setCompany({ name: String(data.name || DEFAULT_COMPANY.name), lines, terms, billIds });
}

/** Settings → Company Profile: the name and lines printed under the logo on every accounting PDF. Director / Plant Head only. */
export function CompanyPage() {
  const { toast } = useStore();
  const [name, setName] = useState(getCompany().name);
  const [lines, setLines] = useState<CompanyLine[]>(getCompany().lines);
  const [terms, setTerms] = useState<CompanyTerm[]>(getCompany().terms);
  const [billIds, setBillIds] = useState<CompanyLine[]>(getCompany().billIds ?? []);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void loadCompany().then(() => {
      setName(getCompany().name);
      setLines(getCompany().lines);
      setTerms(getCompany().terms);
      setBillIds(getCompany().billIds ?? []);
    });
  }, []);
  const setTerm = (i: number, patch: Partial<CompanyTerm>) => setTerms((ts) => ts.map((t, k) => (k === i ? { ...t, ...patch } : t)));
  const toggleDoc = (i: number, d: TermDoc) => setTerms((ts) => ts.map((t, k) => (k === i ? { ...t, docs: t.docs.includes(d) ? t.docs.filter((x) => x !== d) : [...t.docs, d] } : t)));
  const moveTerm = (i: number, by: -1 | 1) =>
    setTerms((ts) => {
      const j = i + by;
      if (j < 0 || j >= ts.length) return ts;
      const c = [...ts];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
  const set = (i: number, patch: Partial<CompanyLine>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const save = async () => {
    setBusy(true);
    try {
      const clean = lines.map((l) => ({ label: l.label.trim(), value: l.value.trim() })).filter((l) => l.value || l.label);
      const cleanTerms = terms.map((t) => ({ text: t.text.trim(), docs: t.docs })).filter((t) => t.text);
      const cleanIds = billIds.map((l) => ({ label: l.label.trim(), value: l.value.trim() })).filter((l) => l.value);
      const { error } = await supabase.rpc('save_company_profile', { p_name: name, p_lines: clean, p_terms: cleanTerms, p_bill_ids: cleanIds });
      if (error) throw error;
      setCompany({ name: name.trim(), lines: clean, terms: cleanTerms, billIds: cleanIds });
      setBillIds(cleanIds);
      setLines(clean);
      setTerms(cleanTerms);
      toast({ kind: 'success', title: 'Company profile saved', message: 'It is printed on every accounting PDF.' });
    } catch (e) {
      toast({ kind: 'error', title: 'Could not save', message: dbMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const shown = lines.filter((l) => l.value.trim()).map((l) => (l.label.trim() ? `${l.label.trim()}: ${l.value.trim()}` : l.value.trim()));
  return (
    <>
      <PageHeader eyebrow="Settings" title="Company Profile" subtitle="Printed under the logo at the top of every accounting PDF. Add, change or delete any line." />
      <div className="card">
        <div className="card-body form-page">
          <div className="acct-stack">
            <Field label="Company Name" required>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div>
              <div className="acct-panel-h" style={{ justifyContent: 'space-between' }}>
                <span>Lines</span>
                <button type="button" className="btn btn-sm" onClick={() => setLines((ls) => [...ls, { label: '', value: '' }])}>
                  <Plus size={14} /> Add line
                </button>
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                {lines.length === 0 && <div className="muted text-xs">No lines — only the company name is printed.</div>}
                {lines.map((l, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '180px minmax(0, 1fr) 40px', gap: 10, alignItems: 'center' }}>
                    <input className="input" placeholder="Label (e.g. GSTIN) — optional" value={l.label} onChange={(e) => set(i, { label: e.target.value })} aria-label="Label" />
                    <input className="input" placeholder={l.label ? l.label : 'Address, phone, anything…'} value={l.value} onChange={(e) => set(i, { value: e.target.value })} aria-label="Value" />
                    <button type="button" className="icon-btn danger" title="Delete line" onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="acct-panel-h" style={{ justifyContent: 'space-between' }}>
                <span>Terms &amp; Condition</span>
                <button type="button" className="btn btn-sm" onClick={() => setTerms((ts) => [...ts, { text: '', docs: [] }])}>
                  <Plus size={14} /> Add term
                </button>
              </div>
              <div className="muted text-xs" style={{ marginBottom: 8 }}>Printed in this order. Tick the PDFs each line belongs to — different documents can have different terms.</div>
              <div style={{ display: 'grid', gap: 10 }}>
                {terms.length === 0 && <div className="muted text-xs">No terms — none are printed.</div>}
                {terms.map((t, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '58px minmax(0, 1fr) 40px', gap: 10, alignItems: 'start', border: '1px solid var(--border)', borderRadius: 12, padding: 10 }}>
                    <div style={{ display: 'grid', gap: 4 }}>
                      <button type="button" className="icon-btn" title="Move up" disabled={i === 0} onClick={() => moveTerm(i, -1)}><ArrowUp size={15} /></button>
                      <button type="button" className="icon-btn" title="Move down" disabled={i === terms.length - 1} onClick={() => moveTerm(i, 1)}><ArrowDown size={15} /></button>
                    </div>
                    <div style={{ display: 'grid', gap: 8 }}>
                      <input className="input" placeholder="Term, e.g. Subject to Rajkot jurisdiction only." value={t.text} onChange={(e) => setTerm(i, { text: e.target.value })} aria-label={`Term ${i + 1}`} />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
                        {TERM_DOCS.map((d) => (
                          <label key={d.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                            <input type="checkbox" checked={t.docs.includes(d.key)} onChange={() => toggleDoc(i, d.key)} /> {d.label}
                          </label>
                        ))}
                      </div>
                    </div>
                    <button type="button" className="icon-btn danger" title="Delete term" onClick={() => setTerms((ts) => ts.filter((_, k) => k !== i))}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="acct-panel-h" style={{ justifyContent: 'space-between' }}>
                <span>Bill details</span>
                <button type="button" className="btn btn-sm" onClick={() => setBillIds((ls) => [...ls, { label: '', value: '' }])}>
                  <Plus size={14} /> Add detail
                </button>
              </div>
              <div className="muted text-xs" style={{ marginBottom: 8 }}>Printed bottom-left of the Sales Bill (in place of “Customer Signature”) — for example the company's GSTIN, PAN and MSME numbers.</div>
              <div style={{ display: 'grid', gap: 10 }}>
                {billIds.length === 0 && <div className="muted text-xs">None — the Sales Bill shows “Customer Signature” there.</div>}
                {billIds.map((l, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '220px minmax(0, 1fr) 40px', gap: 10, alignItems: 'center' }}>
                    <input className="input" placeholder="Label, e.g. Company's PAN No." value={l.label} onChange={(e) => setBillIds((ls) => ls.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} aria-label="Label" />
                    <input className="input" placeholder="Value" value={l.value} onChange={(e) => setBillIds((ls) => ls.map((x, k) => (k === i ? { ...x, value: e.target.value } : x)))} aria-label="Value" />
                    <button type="button" className="icon-btn danger" title="Delete" onClick={() => setBillIds((ls) => ls.filter((_, k) => k !== i))}><Trash2 size={15} /></button>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="acct-panel-h">How it prints</div>
              <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 16, display: 'flex', alignItems: 'center', gap: 16 }}>
                <img src="/everest-logo.png" alt="" style={{ height: 56 }} />
                <div style={{ flex: 1, textAlign: 'center', lineHeight: 1.5 }}>
                  <div style={{ fontSize: 20, fontWeight: 800 }}>{name || '—'}</div>
                  {shown.map((t, i) => <div key={i} style={{ fontSize: 12 }}>{t}</div>)}
                </div>
                <div style={{ width: 56 }} />
              </div>
            </div>
            <div>
              <button className="btn btn-primary" disabled={busy || !name.trim()} onClick={() => void save()}>
                <Save size={15} /> Save
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
