// A drop-down for a free-text field: the box shows the chosen text; clicking opens a list with its own search at the top.
// Pick a row, or type something new in the search and choose "Use …". Same look as the account picker.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Plus, Search as SearchIcon, X } from 'lucide-react';

export interface ComboOption {
  value: string;
  /** small grey line under the name (e.g. a product code) */
  sub?: string;
}

export function ComboBox({ value, onChange, options, placeholder, ariaLabel, footer, onAdd, addLabel }: { value: string; onChange: (v: string) => void; options: ComboOption[]; placeholder?: string; ariaLabel?: string; footer?: React.ReactNode; /** when given, the list ends with an "Add …" button that saves the typed name into the master list (this callback) and picks it */ onAdd?: (name: string) => void; addLabel?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const [box, setBox] = useState<{ left: number; top: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !pop.current?.contains(t)) setOpen(false); };
    // scrolling the page moves the list with its box (it is only dropped if the box itself scrolls out of view)
    const follow = (e: Event) => {
      if (e.target instanceof Node && (ref.current?.contains(e.target) || pop.current?.contains(e.target))) return;
      const r = ref.current?.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > window.innerHeight) return setOpen(false);
      const width = Math.min(Math.max(r.width, 300), 480);
      setBox({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: r.bottom + 6, width });
    };
    document.addEventListener('mousedown', down);
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      document.removeEventListener('mousedown', down);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open]);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = options.filter((o) => words.every((w) => `${o.value} ${o.sub ?? ''}`.toLowerCase().includes(w)));
  const typed = q.trim();
  const canUse = !!typed && !options.some((o) => o.value.toLowerCase() === typed.toLowerCase());
  const rows: ComboOption[] = [...shown, ...(canUse ? [{ value: typed, sub: 'new — use as typed' }] : [])];

  const toggle = () => {
    if (open) return setOpen(false);
    const r = ref.current?.getBoundingClientRect();
    if (r) {
      const width = Math.min(Math.max(r.width, 300), 480);
      setBox({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: r.bottom + 6, width });
    }
    setQ('');
    setHi(0);
    setOpen(true);
  };
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
  };
  const addNew = () => {
    if (!typed) return inputRef.current?.focus();
    onAdd?.(typed);
    pick(typed);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHi((h) => Math.min(h + 1, rows.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHi((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (rows[hi]) { if (onAdd && canUse && hi === rows.length - 1) onAdd(rows[hi].value); pick(rows[hi].value); }
    } else if (e.key === 'Escape') setOpen(false);
  };
  return (
    <div className="acct-pick" ref={ref}>
      <button type="button" className="input acct-pick-trigger" aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel ?? placeholder} onClick={toggle}>
        <span className={`nm ${value ? '' : 'muted'}`} style={{ whiteSpace: 'normal' }}>{value || placeholder}</span>
        {value && (
          <span className="clr" role="button" aria-label="Clear" onClick={(e) => { e.stopPropagation(); onChange(''); }}>
            <X size={13} />
          </span>
        )}
        <ChevronDown size={15} className="muted" />
      </button>
      {open && createPortal(
        <div className="acct-pick-pop combo-pop" ref={pop} style={box ? { position: 'fixed', left: box.left, top: box.top, width: box.width, right: 'auto' } : undefined}>
          <div className="acct-pick-search">
            <SearchIcon size={14} />
            <input ref={inputRef} autoFocus value={q} onChange={(e) => { setQ(e.target.value); setHi(0); }} onKeyDown={onKey} placeholder="Search or type a new one…" aria-label="Search" />
          </div>
          <div className="acct-pick-list" role="listbox">
            {rows.length === 0 ? (
              <div className="acct-pick-empty">Nothing matches</div>
            ) : (
              rows.map((o, i) => (
                <button key={o.value + (o.sub ?? '')} type="button" role="option" aria-selected={o.value === value} className={`acct-pick-row ${i === hi ? 'hl' : ''} ${o.value === value ? 'on' : ''}`} onMouseEnter={() => setHi(i)} onClick={() => { if (onAdd && canUse && i === rows.length - 1) onAdd(o.value); pick(o.value); }}>
                  {canUse && i === rows.length - 1 && <Plus size={14} />}
                  <span style={{ minWidth: 0, textAlign: 'left' }}>
                    <span className="tt" style={{ display: 'block', whiteSpace: 'normal' }}>{o.value}</span>
                    {o.sub && <span className="ss" style={{ display: 'block' }}>{o.sub}</span>}
                  </span>
                </button>
              ))
            )}
          </div>
          {onAdd && (
            <button type="button" className="acct-pick-add" onClick={addNew}>
              <Plus size={14} /> {typed && canUse ? `Add “${typed}” to the list` : addLabel ?? 'Add new'}
            </button>
          )}
          {footer}
        </div>,
        document.body,
      )}
    </div>
  );
}
