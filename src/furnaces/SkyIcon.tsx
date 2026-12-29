// Furnace times in 12-hour form with the sky of that hour: an animated sun for the day (6 AM – 6 PM), a moon for the night.
import { Moon, Sun } from 'lucide-react';
import { fmtDateTimeShort, fmtTime, isDayTime } from './service';

export function SkyIcon({ at, size = 14 }: { at: string | number; size?: number }) {
  const day = isDayTime(at);
  const Icon = day ? Sun : Moon;
  return (
    <span className={`sky ${day ? 'sky-day' : 'sky-night'}`} role="img" aria-label={day ? 'Day' : 'Night'} title={day ? 'Day (6 AM – 6 PM)' : 'Night (6 PM – 6 AM)'}>
      <Icon size={size} />
    </span>
  );
}

/** a time (or date and time) with its sun / moon in front */
export function SkyTime({ at, date = false, bold = false }: { at: string | number; date?: boolean; bold?: boolean }) {
  const text = date ? fmtDateTimeShort(at) : fmtTime(at);
  return (
    <span className="sky-time">
      <SkyIcon at={at} />
      {bold ? <b>{text}</b> : text}
    </span>
  );
}
