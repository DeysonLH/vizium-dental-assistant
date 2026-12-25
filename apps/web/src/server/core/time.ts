/** Utilidades de fecha con zona horaria de la clínica (por defecto America/Lima). */

export function tzOffsetMinutes(tz: string, at: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const v = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** Fecha local (YYYY-MM-DD) en la zona indicada, desplazada `dayOffset` días. */
export function localDateISO(tz: string, dayOffset = 0, now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + dayOffset * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(shifted);
}

/** Instante UTC correspondiente a una fecha y hora locales de la clínica. */
export function zonedTime(tz: string, dateISO: string, hh: number, mm = 0): Date {
  const [y, m, d] = dateISO.split("-").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm));
  const off = tzOffsetMinutes(tz, guess);
  return new Date(guess.getTime() - off * 60000);
}

/** Rango [inicio, fin) del día local de la clínica. */
export function dayRange(tz: string, dateISO: string): { start: Date; end: Date } {
  const start = zonedTime(tz, dateISO, 0, 0);
  const next = localDateISO(tz, 1, new Date(start.getTime() + 12 * 3600000));
  return { start, end: zonedTime(tz, next, 0, 0) };
}

export function formatTime(tz: string, d: Date | string): string {
  return new Intl.DateTimeFormat("es-PE", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d));
}

export function formatDateLong(tz: string, dateISO: string): string {
  return new Intl.DateTimeFormat("es-PE", { timeZone: tz, weekday: "long", day: "numeric", month: "long" })
    .format(zonedTime(tz, dateISO, 12));
}

export function formatMoney(amount: number, currency = "PEN"): string {
  return new Intl.NumberFormat("es-PE", { style: "currency", currency, minimumFractionDigits: 2 }).format(amount);
}
