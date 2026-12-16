import type { Moment, WeekSpec } from "moment";
import { Plugin } from "obsidian";
import type { App, WorkspaceLeaf } from "obsidian";

import { VIEW_TYPE_CALENDAR } from "./constants";
import { startNotifier } from "./events/notifier";
import { eventsStore } from "./events/store";
import { extractSecrets, readSecrets } from "./secrets";
import { settings } from "./ui/stores";
import {
  appHasPeriodicNotesPluginLoaded,
  CalendarSettingsTab,
} from "./settings";
import type { ISettings } from "./settings";
import CalendarView from "./view";

declare global {
  interface Window {
    app: App;
    moment: () => Moment;
    _bundledLocaleWeekSpec: WeekSpec;
  }
}

export default class CalendarPlugin extends Plugin {
  public options: ISettings;
  private view: CalendarView;

  onunload(): void {
    this.app.workspace
      .getLeavesOfType(VIEW_TYPE_CALENDAR)
      .forEach((leaf) => leaf.detach());
  }

  async onload(): Promise<void> {
    this.register(
      settings.subscribe((value) => {
        // token renovado pela lista de eventos, fora do writeOptions
        const tokenChanged =
          this.options?.googleTokenExpiresAt !== undefined &&
          this.options.googleTokenExpiresAt !== value.googleTokenExpiresAt;
        this.options = value;
        if (tokenChanged) void this.persist();
      })
    );

    // Sync eventsStore -> settings + persistence (debounced via microtask)
    this.register(
      eventsStore.subscribe((record) => {
        if (!this.options) return;
        // evita loop inicial: só persiste se houve mudança real
        if (JSON.stringify(this.options.events) !== JSON.stringify(record)) {
          // Direto aqui: o Svelte adia updates aninhados, e o persist() abaixo
          // gravaria a versão anterior dos eventos
          this.options = { ...this.options, events: record };
          settings.update((s) => ({ ...s, events: record }));
          // fire-and-forget, não bloqueia UI
          void this.persist();
        }
      })
    );

    this.registerView(
      VIEW_TYPE_CALENDAR,
      (leaf: WorkspaceLeaf) => (this.view = new CalendarView(leaf))
    );

    this.addCommand({
      id: "show-calendar-view",
      name: "Open view",
      checkCallback: (checking: boolean) => {
        if (checking) {
          return (
            this.app.workspace.getLeavesOfType(VIEW_TYPE_CALENDAR).length === 0
          );
        }
        this.initLeaf();
      },
    });

    this.addCommand({
      id: "open-weekly-note",
      name: "Open Weekly Note",
      checkCallback: (checking) => {
        if (checking) {
          return !appHasPeriodicNotesPluginLoaded();
        }
        // comando explícito: não depende do Ctrl exigido no clique
        this.view?.openOrCreateWeeklyNote(window.moment(), false, true);
      },
    });

    this.addCommand({
      id: "reveal-active-note",
      name: "Reveal active note",
      callback: () => this.view?.revealActiveNote(),
    });

    await this.loadOptions();

    // No plugin, e não na view, para avisar mesmo com o calendário fechado
    this.register(startNotifier());

    this.addSettingTab(new CalendarSettingsTab(this.app, this));

    this.app.workspace.onLayoutReady(() => this.initLeaf());
  }

  initLeaf(): void {
    if (this.app.workspace.getLeavesOfType(VIEW_TYPE_CALENDAR).length) {
      return;
    }
    this.app.workspace.getRightLeaf(false)?.setViewState({
      type: VIEW_TYPE_CALENDAR,
    });
  }

  async loadOptions(): Promise<void> {
    const data: Partial<ISettings> = (await this.loadData()) || {};
    const options = { ...data, ...readSecrets(this.app, data) };
    settings.update((old) => {
      return {
        ...old,
        ...options,
        events: options.events || old.events || {},
      };
    });

    // hidrata eventsStore
    const merged = { ...this.options } as ISettings;
    if (merged.events) {
      eventsStore.setEvents(merged.events);
    }

    await this.persist();
  }

  private async persist(): Promise<void> {
    await this.saveData(extractSecrets(this.app, this.options));
  }

  async writeOptions(
    changeOpts: (settings: ISettings) => Partial<ISettings>
  ): Promise<void> {
    settings.update((old) => ({ ...old, ...changeOpts(old) }));
    await this.persist();
  }
}
