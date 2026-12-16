import { get } from "svelte/store";
import { eventsStore } from "./store";
import { settings } from "src/ui/stores";
import type { EventOccurrence } from "./types";
import { addDays, findOccurrence, getEventDateTime, getOccurrence, toDateStr } from "./utils";
import { showCalendarToast } from "src/ui/toast";
import { sendEmailReminder } from "src/integrations/email";
import { clearSnooze, isSnoozed, snoozed, snoozeEvent } from "./snooze";

const CHECK_INTERVAL_MS = 15 * 1000;
// Tolerância após o início, para quando o computador estava suspenso
const GRACE_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// "<id da ocorrência>@<hora do lembrete>" -> hora do evento.
// Com a hora na chave, remarcar o evento permite um novo aviso.
const notified = new Map<string, number>();

function getRemindAt(ev: EventOccurrence): number {
  return getEventDateTime(ev).getTime() - ev.remindBeforeMinutes * 60 * 1000;
}

function showReminder(ev: EventOccurrence): void {
  const msgParts: string[] = [];
  if (ev.description) msgParts.push(ev.description);
  if (ev.location) msgParts.push(`📍 ${ev.location}`);
  msgParts.push(`⏰ ${ev.time} (${ev.timezone})`);

  showCalendarToast({
    title: ev.title,
    message: msgParts.join(" • "),
    color: ev.color,
    durationMs: 10000,
    onSnooze: () => snoozeEvent(ev.id),
  });
}

/** Reapresenta lembretes cujo adiamento terminou, mesmo que o evento já tenha começado. */
function checkSnoozed(now: number): void {
  for (const [id, until] of Object.entries(get(snoozed))) {
    if (until > now) continue;
    clearSnooze(id);
    const ev = findOccurrence(get(eventsStore), id);
    // removido, ou remarcado para mais tarde (o lembrete normal cuida disso)
    if (!ev || getRemindAt(ev) > now) continue;
    notified.set(`${ev.id}@${getRemindAt(ev)}`, getEventDateTime(ev).getTime());
    showReminder(ev);
  }
}

function checkOnce(): void {
  const $settings = get(settings);
  if (!$settings.enableEventNotifications) return;

  const now = Date.now();
  const today = toDateStr(new Date(now));

  for (const [key, eventTime] of notified) {
    if (eventTime < now - DAY_MS) notified.delete(key);
  }

  checkSnoozed(now);

  for (const list of Object.values(get(eventsStore))) {
    for (const series of list) {
      // Datas que podem ter lembrete agora, com folga de 1 dia para fusos distantes
      const daysAhead = Math.ceil(series.remindBeforeMinutes / 1440) + 1;
      for (let offset = -1; offset <= daysAhead; offset++) {
        const ev = getOccurrence(series, addDays(today, offset));
        if (!ev || isSnoozed(ev.id, now)) continue;

        const eventTime = getEventDateTime(ev).getTime();
        const remindAt = getRemindAt(ev);
        if (!(now >= remindAt && now < eventTime + GRACE_MS)) continue;

        const key = `${ev.id}@${remindAt}`;
        if (notified.has(key)) continue;
        notified.set(key, eventTime);

        showReminder(ev);

        // Email opcional (fire-and-forget)
        if (ev.emailReminder && $settings.emailEnabled && $settings.emailWebhookUrl) {
          void sendEmailReminder(ev, {
            enabled: true,
            serviceUrl: $settings.emailWebhookUrl,
          });
        }
      }
    }
  }
}

export function startNotifier(): () => void {
  // check inicial com 2s de espera para o app carregar
  const initial = window.setTimeout(checkOnce, 2000);
  const interval = window.setInterval(checkOnce, CHECK_INTERVAL_MS);

  return () => {
    clearTimeout(initial);
    clearInterval(interval);
  };
}

// exposto para testes
export const _test = { notified };
