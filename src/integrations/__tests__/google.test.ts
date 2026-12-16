import { makeEvent } from "src/testUtils/events";
import { deleteEventFromGoogle, eventToICS, toGooglePayload } from "../google";

const lines = (ev: Parameters<typeof makeEvent>[0]) => eventToICS(makeEvent(ev)).split("\r\n");

describe("eventToICS", () => {
  it("inclui DTSTAMP e fim, em UTC", () => {
    const ics = lines({ timezone: "Asia/Tokyo" });
    expect(ics).toContain("DTSTART:20260903T010000Z");
    expect(ics).toContain("DTEND:20260903T020000Z");
    expect(ics.some((l) => /^DTSTAMP:\d{8}T\d{6}Z$/.test(l))).toBe(true);
    expect(ics[ics.length - 1]).toBe("");
  });

  it("exporta a recorrência no fuso do evento", () => {
    const ics = lines({
      timezone: "America/Sao_Paulo",
      repeat: "weekly",
      repeatUntil: "2026-10-01",
      time: "23:30",
    });
    expect(ics).toContain("DTSTART;TZID=America/Sao_Paulo:20260903T233000");
    expect(ics).toContain("DTEND;TZID=America/Sao_Paulo:20260904T003000");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;UNTIL=20261002T023000Z");
  });

  it("escapa texto e não permite injetar linhas", () => {
    const ics = lines({ title: "a\r\nDTSTART:1\rb\nc, d; e\\f" });
    expect(ics).toContain("SUMMARY:a\\nDTSTART:1\\nb\\nc\\, d\\; e\\\\f");
  });
});

describe("toGooglePayload", () => {
  it("envia hora e fuso do evento, sem offset local", () => {
    expect(toGooglePayload(makeEvent({ timezone: "Asia/Tokyo", time: "23:30" }))).toMatchObject({
      start: { dateTime: "2026-09-03T23:30:00", timeZone: "Asia/Tokyo" },
      end: { dateTime: "2026-09-04T00:30:00", timeZone: "Asia/Tokyo" },
    });
  });

  it("só convida emails; nomes vão para a descrição", () => {
    const payload = toGooglePayload(
      makeEvent({ description: "Pauta", attendees: ["João", "maria@exemplo.com"] })
    );
    expect(payload.attendees).toEqual([{ email: "maria@exemplo.com" }]);
    expect(payload.description).toBe("Pauta\n\nPessoas: João");
  });

  it("envia a recorrência", () => {
    expect(toGooglePayload(makeEvent({ repeat: "daily" })).recurrence).toEqual(["RRULE:FREQ=DAILY"]);
    expect(toGooglePayload(makeEvent()).recurrence).toBeUndefined();
  });
});

it.each([
  [204, true],
  [410, true],
  [401, false],
])("deleteEventFromGoogle com HTTP %s -> ok=%s", async (status, ok) => {
  window.fetch = jest.fn().mockResolvedValue({
    ok: status < 400,
    status,
    statusText: "",
    json: () => Promise.reject(new Error("sem corpo")),
  });
  expect((await deleteEventFromGoogle("g", "token")).ok).toBe(ok);
});
