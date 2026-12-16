import type { App, PluginManifest } from "obsidian";
import { eventsStore } from "src/events/store";
import CalendarPlugin from "src/main";
import { makeEvent } from "src/testUtils/events";

jest.mock("src/view", () => ({ __esModule: true, default: class {} }));

it("grava a versão atual dos eventos a cada mudança", async () => {
  const app = { workspace: { onLayoutReady: jest.fn() } } as unknown as App;
  const plugin = new CalendarPlugin(app, {} as PluginManifest);
  const saveData = jest.spyOn(plugin, "saveData");
  await plugin.onload();

  eventsStore.setEvents({ "2026-09-03": [makeEvent()] });
  expect(saveData.mock.calls.pop()[0].events["2026-09-03"]).toHaveLength(1);

  eventsStore.deleteEvent("1", "2026-09-03");
  expect(saveData.mock.calls.pop()[0].events).toEqual({});

  plugin.unload();
});
