/** Local calendar date as YYYY-MM-DD. */
export function localDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function dayRange(date: string): { from: Date; to: Date } {
  const [y, m, d] = date.split('-').map(Number);
  const from = new Date(y, m - 1, d);
  const to = new Date(y, m - 1, d + 1);
  return { from, to };
}

export function addDays(date: string, n: number): string {
  const { from } = dayRange(date);
  from.setDate(from.getDate() + n);
  return localDate(from);
}

/** Value for <input type="datetime-local"> in local time. */
export function toLocalInput(d: Date | string = new Date()): string {
  const x = new Date(d);
  const off = x.getTimezoneOffset();
  return new Date(x.getTime() - off * 60000).toISOString().slice(0, 16);
}
export function fromLocalInput(v: string): string {
  return new Date(v).toISOString();
}

export function formatTime(d: string | Date): string {
  return new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatDayTitle(date: string): string {
  const today = localDate();
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  return dayRange(date).from.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
}

export function hoursAgo(d: string | Date, from: Date = new Date()): string {
  const h = (from.getTime() - new Date(d).getTime()) / 36e5;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min ago`;
  return `${Math.round(h)} h ago`;
}

/** "Dec 6, 2026" from a YYYY-MM-DD (or ISO) date, without time zone shifts. */
export function formatDate(date: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }): string {
  return dayRange(date.slice(0, 10)).from.toLocaleDateString([], opts);
}

/** Default time for a new entry: now, or the same clock time on another day when logging for a past date. */
export function defaultEntryTime(date?: string | null): string {
  const now = new Date();
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date === localDate()) return toLocalInput(now);
  const { from } = dayRange(date);
  from.setHours(now.getHours(), now.getMinutes());
  return toLocalInput(from);
}
