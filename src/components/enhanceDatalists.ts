// A box with suggestions (<input list="…"> + <datalist>) would open the BROWSER's own list: it follows the computer's theme (black on a dark
// Windows), cannot be styled and jumps to the side of the box when there is no room. This draws the app's drop-down (.dd-menu) instead, for every
// such box on every page, present and future — pages keep writing the normal <input list> and <datalist>. Typing anything new is still allowed.
// Not used on touch screens (the phone shows suggestions above its keyboard), or for <input data-native>.

let started = false;
let menu: HTMLDivElement | null = null;
let owner: HTMLInputElement | null = null;
let active = -1;

const coarse = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;
const TEXT_TYPES = ['text', 'search', 'number', ''];

/** takes the list away from the browser (it is remembered in data-list); also stops the browser's list of earlier typed values */
function claim(el: EventTarget | null): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement) || coarse() || el.hasAttribute('data-native')) return false;
  if (!el.hasAttribute('autocomplete') && TEXT_TYPES.includes(el.getAttribute('type') ?? '')) el.setAttribute('autocomplete', 'off');
  const list = el.getAttribute('list');
  if (list) {
    el.dataset.list = list;
    el.removeAttribute('list');
    el.setAttribute('aria-autocomplete', 'list'); // the arrow keys belong to this box (see gridNav.ts)
  }
  return !!el.dataset.list && !el.disabled && !el.readOnly;
}

function close() {
  menu?.remove();
  menu = null;
  owner = null;
  active = -1;
}

function choose(input: HTMLInputElement, value: string) {
  // through the native setter, so React notices the change
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  close();
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  close(); // the input event above would open it again
}

/** `all`: every suggestion (opened by click / ↓); otherwise only those containing what is typed */
function open(input: HTMLInputElement, all: boolean) {
  const data = document.getElementById(input.dataset.list!);
  const values = [...new Set([...(data?.querySelectorAll('option') ?? [])].map((o) => o.value).filter(Boolean))];
  const typed = input.value.trim().toLowerCase();
  const words = all || values.some((v) => v.toLowerCase() === typed) ? [] : typed.split(/\s+/).filter(Boolean);
  const shown = values.filter((v) => words.every((w) => v.toLowerCase().includes(w)));
  close();
  if (!shown.length) return;
  const m = document.createElement('div');
  m.className = 'dd-menu';
  m.setAttribute('role', 'listbox');
  for (const v of shown) {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.className = 'dd-item' + (v.toLowerCase() === typed ? ' on' : '');
    b.setAttribute('role', 'option');
    b.textContent = v;
    b.addEventListener('click', () => choose(input, v));
    m.appendChild(b);
  }
  m.addEventListener('mousedown', (e) => e.preventDefault()); // the box keeps the focus
  document.body.appendChild(m);
  menu = m;
  owner = input;
  // always under the box (or above it), never to the side
  const r = input.getBoundingClientRect();
  m.style.minWidth = `${Math.max(r.width, 160)}px`;
  m.style.maxWidth = `${window.innerWidth - 16}px`;
  const below = window.innerHeight - r.bottom - 12;
  const up = below < Math.min(m.offsetHeight, 220) && r.top > below;
  m.style.maxHeight = `${Math.max(100, Math.min(320, up ? r.top - 12 : below))}px`;
  m.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 8))}px`;
  m.style.top = up ? `${r.top - m.offsetHeight - 6}px` : `${r.bottom + 6}px`;
}

function highlight(to: number) {
  const items = [...menu!.querySelectorAll<HTMLElement>('.dd-item')];
  active = (to + items.length) % items.length;
  items.forEach((x, i) => {
    x.classList.toggle('on', i === active);
    x.setAttribute('aria-selected', String(i === active));
  });
  items[active].scrollIntoView({ block: 'nearest' });
}

export function enhanceDatalists() {
  if (started || typeof document === 'undefined') return;
  started = true;

  document.addEventListener('focusin', (e) => void claim(e.target), true);
  document.addEventListener('focusout', (e) => e.target === owner && close(), true);
  document.addEventListener(
    'mousedown',
    (e) => {
      const t = e.target;
      if (menu && t instanceof Node && menu.contains(t)) return;
      if (e.button === 0 && claim(t)) return owner === t ? close() : open(t, true);
      close();
    },
    true,
  );
  document.addEventListener('input', (e) => e.isTrusted && claim(e.target) && open(e.target, false), true);
  document.addEventListener(
    'keydown',
    (e) => {
      const t = e.target;
      if (!claim(t) || e.altKey || e.ctrlKey || e.metaKey) return;
      const mine = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        mine();
        if (menu) highlight(active < 0 && e.key === 'ArrowUp' ? -1 : active + (e.key === 'ArrowDown' ? 1 : -1));
        else open(t, true);
      } else if (menu && e.key === 'Escape') {
        mine();
        close();
      } else if (menu && e.key === 'Enter' && active >= 0) {
        mine();
        choose(t, menu.querySelectorAll('.dd-item')[active].textContent ?? '');
      } else if (e.key === 'Tab' || e.key === 'Enter') close();
    },
    true,
  );
  window.addEventListener('resize', close);
  // a scroll of the page moves the box away from the list; scrolling inside the list itself is fine
  document.addEventListener('scroll', (e) => !(menu && e.target instanceof Node && menu.contains(e.target)) && close(), true);
}
