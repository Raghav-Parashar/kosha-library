// Calendar maths on local dates ("YYYY-MM-DD") in the library's time zone. Pure; no database.

/** A calendar date in the library's zone, formatted `YYYY-MM-DD`. */
export type LocalDate = string;

export interface Calendar {
  timeZone: string;
  /** Days the library is closed. */
  closed: ReadonlySet<LocalDate>;
}

const DAY_MS = 86_400_000;
const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

function wallClock(instant: Date, timeZone: string) {
  const parts: Record<string, number> = {};
  for (const p of formatter(timeZone).formatToParts(instant)) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return parts as {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
  };
}

function parse(date: LocalDate): [number, number, number] {
  if (!LOCAL_DATE.test(date)) throw new RangeError(`Not a local date: ${date}`);
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return [y, m, d];
}

export function isLocalDate(value: string): boolean {
  if (!LOCAL_DATE.test(value)) return false;
  const [y, m, d] = parse(value);
  const t = new Date(Date.UTC(y, m - 1, d));
  return (
    t.getUTCFullYear() === y &&
    t.getUTCMonth() === m - 1 &&
    t.getUTCDate() === d
  );
}

/** The calendar date of `instant` in `timeZone`. */
export function localDate(instant: Date, timeZone: string): LocalDate {
  const w = wallClock(instant, timeZone);
  return `${w.year}-${String(w.month).padStart(2, "0")}-${String(w.day).padStart(2, "0")}`;
}

export function addDays(date: LocalDate, days: number): LocalDate {
  const [y, m, d] = parse(date);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  const [y1, m1, d1] = parse(from);
  const [y2, m2, d2] = parse(to);
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY_MS,
  );
}

/** Minutes the zone is ahead of UTC at `instant`. */
function offsetMinutes(instant: Date, timeZone: string): number {
  const w = wallClock(instant, timeZone);
  const asUtc = Date.UTC(
    w.year,
    w.month - 1,
    w.day,
    w.hour,
    w.minute,
    w.second,
  );
  return Math.round(
    (asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000,
  );
}

function atWallTime(
  date: LocalDate,
  timeZone: string,
  h: number,
  min: number,
  s: number,
  ms: number,
): Date {
  const [y, m, d] = parse(date);
  const guess = Date.UTC(y, m - 1, d, h, min, s, ms);
  let t = guess - offsetMinutes(new Date(guess), timeZone) * 60_000;
  // Re-check once in case the offset differs at the corrected instant (DST edges).
  t = guess - offsetMinutes(new Date(t), timeZone) * 60_000;
  return new Date(t);
}

/** The last millisecond of `date` in `timeZone`: when something "due on" that date falls due. */
export function endOfLocalDay(date: LocalDate, timeZone: string): Date {
  return atWallTime(date, timeZone, 23, 59, 59, 999);
}

export function startOfLocalDay(date: LocalDate, timeZone: string): Date {
  return atWallTime(date, timeZone, 0, 0, 0, 0);
}

export function isOpen(calendar: Calendar, date: LocalDate): boolean {
  return !calendar.closed.has(date);
}

/** `date` itself if the library is open, else the next open day. */
export function nextOpenDay(calendar: Calendar, date: LocalDate): LocalDate {
  let d = date;
  for (let i = 0; i < 366; i++) {
    if (isOpen(calendar, d)) return d;
    d = addDays(d, 1);
  }
  throw new RangeError(`No open day within a year of ${date}`);
}

/** Due date for a loan issued on `issued`: `days` later, pushed past closed days. */
export function dueDateFor(
  calendar: Calendar,
  issued: LocalDate,
  days: number,
): LocalDate {
  if (!Number.isInteger(days) || days < 0)
    throw new RangeError(`Bad loan length: ${days}`);
  return nextOpenDay(calendar, addDays(issued, days));
}

/** Open days after `due` up to and including `returned`. Closed days never count as late. */
export function openDaysLate(
  calendar: Calendar,
  due: LocalDate,
  returned: LocalDate,
): number {
  const span = daysBetween(due, returned);
  let late = 0;
  for (let i = 1; i <= span; i++) {
    if (isOpen(calendar, addDays(due, i))) late++;
  }
  return late;
}

/** Closed days after `due` up to and including `returned` (recorded in fine snapshots). */
export function closedDaysBetween(
  calendar: Calendar,
  due: LocalDate,
  returned: LocalDate,
): LocalDate[] {
  const out: LocalDate[] = [];
  const span = daysBetween(due, returned);
  for (let i = 1; i <= span; i++) {
    const d = addDays(due, i);
    if (!isOpen(calendar, d)) out.push(d);
  }
  return out;
}
