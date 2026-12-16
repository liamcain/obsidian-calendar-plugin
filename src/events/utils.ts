import type { CalendarEvent, EventOccurrence, EventsRecord, SortBy } from "./types";

export function generateId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function parseTimeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function getFormatter(timeZone: string): Intl.DateTimeFormat | null {
  if (!formatters.has(timeZone)) {
    let formatter: Intl.DateTimeFormat | null = null;
    try {
      formatter = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
      });
    } catch {
      // fuso desconhecido: quem chama usa o horário local
    }
    formatters.set(timeZone, formatter);
  }
  return formatters.get(timeZone) ?? null;
}

/** Diferença (ms) entre o relógio do fuso e UTC num dado instante. */
function getOffsetMs(formatter: Intl.DateTimeFormat, utcMs: number): number {
  const p: Record<string, number> = {};
  for (const { type, value } of formatter.formatToParts(new Date(utcMs))) {
    p[type] = Number(value);
  }
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utcMs;
}

/** Instante real do evento, considerando o fuso horário dele. */
export function getEventDateTime(event: CalendarEvent): Date {
  const local = new Date(`${event.date}T${event.time}:00`);
  if (!event.timezone || event.timezone === "system-default") return local;
  const formatter = getFormatter(event.timezone);
  if (!formatter) return local;

  const wallClock = Date.parse(`${event.date}T${event.time}:00Z`);
  if (Number.isNaN(wallClock)) return local;
  // A segunda passada corrige o offset perto de mudanças de horário de verão
  const guess = wallClock - getOffsetMs(formatter, wallClock);
  return new Date(wallClock - getOffsetMs(formatter, guess));
}

/** Data e hora locais, ou "" quando coincidem com as do próprio evento. */
export function getLocalTimeLabel(event: CalendarEvent): string {
  const d = getEventDateTime(event);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sameDay = toDateStr(d) === event.date;
  if (sameDay && time === event.time) return "";
  return sameDay ? time : `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${time}`;
}

export function getTimeUntil(event: CalendarEvent, now = new Date()): number {
  const eventDate = getEventDateTime(event);
  return eventDate.getTime() - now.getTime();
}

export function formatTimeUntil(ms: number): string {
  if (ms < 0) {
    const abs = Math.abs(ms);
    const mins = Math.floor(abs / 60000);
    if (mins < 60) return `há ${mins} min`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `há ${hrs}h`;
    const days = Math.floor(hrs / 24);
    return `há ${days}d`;
  }
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "agora";
  if (mins < 60) return `em ${mins} min`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) {
    return remMins ? `em ${hrs}h ${remMins}min` : `em ${hrs}h`;
  }
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs ? `em ${days}d ${remHrs}h` : `em ${days}d`;
}

export function sortEvents<T extends CalendarEvent>(events: T[], sortBy: SortBy, now = new Date()): T[] {
  const copy = [...events];
  if (sortBy === "name") {
    return copy.sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
  }
  // timeUntil => mais próximo primeiro, passados por último
  return copy.sort((a, b) => {
    const aUntil = getTimeUntil(a, now);
    const bUntil = getTimeUntil(b, now);
    // eventos futuros primeiro (menor até positivo), depois passados (negativos no final mas ordenados pelo mais recente)
    const aPast = aUntil < 0;
    const bPast = bUntil < 0;
    if (aPast && !bPast) return 1;
    if (!aPast && bPast) return -1;
    return aUntil - bUntil;
  });
}

export function isEventToday(event: CalendarEvent, todayStr: string): boolean {
  return event.date === todayStr;
}

export function getTodayStr(): string {
  return window.moment().format("YYYY-MM-DD");
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** YYYY-MM-DD no calendário local. */
export function toDateStr(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(dateStr: string, days: number): string {
  return new Date(Date.parse(dateStr) + days * DAY_MS).toISOString().slice(0, 10);
}

export function diffDays(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

/**
 * Ocorrência de um evento (recorrente ou não) na data, ou null.
 * Como nas RRULEs, "mensal no dia 31" pula os meses que não têm dia 31.
 */
export function getOccurrence(ev: CalendarEvent, targetDate: string): EventOccurrence | null {
  if (ev.date === targetDate) return { ...ev, seriesId: ev.id };
  if (!ev.repeat || ev.repeat === "none" || targetDate < ev.date) return null;
  if (ev.repeatUntil && targetDate > ev.repeatUntil) return null;

  const matches =
    ev.repeat === "daily" ||
    (ev.repeat === "weekly" && diffDays(ev.date, targetDate) % 7 === 0) ||
    (ev.repeat === "monthly" && targetDate.slice(8) === ev.date.slice(8)) ||
    (ev.repeat === "yearly" && targetDate.slice(5) === ev.date.slice(5));

  return matches
    ? { ...ev, date: targetDate, id: `${ev.id}__${targetDate}`, seriesId: ev.id }
    : null;
}

export function getEventsForDate(record: EventsRecord, dateStr: string): EventOccurrence[] {
  const result: EventOccurrence[] = [];
  for (const list of Object.values(record)) {
    for (const ev of list) {
      const occurrence = getOccurrence(ev, dateStr);
      if (occurrence) result.push(occurrence);
    }
  }
  return result;
}

export function findEvent(record: EventsRecord, id: string): CalendarEvent | null {
  for (const list of Object.values(record)) {
    const found = list.find((e) => e.id === id);
    if (found) return found;
  }
  return null;
}

/** Resolve o id de uma ocorrência ("<id>" ou "<id>__YYYY-MM-DD"). */
export function findOccurrence(record: EventsRecord, occurrenceId: string): EventOccurrence | null {
  const [seriesId, date] = occurrenceId.split("__");
  const ev = findEvent(record, seriesId);
  return ev ? getOccurrence(ev, date ?? ev.date) : null;
}
