// Excel-like movement in the tables of entry rows: ↑ / ↓ in a box goes to the box right above / below it (same column), instead of changing the
// number. Works on every page, in every table that has input boxes in its rows (bags of a dispatch, items of a challan, readings, …).
// A box that uses the arrows for its own list (a type-ahead / drop-down suggestion) keeps them.

const own = (el: HTMLInputElement) => el.hasAttribute('list') || el.getAttribute('role') === 'combobox' || el.hasAttribute('aria-autocomplete') || el.readOnly || el.disabled;

const BOX = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]):not([type="date"]):not([type="time"]):not([type="datetime-local"]), select, button.acct-pick-trigger';
const kinds = (el: HTMLElement) => el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el.classList.contains('acct-pick-trigger');
function boxesOf(cell: HTMLElement): HTMLInputElement[] {
  return [...cell.querySelectorAll<HTMLInputElement>(BOX)].filter((b) => b.offsetParent !== null);
}

/** accounting forms: ↑ / ↓ move from one field to the next / previous field of the form (header boxes, pickers, drop-downs) */
function formStep(input: HTMLElement, down: boolean): boolean {
  if (!/account-vouchers|accounting-report/.test(window.location.hash)) return false;
  const root = input.closest('.card, form') ?? document.body;
  const all = [...root.querySelectorAll<HTMLElement>(BOX)].filter((b) => b.offsetParent !== null && !(b as HTMLInputElement).disabled && !(b as HTMLInputElement).readOnly && !(b instanceof HTMLInputElement && own(b) && b.getAttribute('role') === 'combobox'));
  const at = all.indexOf(input);
  const next = all[at + (down ? 1 : -1)];
  if (at < 0 || !next) return false;
  next.focus();
  (next as HTMLInputElement).select?.();
  return true;
}

export function enableGridNav() {
  document.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const input = e.target as HTMLElement | null;
    if (!input || !kinds(input) || (input instanceof HTMLInputElement && own(input))) return;
    if (input instanceof HTMLInputElement && (input.type === 'date' || input.type === 'time' || input.type === 'datetime-local' || input.type === 'checkbox' || input.type === 'radio')) return;
    const cell = input.closest('td');
    const row = cell?.parentElement;
    if (!cell || !row || row.parentElement?.tagName !== 'TBODY') {
      if (formStep(input, e.key === 'ArrowDown')) e.preventDefault();
      return;
    }
    const col = [...row.children].indexOf(cell);
    const inCell = boxesOf(cell);
    const nth = inCell.indexOf(input as HTMLInputElement);
    // the nearest row above / below that has a box in the same column
    let sib = (e.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling) as HTMLElement | null;
    while (sib) {
      const target = sib.children[col] as HTMLElement | undefined;
      const boxes = target ? boxesOf(target) : [];
      const box = boxes[Math.min(nth, boxes.length - 1)];
      if (box && !(box instanceof HTMLInputElement && own(box))) {
        e.preventDefault();
        box.focus();
        box.select?.();
        return;
      }
      sib = (e.key === 'ArrowDown' ? sib.nextElementSibling : sib.previousElementSibling) as HTMLElement | null;
    }
    // at the first / last row: the arrow does nothing (it would otherwise change the number)
    if (input instanceof HTMLInputElement && input.type === 'number') e.preventDefault();
  });
}

// Enter works like Tab: in an entry box, Enter moves to the next field (Shift+Enter to the previous one). The last field passes on to the next
// button (Save), exactly where Tab would go. Search / suggestion boxes, text areas, buttons, and boxes inside a <form> keep their own Enter.
const TABBABLE = 'input:not([type="hidden"]), select, textarea, button, a[href], [tabindex]';
const SKIP_TYPES = ['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'search', 'range', 'color'];

export function enableEnterNav() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    const el = e.target as HTMLElement | null;
    if (!(el instanceof HTMLInputElement) || SKIP_TYPES.includes(el.type) || own(el) || el.closest('form, .top-search, .dd-menu')) return;
    const root = el.closest<HTMLElement>('[role="dialog"], .modal') ?? document.body;
    const all = [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter((x) => {
      if (x.offsetParent === null || x.getAttribute('tabindex') === '-1') return false;
      if ((x as HTMLInputElement).disabled || (x as HTMLInputElement).readOnly) return false;
      if (x instanceof HTMLInputElement && SKIP_TYPES.includes(x.type) && x.type !== 'checkbox') return false;
      return true;
    });
    const at = all.indexOf(el);
    const next = all[at + (e.shiftKey ? -1 : 1)];
    if (at < 0 || !next) return;
    e.preventDefault();
    next.focus();
    (next as HTMLInputElement).select?.();
  });
}
