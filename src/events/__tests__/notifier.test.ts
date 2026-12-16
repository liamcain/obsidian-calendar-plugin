import { writable } from "svelte/store";
import type { ToastOptions } from "src/ui/toast";
import { makeEvent } from "src/testUtils/events";
import type { CalendarEvent } from "../types";

const mockToasts: { at: string; options: ToastOptions }[] = [];
const mockSendEmail = jest.fn();

jest.mock("src/ui/stores", () => ({
  settings: writable({
    enableEventNotifications: true,
    emailEnabled: true,
    emailWebhookUrl: "https://exemplo.com",
  }),
}));
jest.mock("src/ui/toast", () => ({
  showCalendarToast: (options: ToastOptions) =>
    mockToasts.push({ at: new Date().toTimeString().slice(0, 5), options }),
}));
jest.mock("src/integrations/email", () => ({
  sendEmailReminder: (...args: unknown[]) => mockSendEmail(...args),
}));

import { _test, startNotifier } from "../notifier";
import { snoozed } from "../snooze";
import { eventsStore } from "../store";

const MINUTE = 60 * 1000;
let stop: () => void;

function start(now: string, event: Partial<CalendarEvent>) {
  jest.setSystemTime(new Date(now));
  const ev = makeEvent({ date: "2026-12-20", emailReminder: true, ...event });
  eventsStore.setEvents({ [ev.date]: [ev] });
  stop = startNotifier();
}
const times = () => mockToasts.map((t) => t.at);

beforeEach(() => {
  jest.useFakeTimers();
  mockToasts.length = 0;
  mockSendEmail.mockClear();
  _test.notified.clear();
  snoozed.set({});
});
afterEach(() => {
  stop();
  jest.useRealTimers();
});

it("avisa uma única vez, na hora do lembrete", () => {
  start("2026-12-20T09:30:20", {});
  jest.advanceTimersByTime(60 * MINUTE);
  expect(times()).toEqual(["09:45"]);
  expect(mockSendEmail).toHaveBeenCalledTimes(1);
});

it("avisa ao abrir o app depois da hora do lembrete", () => {
  start("2026-12-20T09:50:20", {});
  jest.advanceTimersByTime(60 * MINUTE);
  expect(times()).toEqual(["09:50"]);
});

it.each([0, 15])("adiar avisa de novo após 10 min (lembrete de %s min)", (remindBeforeMinutes) => {
  start("2026-12-20T09:30:20", { remindBeforeMinutes });
  jest.advanceTimersByTime((30 - remindBeforeMinutes) * MINUTE);
  expect(mockToasts).toHaveLength(1);
  mockToasts[0].options.onSnooze?.();
  jest.advanceTimersByTime(9 * MINUTE);
  expect(mockToasts).toHaveLength(1);
  jest.advanceTimersByTime(60 * MINUTE);
  expect(mockToasts).toHaveLength(2);
  expect(mockSendEmail).toHaveBeenCalledTimes(1);
});

it("não reapresenta evento removido durante o adiamento", () => {
  start("2026-12-20T09:50:00", {});
  jest.advanceTimersByTime(MINUTE);
  mockToasts[0].options.onSnooze?.();
  eventsStore.setEvents({});
  jest.advanceTimersByTime(60 * MINUTE);
  expect(mockToasts).toHaveLength(1);
});

it("avisa de novo se o evento for remarcado", () => {
  start("2026-12-20T09:50:00", {});
  jest.advanceTimersByTime(MINUTE);
  eventsStore.patchEvent("1", { time: "11:00" });
  jest.advanceTimersByTime(60 * MINUTE);
  expect(times()).toEqual(["09:50", "10:45"]);
});

it("avisa em cada ocorrência de uma série", () => {
  start("2026-12-21T09:00:00", { repeat: "daily" });
  jest.advanceTimersByTime(48 * 60 * MINUTE);
  expect(times()).toEqual(["09:45", "09:45"]);
});

it("considera o fuso do evento", () => {
  const start10utc = new Date("2026-12-20T10:00:00Z").getTime();
  start(new Date(start10utc - 20 * MINUTE).toISOString(), { timezone: "UTC" });
  jest.advanceTimersByTime(4 * MINUTE);
  expect(mockToasts).toHaveLength(0);
  jest.advanceTimersByTime(2 * MINUTE);
  expect(mockToasts).toHaveLength(1);
});
