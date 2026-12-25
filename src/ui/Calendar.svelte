<svelte:options immutable />

<script lang="ts">
  import type { Moment } from "moment";
  import {
    Calendar as CalendarBase,
    configureGlobalMomentLocale,
  } from "obsidian-calendar-ui";
  import type { ICalendarSource } from "obsidian-calendar-ui";
  import { onDestroy } from "svelte";

  import type { ISettings } from "src/settings";
  import { activeFile, dailyNotes, settings, weeklyNotes } from "./stores";

  let today: Moment;

  $: today = getToday($settings);

  export let displayedMonth: Moment = today;
  export let sources: ICalendarSource[];
  export let onHoverDay: (date: Moment, targetEl: EventTarget) => boolean;
  export let onHoverWeek: (date: Moment, targetEl: EventTarget) => boolean;
  export let onClickDay: (date: Moment, isMetaPressed: boolean) => boolean;
  export let onClickWeek: (date: Moment, isMetaPressed: boolean) => boolean;
  export let onContextMenuDay: (date: Moment, event: MouseEvent) => boolean;
  export let onContextMenuWeek: (date: Moment, event: MouseEvent) => boolean;

  export function tick() {
    today = window.moment();
  }

  function getToday(settings: ISettings) {
    configureGlobalMomentLocale(settings.localeOverride, settings.weekStart);
    dailyNotes.reindex();
    weeklyNotes.reindex();
    return window.moment();
  }

  function getTimeZoneKey() {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return `${zone}:${new Date().getTimezoneOffset()}`;
  }

  let timeZone = getTimeZoneKey();
  let localMonth = window.moment().format("YYYY-MM");
  // Existing Moments can render a different date after an OS time zone change.
  $: shownMonth = displayedMonth && displayedMonth.format("YYYY-MM");

  function refreshTimeZone() {
    const next = getTimeZoneKey();
    if (next === timeZone) return false;

    timeZone = next;
    // Note IDs include the UTC offset. Refresh both indexes and the selection.
    today = getToday($settings);
    activeFile.setFile(window.app.workspace.getActiveFile());
    displayedMonth = !shownMonth || shownMonth === localMonth
      ? today
      : window.moment(shownMonth, "YYYY-MM", true).hour(12);
    localMonth = today.format("YYYY-MM");
    return true;
  }

  // 1 minute heartbeat to keep `today` reflecting the current day
  let heartbeat = setInterval(() => {
    if (refreshTimeZone()) return;
    tick();
    localMonth = today.format("YYYY-MM");

    const isViewingCurrentMonth = displayedMonth.isSame(today, "day");
    if (isViewingCurrentMonth) {
      // if it's midnight on the last day of the month, this will
      // update the display to show the new month.
      displayedMonth = today;
    }
  }, 1000 * 60);

  document.addEventListener("visibilitychange", refreshTimeZone);
  onDestroy(() => {
    document.removeEventListener("visibilitychange", refreshTimeZone);
    clearInterval(heartbeat);
  });
</script>

<svelte:window on:focus={refreshTimeZone} />

<CalendarBase
  {sources}
  {today}
  {onHoverDay}
  {onHoverWeek}
  {onContextMenuDay}
  {onContextMenuWeek}
  {onClickDay}
  {onClickWeek}
  bind:displayedMonth
  localeData={today.localeData()}
  selectedId={$activeFile}
  showWeekNums={$settings.showWeeklyNote}
/>
