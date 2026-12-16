import type { CalendarEvent } from "src/events/types";

export function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: "1",
    date: "2026-09-03",
    title: "Teste",
    time: "10:00",
    timezone: "system-default",
    color: "#ff0000",
    remindBeforeMinutes: 15,
    repeat: "none",
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}
