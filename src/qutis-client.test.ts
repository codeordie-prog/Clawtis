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

describe("resolveQutisConfig validation", () => {
  afterEach(() => {
    delete process.env.QUTIS_API_URL;
  });

  it("requires apiUrl", () => {
    expect(() => resolveQutisConfig({})).toThrow(/not configured/);
  });

  it("rejects plain http to a remote host", () => {
    expect(() => resolveQutisConfig({ apiUrl: "http://example.com" })).toThrow(
      /must use https/,
    );
  });

  it("allows https and http localhost", () => {
    expect(resolveQutisConfig({ apiUrl: "https://example.com/" }).apiUrl).toBe(
      "https://example.com",
    );
    expect(resolveQutisConfig({ apiUrl: "http://127.0.0.1:8000" }).apiUrl).toBe(
      "http://127.0.0.1:8000",
    );
  });
});

describe("non-JSON responses", () => {
  it("raises a QutisApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => "<html>proxy error</html>",
      }),
    );
    await expect(qutisHealth({ apiUrl: "https://example.com" })).rejects.toThrow(
      /Expected JSON/,
    );
    vi.unstubAllGlobals();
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
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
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