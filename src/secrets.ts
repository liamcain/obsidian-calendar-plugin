import type { App } from "obsidian";
import type { ISettings } from "src/settings";

// Campos que não devem ficar em texto puro no data.json
const SECRET_IDS = {
  googleClientSecret: "calendar-google-client-secret",
  googleAccessToken: "calendar-google-access-token",
  googleRefreshToken: "calendar-google-refresh-token",
} as const;

type SecretKey = keyof typeof SECRET_IDS;
const SECRET_KEYS = Object.keys(SECRET_IDS) as SecretKey[];

/**
 * Move os segredos para o cofre do Obsidian (1.11.4+) e devolve os dados a
 * gravar no data.json. Sem cofre, os segredos continuam no data.json.
 */
export function extractSecrets(app: App, options: ISettings): ISettings {
  const data = { ...options };
  if (!app.secretStorage) return data;
  for (const key of SECRET_KEYS) {
    const value = options[key] || "";
    try {
      if ((app.secretStorage.getSecret(SECRET_IDS[key]) || "") !== value) {
        app.secretStorage.setSecret(SECRET_IDS[key], value);
      }
      // só apaga do data.json depois de confirmar que foi guardado
      if ((app.secretStorage.getSecret(SECRET_IDS[key]) || "") === value) data[key] = "";
    } catch (e) {
      console.error("[Calendar] Falha ao guardar segredo", e);
    }
  }
  return data;
}

/** Lê os segredos do cofre; um valor ainda presente no data.json tem prioridade. */
export function readSecrets(app: App, data: Partial<ISettings>): Partial<ISettings> {
  const secrets: Partial<ISettings> = {};
  for (const key of SECRET_KEYS) {
    const value = data[key] || app.secretStorage?.getSecret(SECRET_IDS[key]);
    if (value) secrets[key] = value;
  }
  return secrets;
}
