import moment from "moment";
import { tick } from "svelte";
import Calendar from "./Calendar.svelte";
import { activeFile, dailyNotes, weeklyNotes } from "./stores";

test("refreshes the calendar only when the time zone changes", async () => {
  jest.useFakeTimers();
  const file = { basename: "2020-03-21" };
  Object.assign(window, {
    moment,
    app: { workspace: { getActiveFile: () => file } },
  });
  const daily = jest.spyOn(dailyNotes, "reindex").mockImplementation(jest.fn());
  const weekly = jest.spyOn(weeklyNotes, "reindex").mockImplementation(jest.fn());
  const selected = jest.spyOn(activeFile, "setFile").mockImplementation(jest.fn());
  const offset = jest.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(480);
  const calendar = new Calendar({
    target: document.body,
    props: {
      sources: [],
      displayedMonth: moment("2020-03-01"),
      onHoverDay: jest.fn(),
      onHoverWeek: jest.fn(),
      onClickDay: jest.fn(),
      onClickWeek: jest.fn(),
      onContextMenuDay: jest.fn(),
      onContextMenuWeek: jest.fn(),
    },
  });

  try {
    jest.clearAllMocks();
    window.dispatchEvent(new Event("focus"));
    expect(daily).not.toHaveBeenCalled();

    offset.mockReturnValue(420);
    window.dispatchEvent(new Event("focus"));
    await tick();
    expect(daily).toHaveBeenCalledTimes(1);
    expect(weekly).toHaveBeenCalledTimes(1);
    expect(selected).toHaveBeenCalledWith(file);
    expect(document.body.textContent).toContain("Mar 2020");

    jest.advanceTimersByTime(60000);
    expect(daily).toHaveBeenCalledTimes(1);
    offset.mockReturnValue(480);
    jest.advanceTimersByTime(60000);
    expect(daily).toHaveBeenCalledTimes(2);

    offset.mockReturnValue(420);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(daily).toHaveBeenCalledTimes(3);
  } finally {
    calendar.$destroy();
    jest.restoreAllMocks();
    jest.useRealTimers();
  }
});
