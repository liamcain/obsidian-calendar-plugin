import { writable, derived, get } from "svelte/store";
import type { CalendarEvent, EventsRecord } from "./types";
import { addDays, diffDays, findEvent, generateId, getOccurrence } from "./utils";

function createEventsStore() {
  const store = writable<EventsRecord>({});

  return {
    ...store,
    setEvents: (record: EventsRecord) => store.set(record || {}),

    getEventsForDate: (dateStr: string): CalendarEvent[] => {
      const rec = get(store);
      return rec[dateStr] ? [...rec[dateStr]] : [];
    },

    addEvent: (event: Omit<CalendarEvent, "id" | "createdAt" | "updatedAt">): CalendarEvent => {
      const newEvent: CalendarEvent = {
        ...event,
        id: generateId(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      store.update((rec) => {
        const copy = { ...rec };
        const list = copy[newEvent.date] ? [...copy[newEvent.date]] : [];
        list.push(newEvent);
        copy[newEvent.date] = list;
        return copy;
      });
      return newEvent;
    },

    updateEvent: (updated: CalendarEvent) => {
      store.update((rec) => {
        const copy: EventsRecord = { ...rec };
        // Remove de qualquer data antiga (caso tenha mudado a data)
        for (const key of Object.keys(copy)) {
          copy[key] = copy[key].filter((e) => e.id !== updated.id);
          if (copy[key].length === 0) delete copy[key];
        }
        const list = copy[updated.date] ? [...copy[updated.date]] : [];
        list.push({ ...updated, updatedAt: Date.now() });
        copy[updated.date] = list;
        return copy;
      });
    },

    deleteEvent: (id: string, dateStr: string) => {
      store.update((rec) => {
        const copy = { ...rec };
        if (!copy[dateStr]) return copy;
        copy[dateStr] = copy[dateStr].filter((e) => e.id !== id);
        if (copy[dateStr].length === 0) delete copy[dateStr];
        return copy;
      });
    },

    /** Altera campos sem recriar o evento, caso ele tenha sido removido nesse meio tempo. */
    patchEvent: (id: string, changes: Partial<CalendarEvent>) => {
      store.update((rec) => {
        const copy: EventsRecord = {};
        for (const [date, list] of Object.entries(rec)) {
          copy[date] = list.map((e) =>
            e.id === id ? { ...e, ...changes, updatedAt: Date.now() } : e
          );
        }
        return copy;
      });
    },

    /**
     * Arrasta o evento de uma data para outra. Em séries, `fromDate` é a data
     * da ocorrência arrastada e a série inteira é deslocada.
     */
    moveEvent: (id: string, fromDate: string, toDate: string) => {
      if (fromDate === toDate) return;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) return;
      store.update((rec) => {
        const ev = findEvent(rec, id);
        if (!ev || !getOccurrence(ev, fromDate)) return rec;
        const date = addDays(ev.date, diffDays(fromDate, toDate));
        const copy: EventsRecord = { ...rec };
        copy[ev.date] = copy[ev.date].filter((e) => e.id !== id);
        if (copy[ev.date].length === 0) delete copy[ev.date];
        copy[date] = [...(copy[date] || []), { ...ev, date, updatedAt: Date.now() }];
        return copy;
      });
    },

    clearAll: () => store.set({}),
  };
}

export const eventsStore = createEventsStore();

// Store para persistência - serializa para ISettings
export function serializeEvents(record: EventsRecord): EventsRecord {
  return record;
}

export function deserializeEvents(data: unknown): EventsRecord {
  if (!data || typeof data !== "object") return {};
  return data as EventsRecord;
}

// Derived helper para contar eventos por dia (para dots)
export const eventsCountByDate = derived(eventsStore, ($rec) => {
  const map: Record<string, number> = {};
  for (const [k, v] of Object.entries($rec)) map[k] = v.length;
  return map;
});
