/** @jest-environment node */
import { createHash, webcrypto } from "crypto";
import http from "http";
import { requestUrl } from "obsidian";
import { authorizeGoogle, getValidAccessToken } from "../googleAuth";

const mockRequest = requestUrl as unknown as jest.Mock;
const open = jest.fn();

beforeAll(() => {
  Object.assign(globalThis, {
    window: { require: () => http, open, setTimeout },
  });
  if (!globalThis.crypto) Object.assign(globalThis, { crypto: webcrypto });
});
beforeEach(() => {
  mockRequest.mockReset();
  open.mockReset();
});

const get = (url: string) =>
  new Promise<number>((resolve, reject) => {
    http.get(url, (res) => resolve(res.resume().statusCode)).on("error", reject);
  });
const creds = {
  googleClientId: "id",
  googleClientSecret: "secret",
  googleAccessToken: "antigo",
  googleRefreshToken: "refresh",
  googleTokenExpiresAt: 0,
};

it("autoriza pelo redirect local com PKCE e ignora state errado", async () => {
  mockRequest.mockResolvedValue({
    status: 200,
    json: { access_token: "a", refresh_token: "r", expires_in: 3600 },
  });
  let authUrl: URL;
  let wrongStateStatus: number;
  open.mockImplementation(async (url: string) => {
    authUrl = new URL(url);
    const redirect = authUrl.searchParams.get("redirect_uri");
    wrongStateStatus = await get(`${redirect}/?code=falso&state=x`);
    await get(`${redirect}/?code=abc&state=${authUrl.searchParams.get("state")}`);
  });

  const tokens = await authorizeGoogle("id", "secret");

  expect(tokens).toMatchObject({ googleAccessToken: "a", googleRefreshToken: "r" });
  expect(wrongStateStatus).toBe(404);
  const body = new URLSearchParams(mockRequest.mock.calls[0][0].body);
  expect(body.get("code")).toBe("abc");
  expect(createHash("sha256").update(body.get("code_verifier")).digest("base64url")).toBe(
    authUrl.searchParams.get("code_challenge")
  );
});

it("falha quando o usuário nega o acesso", async () => {
  open.mockImplementation((url: string) => {
    const p = new URL(url).searchParams;
    void get(`${p.get("redirect_uri")}/?error=access_denied&state=${p.get("state")}`);
  });
  await expect(authorizeGoogle("id", "secret")).rejects.toThrow("access_denied");
});

it("renova o token expirado e mantém o refresh token", async () => {
  mockRequest.mockResolvedValue({ status: 200, json: { access_token: "novo", expires_in: 3600 } });
  const save = jest.fn();
  expect(await getValidAccessToken(creds, save)).toBe("novo");
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ googleAccessToken: "novo", googleRefreshToken: "refresh" })
  );
});

it("não renova token válido nem token colado manualmente", async () => {
  const valid = { ...creds, googleTokenExpiresAt: Date.now() + 3600 * 1000 };
  expect(await getValidAccessToken(valid, jest.fn())).toBe("antigo");
  expect(await getValidAccessToken({ ...creds, googleRefreshToken: "" }, jest.fn())).toBe("antigo");
  expect(mockRequest).not.toHaveBeenCalled();
});

it("propaga o erro do Google ao renovar", async () => {
  mockRequest.mockResolvedValue({ status: 400, json: { error: "invalid_grant" } });
  await expect(getValidAccessToken(creds, jest.fn())).rejects.toThrow("invalid_grant");
});
