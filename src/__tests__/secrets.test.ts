import type { App } from "obsidian";
import { extractSecrets, readSecrets } from "src/secrets";
import { getDefaultSettings } from "src/testUtils/settings";

function makeApp(): App {
  const values = new Map<string, string>();
  return {
    secretStorage: {
      getSecret: (id: string) => values.get(id) ?? null,
      setSecret: (id: string, value: string) => values.set(id, value),
    },
  } as unknown as App;
}
const options = getDefaultSettings({ googleAccessToken: "a", googleRefreshToken: "r" });

it("tira os segredos do data.json e os recupera do cofre", () => {
  const app = makeApp();
  const data = extractSecrets(app, options);
  expect(data).toMatchObject({ googleAccessToken: "", googleRefreshToken: "" });
  expect(options.googleAccessToken).toBe("a");
  expect(readSecrets(app, data)).toEqual({ googleAccessToken: "a", googleRefreshToken: "r" });
});

it("apaga do cofre um segredo removido", () => {
  const app = makeApp();
  extractSecrets(app, options);
  const data = extractSecrets(app, { ...options, googleAccessToken: "" });
  expect(readSecrets(app, data)).toEqual({ googleRefreshToken: "r" });
});

it("mantém os segredos no data.json se não há cofre ou se ele falha", () => {
  const broken = {
    secretStorage: {
      getSecret: () => null,
      setSecret: () => {
        throw new Error("falhou");
      },
    },
  } as unknown as App;
  const log = jest.spyOn(console, "error").mockImplementation();
  expect(extractSecrets({} as App, options).googleAccessToken).toBe("a");
  expect(extractSecrets(broken, options).googleAccessToken).toBe("a");
  log.mockRestore();
});
