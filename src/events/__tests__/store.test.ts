import { get } from "svelte/store";
import { eventsStore } from "../store";
import { makeEvent } from "src/testUtils/events";

describe("eventsStore", () => {
  it("move um evento simples", () => {
    eventsStore.setEvents({ "2026-09-03": [makeEvent()] });
    eventsStore.moveEvent("1", "2026-09-03", "2026-09-08");
    expect(Object.keys(get(eventsStore))).toEqual(["2026-09-08"]);
  });

  it("desloca a série ao arrastar uma ocorrência", () => {
    eventsStore.setEvents({ "2026-09-03": [makeEvent({ repeat: "weekly" })] });
    eventsStore.moveEvent("1", "2026-09-17", "2026-09-18");
    expect(get(eventsStore)["2026-09-04"]).toMatchObject([{ id: "1", date: "2026-09-04" }]);
  });

  it("ignora data de origem em que o evento não ocorre", () => {
    const record = { "2026-09-03": [makeEvent()] };
    eventsStore.setEvents(record);
    eventsStore.moveEvent("1", "2026-09-04", "2026-09-05");
    expect(get(eventsStore)).toEqual(record);
  });

  it("patchEvent não recria evento removido", () => {
    eventsStore.setEvents({});
    eventsStore.patchEvent("1", { googleEventId: "g" });
    expect(get(eventsStore)).toEqual({});
  });
});
