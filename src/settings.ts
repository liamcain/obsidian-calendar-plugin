import { Notice, PluginSettingTab, Setting } from "obsidian";
import type { App } from "obsidian";
import { appHasDailyNotesPluginLoaded } from "obsidian-daily-notes-interface";
import type { ILocaleOverride, IWeekStartOption } from "obsidian-calendar-ui";

import { DEFAULT_WEEK_FORMAT, DEFAULT_WORDS_PER_DOT } from "src/constants";
import type { EventsRecord } from "src/events/types";
import { COMMON_TIMEZONES, DEFAULT_EVENT_COLOR, getSystemTimezone } from "src/events/types";
import { validateGoogleToken } from "src/integrations/google";
import { authorizeGoogle, getValidAccessToken } from "src/integrations/googleAuth";

import type CalendarPlugin from "./main";

export interface ISettings {
  wordsPerDot: number;
  weekStart: IWeekStartOption;
  shouldConfirmBeforeCreate: boolean;
  requireCtrlToCreateNote: boolean;

  // Weekly Note settings
  showWeeklyNote: boolean;
  weeklyNoteFormat: string;
  weeklyNoteTemplate: string;
  weeklyNoteFolder: string;

  localeOverride: ILocaleOverride;

  // Agenda / Events settings
  events: EventsRecord;
  defaultEventColor: string;
  defaultTimezone: string;
  defaultRemindBefore: number;
  enableEventNotifications: boolean;
  // Integrações
  googleSyncEnabled: boolean;
  googleClientId: string;
  googleCalendarId: string;
  googleClientSecret: string;
  googleAccessToken: string;
  googleRefreshToken: string;
  googleTokenExpiresAt: number; // 0 = desconhecido (token colado manualmente)
  emailEnabled: boolean;
  emailWebhookUrl: string;
}

const weekdays = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

export const defaultSettings: ISettings = Object.freeze({
  shouldConfirmBeforeCreate: true,
  requireCtrlToCreateNote: true,
  weekStart: "locale" as IWeekStartOption,

  wordsPerDot: DEFAULT_WORDS_PER_DOT,

  showWeeklyNote: false,
  weeklyNoteFormat: "",
  weeklyNoteTemplate: "",
  weeklyNoteFolder: "",

  localeOverride: "system-default",

  events: {},
  defaultEventColor: DEFAULT_EVENT_COLOR,
  defaultTimezone: getSystemTimezone(),
  defaultRemindBefore: 15,
  enableEventNotifications: true,
  googleSyncEnabled: false,
  googleClientId: "",
  googleCalendarId: "primary",
  googleClientSecret: "",
  googleAccessToken: "",
  googleRefreshToken: "",
  googleTokenExpiresAt: 0,
  emailEnabled: false,
  emailWebhookUrl: "",
}) as ISettings;

export function appHasPeriodicNotesPluginLoaded(): boolean {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const periodicNotes = (<any>window.app).plugins.getPlugin("periodic-notes");
  return periodicNotes && periodicNotes.settings?.weekly?.enabled;
}

export class CalendarSettingsTab extends PluginSettingTab {
  private plugin: CalendarPlugin;

  constructor(app: App, plugin: CalendarPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    this.containerEl.empty();

    if (!appHasDailyNotesPluginLoaded()) {
      this.containerEl.createDiv("settings-banner", (banner) => {
        banner.createEl("h3", {
          text: "⚠️ Daily Notes plugin not enabled",
        });
        banner.createEl("p", {
          cls: "setting-item-description",
          text:
            "The calendar is best used in conjunction with either the Daily Notes plugin or the Periodic Notes plugin (available in the Community Plugins catalog).",
        });
      });
    }

    this.containerEl.createEl("h3", {
      text: "General Settings",
    });
    this.addDotThresholdSetting();
    this.addWeekStartSetting();
    this.addConfirmCreateSetting();
    this.addRequireCtrlToCreateSetting();
    this.addShowWeeklyNoteSetting();

    if (
      this.plugin.options.showWeeklyNote &&
      !appHasPeriodicNotesPluginLoaded()
    ) {
      this.containerEl.createEl("h3", {
        text: "Weekly Note Settings",
      });
      this.containerEl.createEl("p", {
        cls: "setting-item-description",
        text:
          "Note: Weekly Note settings are moving. You are encouraged to install the 'Periodic Notes' plugin to keep the functionality in the future.",
      });
      this.addWeeklyNoteFormatSetting();
      this.addWeeklyNoteTemplateSetting();
      this.addWeeklyNoteFolderSetting();
    }

    this.containerEl.createEl("h3", {
      text: "Agenda / Events",
    });
    this.addDefaultTimezoneSetting();
    this.addDefaultColorSetting();
    this.addDefaultRemindSetting();
    this.addEnableNotificationsSetting();

    this.containerEl.createEl("h3", {
      text: "Integrações (opcional)",
    });
    this.containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Google Agenda requer um OAuth Client ID seu. Email requer webhook (n8n/EmailJS). Export .ics funciona offline.",
    });
    this.addGoogleSyncSetting();
    this.addEmailWebhookSetting();

    this.containerEl.createEl("h3", {
      text: "Advanced Settings",
    });
    this.addLocaleOverrideSetting();
  }

  addDotThresholdSetting(): void {
    new Setting(this.containerEl)
      .setName("Words per dot")
      .setDesc("How many words should be represented by a single dot?")
      .addText((textfield) => {
        textfield.setPlaceholder(String(DEFAULT_WORDS_PER_DOT));
        textfield.inputEl.type = "number";
        textfield.setValue(String(this.plugin.options.wordsPerDot));
        textfield.onChange(async (value) => {
          this.plugin.writeOptions(() => ({
            wordsPerDot: value !== "" ? Number(value) : undefined,
          }));
        });
      });
  }

  addWeekStartSetting(): void {
    const { moment } = window;

    const localizedWeekdays = moment.weekdays();
    const localeWeekStartNum = window._bundledLocaleWeekSpec.dow;
    const localeWeekStart = moment.weekdays()[localeWeekStartNum];

    new Setting(this.containerEl)
      .setName("Start week on:")
      .setDesc(
        "Choose what day of the week to start. Select 'Locale default' to use the default specified by moment.js"
      )
      .addDropdown((dropdown) => {
        dropdown.addOption("locale", `Locale default (${localeWeekStart})`);
        localizedWeekdays.forEach((day, i) => {
          dropdown.addOption(weekdays[i], day);
        });
        dropdown.setValue(this.plugin.options.weekStart);
        dropdown.onChange(async (value) => {
          this.plugin.writeOptions(() => ({
            weekStart: value as IWeekStartOption,
          }));
        });
      });
  }

  addConfirmCreateSetting(): void {
    new Setting(this.containerEl)
      .setName("Confirm before creating new note")
      .setDesc("Show a confirmation modal before creating a new note")
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.options.shouldConfirmBeforeCreate);
        toggle.onChange(async (value) => {
          this.plugin.writeOptions(() => ({
            shouldConfirmBeforeCreate: value,
          }));
        });
      });
  }

  addRequireCtrlToCreateSetting(): void {
    new Setting(this.containerEl)
      .setName("Exigir Ctrl para criar nota")
      .setDesc("Se ativo, clicar numa data sem Ctrl apenas seleciona o dia (para eventos). Segure Ctrl/Cmd para criar/abrir a daily note. Desative para voltar ao comportamento antigo.")
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.options.requireCtrlToCreateNote);
        toggle.onChange(async (value) => {
          this.plugin.writeOptions(() => ({
            requireCtrlToCreateNote: value,
          }));
        });
      });
  }

  addShowWeeklyNoteSetting(): void {
    new Setting(this.containerEl)
      .setName("Show week number")
      .setDesc("Enable this to add a column with the week number")
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.options.showWeeklyNote);
        toggle.onChange(async (value) => {
          this.plugin.writeOptions(() => ({ showWeeklyNote: value }));
          this.display(); // show/hide weekly settings
        });
      });
  }

  addWeeklyNoteFormatSetting(): void {
    new Setting(this.containerEl)
      .setName("Weekly note format")
      .setDesc("For more syntax help, refer to format reference")
      .addText((textfield) => {
        textfield.setValue(this.plugin.options.weeklyNoteFormat);
        textfield.setPlaceholder(DEFAULT_WEEK_FORMAT);
        textfield.onChange(async (value) => {
          this.plugin.writeOptions(() => ({ weeklyNoteFormat: value }));
        });
      });
  }

  addWeeklyNoteTemplateSetting(): void {
    new Setting(this.containerEl)
      .setName("Weekly note template")
      .setDesc(
        "Choose the file you want to use as the template for your weekly notes"
      )
      .addText((textfield) => {
        textfield.setValue(this.plugin.options.weeklyNoteTemplate);
        textfield.onChange(async (value) => {
          this.plugin.writeOptions(() => ({ weeklyNoteTemplate: value }));
        });
      });
  }

  addWeeklyNoteFolderSetting(): void {
    new Setting(this.containerEl)
      .setName("Weekly note folder")
      .setDesc("New weekly notes will be placed here")
      .addText((textfield) => {
        textfield.setValue(this.plugin.options.weeklyNoteFolder);
        textfield.onChange(async (value) => {
          this.plugin.writeOptions(() => ({ weeklyNoteFolder: value }));
        });
      });
  }

  addDefaultTimezoneSetting(): void {
    new Setting(this.containerEl)
      .setName("Fuso horário padrão")
      .setDesc("Usado ao criar novos eventos")
      .addDropdown((dropdown) => {
        COMMON_TIMEZONES.forEach((tz) => {
          dropdown.addOption(tz, tz === "system-default" ? `Sistema (${getSystemTimezone()})` : tz);
        });
        // permite valor custom
        if (!COMMON_TIMEZONES.includes(this.plugin.options.defaultTimezone)) {
          dropdown.addOption(this.plugin.options.defaultTimezone, this.plugin.options.defaultTimezone);
        }
        dropdown.setValue(this.plugin.options.defaultTimezone);
        dropdown.onChange(async (value) => {
          this.plugin.writeOptions(() => ({ defaultTimezone: value }));
        });
      });
  }

  addDefaultColorSetting(): void {
    new Setting(this.containerEl)
      .setName("Cor padrão do evento")
      .setDesc("Cor usada nos dots e na lista")
      .addColorPicker((cp) => {
        cp.setValue(this.plugin.options.defaultEventColor);
        cp.onChange(async (value) => {
          this.plugin.writeOptions(() => ({ defaultEventColor: value }));
        });
      });
  }

  addDefaultRemindSetting(): void {
    new Setting(this.containerEl)
      .setName("Lembrete padrão")
      .setDesc("Quanto tempo antes notificar")
      .addDropdown((d) => {
        d.addOption("0", "Na hora");
        d.addOption("5", "5 min antes");
        d.addOption("15", "15 min antes");
        d.addOption("30", "30 min antes");
        d.addOption("60", "1 hora antes");
        d.addOption("1440", "1 dia antes");
        d.setValue(String(this.plugin.options.defaultRemindBefore));
        d.onChange(async (v) => this.plugin.writeOptions(() => ({ defaultRemindBefore: Number(v) })));
      });
  }

  addEnableNotificationsSetting(): void {
    new Setting(this.containerEl)
      .setName("Ativar notificações toast")
      .setDesc("Mostra toast elegante quando o evento está próximo")
      .addToggle((t) => {
        t.setValue(this.plugin.options.enableEventNotifications);
        t.onChange(async (v) => this.plugin.writeOptions(() => ({ enableEventNotifications: v })));
      });
  }

  addGoogleSyncSetting(): void {
    new Setting(this.containerEl)
      .setName("Google Agenda - ativar")
      .setDesc("Quando ativo, sincroniza via Google Calendar API v3. Export .ics funciona offline.")
      .addToggle((t) => {
        t.setValue(this.plugin.options.googleSyncEnabled);
        t.onChange(async (v) => {
          this.plugin.writeOptions(() => ({ googleSyncEnabled: v }));
          this.display();
        });
      });
    if (this.plugin.options.googleSyncEnabled) {
      new Setting(this.containerEl)
        .setName("Google Client ID")
        .setDesc("Crie em console.cloud.google.com > APIs & Services > Credenciais (OAuth 2.0 Client ID - Desktop app)")
        .addText((tf) => {
          tf.setPlaceholder("123...apps.googleusercontent.com");
          tf.setValue(this.plugin.options.googleClientId);
          tf.onChange(async (v) => this.plugin.writeOptions(() => ({ googleClientId: v.trim() })));
        });
      new Setting(this.containerEl)
        .setName("Calendar ID")
        .setDesc("Normalmente 'primary' ou email do calendário compartilhado")
        .addText((tf) => {
          tf.setValue(this.plugin.options.googleCalendarId);
          tf.onChange(async (v) => this.plugin.writeOptions(() => ({ googleCalendarId: v })));
        });
      new Setting(this.containerEl)
        .setName("Google Client Secret")
        .setDesc("Exibido junto do Client ID no Google Cloud")
        .addText((tf) => {
          tf.inputEl.type = "password";
          tf.setValue(this.plugin.options.googleClientSecret);
          tf.onChange(async (v) => this.plugin.writeOptions(() => ({ googleClientSecret: v.trim() })));
        });
      new Setting(this.containerEl)
        .setName("Acesso ao Google")
        .setDesc(
          this.plugin.options.googleRefreshToken
            ? "Autorizado. O acesso é renovado automaticamente."
            : "Abre o navegador para autorizar (somente no desktop)."
        )
        .addButton((btn) => {
          btn.setButtonText("Autorizar no Google");
          btn.onClick(async () => {
            const { googleClientId, googleClientSecret } = this.plugin.options;
            if (!googleClientId || !googleClientSecret) {
              new Notice("Configure o Client ID e o Client Secret primeiro");
              return;
            }
            btn.setDisabled(true).setButtonText("Aguardando o navegador...");
            try {
              const tokens = await authorizeGoogle(googleClientId, googleClientSecret);
              await this.plugin.writeOptions(() => tokens);
              new Notice("Google autorizado ✓");
            } catch (e) {
              new Notice(`Falha ao autorizar: ${(e as Error).message}`);
            }
            this.display();
          });
        })
        .addButton((btn) => {
          btn.setButtonText("Validar");
          btn.onClick(async () => {
            let ok = false;
            try {
              const token = await getValidAccessToken(this.plugin.options, (tokens) => {
                void this.plugin.writeOptions(() => tokens);
              });
              ok = !!token && (await validateGoogleToken(token));
            } catch (e) {
              console.error("[Calendar] Falha ao validar acesso ao Google", e);
            }
            new Notice(ok ? "Acesso válido ✓" : "Acesso inválido ou expirado");
          });
        });
      new Setting(this.containerEl)
        .setName("Access Token manual (alternativa)")
        .setDesc("Para uso sem autorização pelo navegador. Expira em cerca de 1 hora e substitui a autorização acima.")
        .addText((tf) => {
          tf.setPlaceholder("ya29.a0Af...");
          tf.inputEl.type = "password";
          tf.setValue(this.plugin.options.googleRefreshToken ? "" : this.plugin.options.googleAccessToken);
          tf.onChange(async (v) =>
            this.plugin.writeOptions(() => ({
              googleAccessToken: v.trim(),
              googleRefreshToken: "",
              googleTokenExpiresAt: 0,
            }))
          );
        });
      this.containerEl.createEl("p", {
        cls: "setting-item-description",
        text: this.app.secretStorage
          ? "O Client Secret e os tokens ficam no cofre de segredos do Obsidian, fora do data.json."
          : "Atenção: nesta versão do Obsidian (anterior à 1.11.4) o Client Secret e os tokens ficam em texto puro no data.json. Evite versionar ou compartilhar esse arquivo.",
      });
    }
  }

  addEmailWebhookSetting(): void {
    new Setting(this.containerEl)
      .setName("Email webhook - ativar")
      .setDesc("Envia lembrete via POST para webhook (n8n, Make, EmailJS)")
      .addToggle((t) => {
        t.setValue(this.plugin.options.emailEnabled);
        t.onChange(async (v) => {
          this.plugin.writeOptions(() => ({ emailEnabled: v }));
          this.display();
        });
      });
    if (this.plugin.options.emailEnabled) {
      new Setting(this.containerEl)
        .setName("Webhook URL")
        .setDesc("POST JSON {subject, text, event}")
        .addText((tf) => {
          tf.setPlaceholder("https://n8n.exemplo.com/webhook/...");
          tf.setValue(this.plugin.options.emailWebhookUrl);
          tf.onChange(async (v) => this.plugin.writeOptions(() => ({ emailWebhookUrl: v })));
        });
    }
  }

  addLocaleOverrideSetting(): void {
    const { moment } = window;

    const sysLocale = navigator.language?.toLowerCase();

    new Setting(this.containerEl)
      .setName("Override locale:")
      .setDesc(
        "Set this if you want to use a locale different from the default"
      )
      .addDropdown((dropdown) => {
        dropdown.addOption("system-default", `Same as system (${sysLocale})`);
        moment.locales().forEach((locale) => {
          dropdown.addOption(locale, locale);
        });
        dropdown.setValue(this.plugin.options.localeOverride);
        dropdown.onChange(async (value) => {
          this.plugin.writeOptions(() => ({
            localeOverride: value as ILocaleOverride,
          }));
        });
      });
  }
}
