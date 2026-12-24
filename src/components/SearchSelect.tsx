// A drop-down you can type into: click it (or the arrow) to see the whole list, or type a few letters to see only the names that
// match. Arrow keys + Enter pick one, Escape closes and keeps the choice. Looks like the Checked By picker (.person-select).
import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, X } from 'lucide-react';

export interface SearchOption {
  value: string;
  label: string;
  /** extra text the search also looks in (e.g. a customer code) but that is not shown */
  search?: string;
  /** small grey text on the right (e.g. "3 items") */
  sub?: string;
  /** a heading shown above the first option of each group (options come already sorted by group) */
  group?: string;
}

export function SearchSelect({
  value,
  onChange,
  options,
  placeholder = 'Type to search…',
  emptyLabel,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SearchOption[];
  placeholder?: string;
  /** a first row that clears the choice (value ''), e.g. "— All customers —" */
  emptyLabel?: string;
  ariaLabel?: string;
}) {
  const [q, setQ] = useState('');
  const [typing, setTyping] = useState(false);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setTyping(false);
    setQ('');
  };
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [open]);

  const needle = typing ? q.trim().toLowerCase() : '';
  // every word typed must be in the name (any order): "cap eng" finds CAPITAL ENGINEERING
  const words = needle.split(/\s+/).filter(Boolean);
  const shown = options.filter((o) => words.every((w) => `${o.label} ${o.search ?? ''} ${o.sub ?? ''}`.toLowerCase().includes(w)));
  const rows: SearchOption[] = [...(emptyLabel && !needle ? [{ value: '', label: emptyLabel }] : []), ...shown];
  const current = options.find((o) => o.value === value);

  // the highlighted row stays in view while moving with the arrow keys
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('.person-row.on')?.scrollIntoView({ block: 'nearest' });
  }, [hi, open]);

  const openList = () => {
    setOpen(true);
    // start on the current choice
    const at = rows.findIndex((r) => r.value === value);
    setHi(at < 0 ? 0 : at);
  };
  const pick = (v: string) => {
    onChange(v);
    close();
    input.current?.blur();
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) return openList();
      setHi((h) => Math.min(h + 1, Math.max(rows.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHi((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault(); // never submits the form
      if (open && rows[hi]) pick(rows[hi].value);
    } else if (e.key === 'Escape') {
      close();
    } else if (e.key === 'Tab') {
      close();
    }
  };

  return (
    <div className="person-select search-select" ref={ref}>
      <div className="input search-select-box" onClick={() => { if (!open) openList(); input.current?.focus(); }}>
        <input
          ref={input}
          value={typing ? q : current?.label ?? (value || '')}
          placeholder={typing ? (current?.label ?? placeholder) : emptyLabel ?? placeholder}
          onChange={(e) => {
            setTyping(true);
            setQ(e.target.value);
            setOpen(true);
            setHi(0);
          }}
          onFocus={(e) => {
            if (!open) openList();
            e.target.select();
          }}
          onKeyDown={onKey}
          aria-label={ariaLabel ?? placeholder}
          role="combobox"
          aria-expanded={open}
          autoComplete="off"
        />
        {value && !open && (
          <button type="button" className="search-select-clear" aria-label="Clear" title="Clear" onClick={(e) => { e.stopPropagation(); onChange(''); }}>
            <X size={14} />
          </button>
        )}
        <ChevronDown size={16} className="search-select-arrow" />
      </div>
      {open && (
        <div className="person-list" role="listbox" ref={list}>
          {rows.length === 0 ? (
            <div className="person-row muted" style={{ cursor: 'default' }}>
              No name matches “{q.trim()}”
            </div>
          ) : (
            rows.map((o, i) => (
              <Fragment key={o.value || '__empty__'}>
              {o.group && o.group !== rows[i - 1]?.group && <div className="search-select-group">{o.group}</div>}
              <button
                type="button"
                role="option"
                aria-selected={o.value === value}
                className={`person-row ${i === hi ? 'on' : ''} ${o.value === value ? 'picked' : ''}`}
                onMouseEnter={() => setHi(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o.value)}
              >
                <span className="person-name">{o.label}</span>
                {o.sub && <span className="text-xs muted">{o.sub}</span>}
              </button>
              </Fragment>
            ))
          )}
        </div>
      )}
    </div>
  );
}
