import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BellRing, CalendarClock, Check } from 'lucide-react';
import { useAccess } from '../auth/access';
import { dateLong, dueEvents, isoOf, time12, type CalEvent } from './logic';
import { currentUserId, fetchEvents } from './service';

/** the Calendar tells the reminders when an event was added or deleted, so a new one is known at once (not up to a minute later) */
export const CALENDAR_CHANGED = 'forgeflow:calendar-changed';
export const calendarChanged = () => window.dispatchEvent(new Event(CALENDAR_CHANGED));

// acknowledged ("OK" clicked) events, kept per person on this device
const OLD_KEY = 'forgeflow.calendar.reminded';
const keyOf = (uid: string) => `forgeflow.calendar.ack.${uid || 'anon'}`;
function loadAck(uid: string): Set<number> {
  try {
    const raw = localStorage.getItem(keyOf(uid)) ?? localStorage.getItem(OLD_KEY) ?? '[]'; // reminders shown before this version count as seen
    const v = JSON.parse(raw);
    return new Set(Array.isArray(v) ? v : []);
  } catch {
    return new Set();
  }
}
function saveAck(uid: string, s: Set<number>) {
  try {
    localStorage.setItem(keyOf(uid), JSON.stringify([...s].slice(-500)));
  } catch {
    /* storage blocked: the reminder may show again after a reload */
  }
}

/**
 * Pop-up reminder at the time of a meeting or task, mounted once for the whole app so it appears on any page.
 * It STAYS on screen until "OK" is clicked: no close button, a click outside or Escape does not close it, and a reload shows it again.
 * Only "OK" marks the event as acknowledged. Events from earlier today that were never acknowledged (the app was closed) show at sign-in.
 */
export function CalendarReminders() {
  const { role } = useAccess();
  const [uid, setUid] = useState<string | null>(null);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [popup, setPopup] = useState<CalEvent[]>([]);
  const ack = useRef<Set<number>>(new Set());
  const okBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void currentUserId().then((id) => {
      ack.current = loadAck(id);
      setUid(id);
    });
  }, [role]);

  const load = useCallback(async () => {
    try {
      const t = new Date();
      const y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1); // yesterday too: a late-night event can be due just after midnight
      setEvents(await fetchEvents(role, isoOf(y), isoOf(t)));
    } catch {
      /* no calendar table yet, or offline: simply no reminders */
    }
  }, [role]);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 60_000);
    const onFocus = () => document.visibilityState !== 'hidden' && void load();
    window.addEventListener('focus', onFocus);
    window.addEventListener(CALENDAR_CHANGED, load);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(CALENDAR_CHANGED, load);
    };
  }, [load]);

  // checked every second, so the pop-up comes at the scheduled minute itself
  useEffect(() => {
    if (uid === null) return;
    const check = () => {
      const due = dueEvents(events, new Date(), ack.current);
      setPopup((cur) => {
        // an event deleted meanwhile leaves the pop-up; new ones are added under the others
        const still = cur.filter((c) => events.some((e) => e.id === c.id));
        const add = due.filter((e) => !still.some((c) => c.id === e.id));
        return add.length || still.length !== cur.length ? [...still, ...add] : cur;
      });
    };
    check();
    const t = window.setInterval(check, 1000);
    return () => window.clearInterval(t);
  }, [events, uid]);

  const open = popup.length > 0;
  // the OK button gets the focus, so Enter / Space acknowledges; the browser tab title says there is a reminder
  useEffect(() => {
    if (!open) return;
    okBtn.current?.focus();
    const title = document.title;
    document.title = `🔔 Reminder — ${popup[0].title}`;
    return () => {
      document.title = title;
    };
  }, [open, popup]);

  const acknowledge = () => {
    popup.forEach((e) => ack.current.add(e.id));
    saveAck(uid ?? '', ack.current);
    setPopup([]);
  };

  if (!open) return null;
  return createPortal(
    <div className="rem-overlay" role="alertdialog" aria-modal="true" aria-labelledby="rem-title" onKeyDown={(e) => e.key === 'Escape' && e.stopPropagation()}>
      <div className="rem-card">
        <div className="rem-head">
          <span className="rem-bell">
            <BellRing size={26} />
          </span>
          <div>
            <div className="rem-eyebrow">Calendar reminder</div>
            <h2 id="rem-title">{popup.length > 1 ? `${popup.length} reminders` : 'It is time'}</h2>
          </div>
        </div>
        <ul className="rem-list">
          {popup.map((e) => (
            <li key={e.id}>
              <div className="rem-title">{e.title}</div>
              <div className="rem-meta">
                <span className={`chip cal-kind ${e.kind}`}>{e.kind === 'task' ? 'Task' : 'Meeting'}</span>
                <span className="rem-when">
                  <CalendarClock size={15} /> {dateLong(e.date)} · {time12(e.time)}
                </span>
              </div>
            </li>
          ))}
        </ul>
        <div className="rem-foot">
          <span className="muted text-sm">Stays on screen until you click OK.</span>
          <button ref={okBtn} className="btn btn-primary rem-ok" onClick={acknowledge}>
            <Check size={16} /> OK{popup.length > 1 ? ` — all ${popup.length}` : ''}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
