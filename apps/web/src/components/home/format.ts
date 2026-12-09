// Dates as a library prints them, always in the library's own time zone.

const DAY = 86_400_000;

/** YYYY-MM-DD for an instant in a time zone. */
export function localDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function utcNoon(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

/** "10 DEC": what a date stamp says. */
export function stampDate(date: string): string {
  const d = utcNoon(date);
  return `${String(d.getUTCDate()).padStart(2, "0")} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" }).toUpperCase()}`;
}

/** Days from `today` to `date` (both YYYY-MM-DD). */
export function daysBetween(today: string, date: string): number {
  return Math.round((utcNoon(date).getTime() - utcNoon(today).getTime()) / DAY);
}

/** A short note beside a due date: overdue, today, tomorrow, or the weekday this week. */
export function dueNote(
  today: string,
  dueDate: string,
): { text: string; tone: "overdue" | "soon" | "plain" } {
  const n = daysBetween(today, dueDate);
  if (n < 0)
    return {
      text: n === -1 ? "overdue by a day" : `overdue by ${-n} days`,
      tone: "overdue",
    };
  if (n === 0) return { text: "today", tone: "overdue" };
  if (n === 1) return { text: "tomorrow", tone: "overdue" };
  if (n < 7)
    return {
      text: utcNoon(dueDate).toLocaleString("en-GB", {
        weekday: "short",
        timeZone: "UTC",
      }),
      tone: "soon",
    };
  return { text: "", tone: "plain" };
}

/** "Fri 12 Dec" for an instant, in the library's zone. */
export function shortDay(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone,
  }).format(new Date(iso));
}

/** Good morning / afternoon / evening, by the library's clock. */
export function greeting(iso: string, timeZone: string): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone,
    }).format(new Date(iso)),
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
