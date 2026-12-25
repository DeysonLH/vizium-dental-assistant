import { localDateISO, zonedTime } from "./time";

/** Interpretación determinista de fechas y horas habladas en español (Perú). */

export function norm(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[¿?¡!,;"'()]/g, " ").replace(/\s+/g, " ").trim();
}

const WEEKDAYS: Record<string, number> = { lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6, domingo: 7 };
const MONTHS: Record<string, number> = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
const WORDNUM: Record<string, number> = { una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 };

/** Devuelve YYYY-MM-DD o null. Entiende hoy/mañana/pasado mañana, días de semana, "el 22", "22 de diciembre", "22/12" e ISO. */
export function parseFecha(text: string, tz: string, now = new Date()): string | null {
  const t = norm(text);
  const iso = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return iso[0];
  if (/pasado manana/.test(t)) return localDateISO(tz, 2, now);
  // "mañana" como día, sin confundirlo con la franja "en/de/por la mañana".
  if (/\bmanana\b/.test(t.replace(/(de|en|por) la manana/g, ""))) return localDateISO(tz, 1, now);
  if (/\bhoy\b/.test(t)) return localDateISO(tz, 0, now);
  const today = localDateISO(tz, 0, now);
  const [ty, tm, td] = today.split("-").map(Number);
  const dm = t.match(/\b(\d{1,2})\s*(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/);
  const slash = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (dm || slash) {
    const d = Number(dm ? dm[1] : slash![1]);
    const m = dm ? MONTHS[dm[2]] : Number(slash![2]);
    let y = slash?.[3] ? Number(slash[3].length === 2 ? `20${slash[3]}` : slash[3]) : ty;
    if (!slash?.[3] && (m < tm || (m === tm && d < td))) y += 1; // fecha ya pasada → año siguiente
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  const wd = t.match(/\b(?:el |este |proximo |para el )?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/);
  if (wd) {
    const target = WEEKDAYS[wd[1]];
    const cur = zonedTime(tz, today, 12).getUTCDay() || 7;
    let diff = (target - cur + 7) % 7;
    if (diff === 0 || /proximo|que viene/.test(t)) diff = diff === 0 ? 7 : diff;
    return localDateISO(tz, diff, now);
  }
  const day = t.match(/\b(?:el|para el|dia)\s+(\d{1,2})\b(?!\s*(?:de la|:|h|am|pm|horas))/);
  if (day) {
    const d = Number(day[1]);
    if (d >= 1 && d <= 31) {
      let y = ty, m = tm;
      if (d < td) { m += 1; if (m > 12) { m = 1; y += 1; } }
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  return null;
}

/** Devuelve HH:MM o null. Entiende "10:30", "a las 4", "a las cuatro y media", "3 de la tarde", "4 pm", "11 am". */
export function parseHora(text: string): string | null {
  const t = norm(text).replace(/\ba\.?\s?m\.?\b/g, "am").replace(/\bp\.?\s?m\.?\b/g, "pm");
  let h: number | null = null, m = 0;
  const hm = t.match(/\b([01]?\d|2[0-3])[:.h]([0-5]\d)\b/);
  if (hm) { h = Number(hm[1]); m = Number(hm[2]); }
  else {
    const a = t.match(/\b(?:a las|a la|las|la)\s+(\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b(?:\s+y\s+(media|cuarto|quince|treinta))?/)
      ?? t.match(/\b(\d{1,2})\s*(am|pm)\b/)
      ?? t.match(/\b(\d{1,2})(?:\s+y\s+(media|cuarto))?\s+(?:de|en|por) la (?:manana|tarde|noche)\b/);
    if (a) {
      h = Number(a[1]) || WORDNUM[a[1]] || null;
      if (a[2] === "media" || a[2] === "treinta") m = 30; else if (a[2] === "cuarto" || a[2] === "quince") m = 15;
    }
  }
  if (h === null) return null;
  const pm = /\bpm\b|de la tarde|de la noche|en la tarde|por la tarde/.test(t);
  const am = /\bam\b|de la manana|en la manana|por la manana/.test(t);
  if (pm && h < 12) h += 12;
  else if (!am && h >= 1 && h <= 7) h += 12; // en consultorio, "a las 4" se entiende como 16:00
  if (am && h === 12) h = 0;
  if (h > 23) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Puntúa cuántas palabras significativas de `name` aparecen en `text` (ambos normalizados). */
export function nameScore(text: string, name: string): number {
  const words = new Set(norm(text).split(" "));
  return norm(name).replace(/\b(dra?|lic|sr|sra)\b\.?/g, "").split(" ").filter((w) => w.length >= 3 && words.has(w)).length;
}
