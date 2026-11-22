import { afterEach, describe, expect, it, vi } from "vitest";

import {
  qutisCreateTurn,
  qutisGetTurn,
  qutisHealth,
  resolveQutisConfig,
} from "./qutis-client.js";

describe("resolveQutisConfig", () => {
  afterEach(() => {
    delete process.env.QUTIS_API_URL;
    delete process.env.QUTIS_AGENT_API_KEY;
  });

  it("strips trailing slash from apiUrl", () => {
    expect(resolveQutisConfig({ apiUrl: "http://localhost:8000/" }).apiUrl).toBe(
      "http://localhost:8000",
    );
  });
});

describe("qutisHealth", () => {
  it("parses ok response", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '{"status":"ok"}',
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await qutisHealth({ apiUrl: "http://127.0.0.1:8000" });
    expect(result.status).toBe("ok");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/health",
      expect.objectContaining({ signal: undefined }),
    );

    vi.unstubAllGlobals();
  });
});

describe("qutisCreateTurn", () => {
  it("sends bearer and body", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        '{"request_id":"r1","case_id":"c1","client_id":"openclaw:1","status":"queued"}',
    });
    vi.stubGlobal("fetch", fetchMock);

    await qutisCreateTurn(
      { apiUrl: "http://127.0.0.1:8000", apiKey: "sekret" },
      { client_id: "openclaw:1", text: "hi" },
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer sekret",
    );
    expect(JSON.parse(init.body as string).source).toBe("clawtis");

    vi.unstubAllGlobals();
  });
});

describe("qutisGetTurn", () => {
  it("encodes request id", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        '{"request_id":"a/b","case_id":"c","client_id":"x","status":"done","text":"ok"}',
    });
    vi.stubGlobal("fetch", fetchMock);

    await qutisGetTurn({ apiUrl: "http://127.0.0.1:8000" }, "a/b");
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://127.0.0.1:8000/v1/agents/turns/a%2Fb",
    );

    vi.unstubAllGlobals();
  });
});