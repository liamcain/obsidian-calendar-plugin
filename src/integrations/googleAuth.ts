/**
 * OAuth2 do Google para apps desktop: redirect em 127.0.0.1 + PKCE.
 * (o antigo fluxo de copiar e colar o código, "oob", foi desativado pelo Google)
 * Docs: https://developers.google.com/identity/protocols/oauth2/native-app
 */

import { Platform, requestUrl } from "obsidian";
import type { IncomingMessage, ServerResponse } from "http";
import type { AddressInfo } from "net";

const SCOPE = "https://www.googleapis.com/auth/calendar.events";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const AUTH_TIMEOUT_MS = 5 * 60 * 1000;
const EXPIRY_MARGIN_MS = 60 * 1000;

export interface GoogleCredentials {
  googleClientId: string;
  googleClientSecret: string;
  googleAccessToken: string;
  googleRefreshToken: string;
  googleTokenExpiresAt: number; // 0 = desconhecido (token colado manualmente)
}

export type GoogleTokens = Pick<
  GoogleCredentials,
  "googleAccessToken" | "googleRefreshToken" | "googleTokenExpiresAt"
>;

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function randomString(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export function buildGoogleAuthUrl(
  clientId: string,
  redirectUri: string,
  state: string,
  codeChallenge: string
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${params.toString()}`;
}

async function requestTokens(
  params: Record<string, string>,
  currentRefreshToken = ""
): Promise<GoogleTokens> {
  const res = await requestUrl({
    url: TOKEN_URL,
    method: "POST",
    contentType: "application/x-www-form-urlencoded",
    body: new URLSearchParams(params).toString(),
    throw: false,
  });
  let data: Record<string, string | number> = {};
  try {
    data = res.json;
  } catch {
    // resposta sem JSON: cai no erro abaixo
  }
  if (res.status !== 200 || !data?.access_token) {
    throw new Error(String(data?.error_description || data?.error || `HTTP ${res.status}`));
  }
  return {
    googleAccessToken: String(data.access_token),
    // ao renovar, o Google normalmente não devolve outro refresh_token
    googleRefreshToken: String(data.refresh_token || currentRefreshToken),
    googleTokenExpiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
}

/** Abre o navegador, espera o redirect local e troca o código por tokens. */
export async function authorizeGoogle(
  clientId: string,
  clientSecret: string
): Promise<GoogleTokens> {
  if (!Platform.isDesktopApp) {
    throw new Error("A autorização só funciona no desktop");
  }
  // Carregado sob demanda: módulos do Node não existem no mobile
  const http = (window as unknown as { require: (m: "http") => typeof import("http") }).require("http");

  const state = randomString();
  const verifier = randomString();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = base64Url(new Uint8Array(digest));

  const server = http.createServer();
  let timer = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const code = await new Promise<string>((resolve, reject) => {
      timer = window.setTimeout(
        () => reject(new Error("Tempo esgotado aguardando a autorização")),
        AUTH_TIMEOUT_MS
      );
      server.on("request", (req: IncomingMessage, res: ServerResponse) => {
        const params = new URL(req.url ?? "/", redirectUri).searchParams;
        // ignora favicon e qualquer pedido que não seja a nossa autorização
        if (params.get("state") !== state) {
          res.writeHead(404).end();
          return;
        }
        const received = params.get("code");
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", Connection: "close" });
        res.end(
          received
            ? "Autorizado. Pode fechar esta aba e voltar ao Obsidian."
            : "Autorização não concedida. Pode fechar esta aba."
        );
        if (received) resolve(received);
        else reject(new Error(params.get("error") || "Autorização não concedida"));
      });
      window.open(buildGoogleAuthUrl(clientId, redirectUri, state, challenge), "_blank");
    });

    return await requestTokens({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    });
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

/** Token pronto para uso; renova e salva quando está para expirar. */
export async function getValidAccessToken(
  creds: GoogleCredentials,
  save: (tokens: GoogleTokens) => void
): Promise<string> {
  const isFresh =
    creds.googleAccessToken && creds.googleTokenExpiresAt > Date.now() + EXPIRY_MARGIN_MS;
  if (isFresh || !creds.googleRefreshToken) return creds.googleAccessToken;

  const tokens = await requestTokens(
    {
      client_id: creds.googleClientId,
      client_secret: creds.googleClientSecret,
      refresh_token: creds.googleRefreshToken,
      grant_type: "refresh_token",
    },
    creds.googleRefreshToken
  );
  save(tokens);
  return tokens.googleAccessToken;
}
