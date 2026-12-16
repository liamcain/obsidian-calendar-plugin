/**
 * Google Calendar integration
 * - Offline: exporta .ics
 * - Online: Google Calendar API v3 (autorização em googleAuth.ts)
 * Docs: https://developers.google.com/calendar/api/v3/reference/events/insert
 */

import { getSystemTimezone } from "src/events/types";
import type { CalendarEvent } from "src/events/types";
import { getEventDateTime } from "src/events/utils";

// Eventos ainda não têm duração configurável
const DURATION_MS = 60 * 60 * 1000;

/** Date -> 20261220T130000Z */
function toICSUtc(d: Date): string {
  return d.toISOString().replace(/[-:]|\.\d{3}/g, "");
}

/** Hora de parede do fim do evento: YYYY-MM-DDTHH:mm:ss */
function getWallClockEnd(ev: CalendarEvent): string {
  const start = Date.parse(`${ev.date}T${ev.time}:00Z`);
  return new Date(start + DURATION_MS).toISOString().slice(0, 19);
}

function toRRule(ev: CalendarEvent): string | null {
  if (!ev.repeat || ev.repeat === "none") return null;
  const rule = `RRULE:FREQ=${ev.repeat.toUpperCase()}`;
  if (!ev.repeatUntil) return rule;
  return `${rule};UNTIL=${toICSUtc(getEventDateTime({ ...ev, date: ev.repeatUntil }))}`;
}

function resolveTimezone(ev: CalendarEvent): string | null {
  const tz = !ev.timezone || ev.timezone === "system-default" ? getSystemTimezone() : ev.timezone;
  return tz === "system-default" ? null : tz;
}

export function eventToICS(ev: CalendarEvent): string {
  const start = getEventDateTime(ev);
  const rrule = toRRule(ev);
  const tz = resolveTimezone(ev);

  let times = [
    `DTSTART:${toICSUtc(start)}`,
    `DTEND:${toICSUtc(new Date(start.getTime() + DURATION_MS))}`,
  ];
  if (rrule && tz) {
    // Séries precisam do fuso para manter o horário e o dia quando há horário de verão
    const compact = (s: string) => s.replace(/[-:]/g, "");
    times = [
      `DTSTART;TZID=${tz}:${compact(`${ev.date}T${ev.time}:00`)}`,
      `DTEND;TZID=${tz}:${compact(getWallClockEnd(ev))}`,
    ];
  }

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Obsidian Calendar Plugin//Agenda//PT",
    "BEGIN:VEVENT",
    `UID:${ev.id}@obsidian-calendar`,
    `DTSTAMP:${toICSUtc(new Date())}`,
    ...times,
    rrule,
    `SUMMARY:${escapeICS(ev.title)}`,
    ev.description ? `DESCRIPTION:${escapeICS(ev.description)}` : "",
    ev.location ? `LOCATION:${escapeICS(ev.location)}` : "",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .filter((line, i, all) => line || i === all.length - 1)
    .join("\r\n");
}

function escapeICS(s: string): string {
  // Quebras de linha viram "\n" literal para evitar injeção de linhas ICS.
  // As barras são escapadas antes, para não escapar as que nós inserimos.
  return s.replace(/[,;\\]/g, "\\$&").replace(/\r\n|\r|\n/g, "\\n");
}

export function downloadICS(ev: CalendarEvent): void {
  const ics = eventToICS(ev);
  const blob = new Blob([ics], { type: "text/calendar" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safeTitle = ev.title.replace(/[^a-z0-9-_ ]/gi, "_").slice(0, 60).trim() || "evento";
  a.download = `${ev.date}-${safeTitle}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- API ----------

// Converte evento local para payload Google
export function toGooglePayload(ev: CalendarEvent): Record<string, unknown> {
  const timeZone = resolveTimezone(ev) ?? "UTC";
  const people = ev.attendees || [];
  const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
  // O Google só aceita emails como convidados; nomes vão para a descrição
  const names = people.filter((p) => !isEmail(p));
  const description = [ev.description, names.length ? `Pessoas: ${names.join(", ")}` : ""]
    .filter(Boolean)
    .join("\n\n");
  const rrule = toRRule(ev);

  return {
    summary: ev.title,
    description,
    location: ev.location || undefined,
    attendees: people.filter(isEmail).map((email) => ({ email })),
    // Sem offset: o Google interpreta o horário no timeZone informado
    start: { dateTime: `${ev.date}T${ev.time}:00`, timeZone },
    end: { dateTime: getWallClockEnd(ev), timeZone },
    recurrence: rrule ? [rrule] : undefined,
    reminders: {
      useDefault: false,
      overrides: [{ method: "popup", minutes: ev.remindBeforeMinutes }],
    },
  };
}

export interface GoogleSyncResult {
  ok: boolean;
  googleEventId?: string;
  error?: string;
}

function eventsUrl(calendarId: string, googleEventId?: string): string {
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId || "primary")}/events`;
  return googleEventId ? `${base}/${encodeURIComponent(googleEventId)}` : base;
}

async function callGoogle(
  url: string,
  method: string,
  accessToken: string,
  body?: unknown
): Promise<GoogleSyncResult & { status?: number }> {
  if (!accessToken) return { ok: false, error: "Token não configurado" };
  try {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!res.ok) {
      return { ok: false, status: res.status, error: data.error?.message || res.statusText };
    }
    return { ok: true, status: res.status, googleEventId: data.id };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

/** Cria ou atualiza o evento no Google Calendar. */
export async function syncEventToGoogle(
  ev: CalendarEvent,
  accessToken: string,
  calendarId = "primary"
): Promise<GoogleSyncResult> {
  return callGoogle(
    eventsUrl(calendarId, ev.googleEventId),
    ev.googleEventId ? "PUT" : "POST",
    accessToken,
    toGooglePayload(ev)
  );
}

/** Remove do Google Calendar; já não existir lá conta como sucesso. */
export async function deleteEventFromGoogle(
  googleEventId: string,
  accessToken: string,
  calendarId = "primary"
): Promise<GoogleSyncResult> {
  const res = await callGoogle(eventsUrl(calendarId, googleEventId), "DELETE", accessToken);
  return res.status === 404 || res.status === 410 ? { ok: true } : res;
}

/**
 * Valida token via tokeninfo (opcional).
 */
export async function validateGoogleToken(accessToken: string): Promise<boolean> {
  try {
    const res = await fetch(`https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
    return res.ok;
  } catch {
    return false;
  }
}
