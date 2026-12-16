import {
  findOccurrence,
  formatTimeUntil,
  getEventDateTime,
  getEventsForDate,
  getOccurrence,
  getTimeUntil,
  sortEvents,
} from "../utils";
import { makeEvent } from "src/testUtils/events";

describe("formatTimeUntil", () => {
  it("retorna 'agora' para <1min", () => {
    expect(formatTimeUntil(30 * 1000)).toBe("agora");
  });
  it("retorna em X min", () => {
    expect(formatTimeUntil(5 * 60 * 1000)).toBe("em 5 min");
  });
  it("retorna em horas", () => {
    expect(formatTimeUntil(90 * 60 * 1000)).toBe("em 1h 30min");
  });
  it("retorna há X para passado", () => {
    expect(formatTimeUntil(-10 * 60 * 1000)).toBe("há 10 min");
  });
});

describe("sortEvents", () => {
  it("ordena por nome A-Z", () => {
    const a = makeEvent({ id: "a", title: "Zebra" });
    const b = makeEvent({ id: "b", title: "Abacaxi" });
    const sorted = sortEvents([a, b], "name");
    expect(sorted[0].title).toBe("Abacaxi");
  });

  it("ordena por timeUntil futuros primeiro", () => {
    const now = new Date("2026-09-03T09:00:00");
    const early = makeEvent({ id: "1", title: "Early", time: "09:30" });
    const late = makeEvent({ id: "2", title: "Late", time: "10:30" });
    const sorted = sortEvents([late, early], "timeUntil", now);
    expect(sorted[0].id).toBe("1");
  });

  it("passados vão para final", () => {
    const now = new Date("2026-09-03T11:00:00");
    const past = makeEvent({ id: "1", title: "Past", time: "09:00" });
    const future = makeEvent({ id: "2", title: "Future", time: "12:00" });
    const sorted = sortEvents([past, future], "timeUntil", now);
    expect(sorted[0].id).toBe("2");
    expect(sorted[1].id).toBe("1");
  });
});

describe("getTimeUntil", () => {
  it("calcula ms até evento", () => {
    const now = new Date("2026-09-03T09:00:00");
    const ev = makeEvent({ date: "2026-09-03", time: "10:00" });
    const ms = getTimeUntil(ev, now);
    expect(ms).toBe(60 * 60 * 1000);
  });
});

describe("getEventDateTime", () => {
  it.each([
    ["Asia/Tokyo", "2026-12-20", "2026-12-20T01:00:00.000Z"],
    ["America/Sao_Paulo", "2026-12-20", "2026-12-20T13:00:00.000Z"],
    ["America/New_York", "2026-07-01", "2026-07-01T14:00:00.000Z"], // horário de verão
    ["America/New_York", "2026-03-08", "2026-03-08T14:00:00.000Z"], // dia da mudança
    ["UTC", "2026-12-20", "2026-12-20T10:00:00.000Z"],
  ])("converte 10:00 em %s no dia %s", (timezone, date, expected) => {
    expect(getEventDateTime(makeEvent({ timezone, date })).toISOString()).toBe(expected);
  });

  it("usa o horário local se o fuso não existe", () => {
    const ev = makeEvent({ timezone: "Lugar/Nenhum" });
    expect(getEventDateTime(ev)).toEqual(new Date("2026-09-03T10:00:00"));
  });
});

describe("recorrência", () => {
  const occursOn = (overrides: Parameters<typeof makeEvent>[0], date: string) =>
    getOccurrence(makeEvent(overrides), date) !== null;

  it.each([
    ["none", "2026-09-04", false],
    ["daily", "2026-09-04", true],
    ["daily", "2026-09-02", false],
    ["weekly", "2026-09-10", true],
    ["weekly", "2026-09-11", false],
    ["monthly", "2026-10-03", true],
    ["monthly", "2026-10-04", false],
    ["yearly", "2027-09-03", true],
    ["yearly", "2027-10-03", false],
  ] as const)("%s em %s -> %s", (repeat, date, expected) => {
    expect(occursOn({ repeat }, date)).toBe(expected);
  });

  it("inclui repeatUntil e para depois dele", () => {
    const ev = { repeat: "daily", repeatUntil: "2026-09-05" } as const;
    expect(occursOn(ev, "2026-09-05")).toBe(true);
    expect(occursOn(ev, "2026-09-06")).toBe(false);
  });

  it("gera id por data e permite voltar à série", () => {
    const record = { "2026-09-03": [makeEvent({ id: "a-1", repeat: "daily" })] };
    const [occurrence] = getEventsForDate(record, "2026-09-10");
    expect(occurrence).toMatchObject({ id: "a-1__2026-09-10", seriesId: "a-1", date: "2026-09-10" });
    expect(findOccurrence(record, occurrence.id)).toEqual(occurrence);
    expect(findOccurrence({}, occurrence.id)).toBeNull();
  });
});
