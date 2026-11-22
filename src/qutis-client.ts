/**
 * Minimal HTTP client for the Qutis Agent API (openapi/qutis-agent.yaml).
 */

export type QutisClientConfig = {
  apiUrl?: string;
  apiKey?: string;
};

export type AgentTurnCreateBody = {
  client_id: string;
  case_id?: string;
  text?: string;
  image_base64?: string;
  image_mime_type?: string;
  source?: string;
  username?: string;
};

export type AgentTurnCreateResponse = {
  request_id: string;
  case_id: string;
  client_id: string;
  status: "queued";
};

export type AgentTurnStatus =
  | "queued"
  | "running"
  | "done"
  | "failed"
  | "unknown";

export type AgentTurnStatusResponse = {
  request_id: string;
  case_id: string;
  client_id: string;
  status: AgentTurnStatus;
  text?: string | null;
  kind?: string | null;
  error?: string | null;
};

export class QutisApiError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string) {
    super(`Qutis API ${status}: ${body.slice(0, 500)}`);
    this.name = "QutisApiError";
    this.status = status;
    this.body = body;
  }
}

export function resolveQutisConfig(
  config: QutisClientConfig,
): { apiUrl: string; apiKey: string } {
  const apiUrl = (
    config.apiUrl ??
    process.env.QUTIS_API_URL ??
    "https://dermascan-api-staging-plivf742uq-ew.a.run.app"
  )
    .trim()
    .replace(/\/$/, "");
  const apiKey = (config.apiKey ?? process.env.QUTIS_AGENT_API_KEY ?? "").trim();
  return { apiUrl, apiKey };
}

function authHeaders(apiKey: string): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

export async function qutisHealth(
  config: QutisClientConfig,
  signal?: AbortSignal,
): Promise<{ status: string }> {
  const { apiUrl } = resolveQutisConfig(config);
  const res = await fetch(`${apiUrl}/health`, { signal });
  const text = await res.text();
  if (!res.ok) {
    throw new QutisApiError(res.status, text);
  }
  return JSON.parse(text) as { status: string };
}

export async function qutisCreateTurn(
  config: QutisClientConfig,
  body: AgentTurnCreateBody,
  signal?: AbortSignal,
): Promise<AgentTurnCreateResponse> {
  const { apiUrl, apiKey } = resolveQutisConfig(config);
  const res = await fetch(`${apiUrl}/v1/agents/turns`, {
    method: "POST",
    headers: {
      ...authHeaders(apiKey),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ...body,
      source: body.source ?? "clawtis",
    }),
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new QutisApiError(res.status, text);
  }
  return JSON.parse(text) as AgentTurnCreateResponse;
}

export async function qutisGetTurn(
  config: QutisClientConfig,
  requestId: string,
  signal?: AbortSignal,
): Promise<AgentTurnStatusResponse> {
  const { apiUrl, apiKey } = resolveQutisConfig(config);
  const rid = encodeURIComponent(requestId.trim());
  const res = await fetch(`${apiUrl}/v1/agents/turns/${rid}`, {
    headers: authHeaders(apiKey),
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new QutisApiError(res.status, text);
  }
  return JSON.parse(text) as AgentTurnStatusResponse;
}

export async function qutisWaitForTurn(
  config: QutisClientConfig,
  requestId: string,
  options: {
    pollIntervalMs?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  } = {},
): Promise<AgentTurnStatusResponse> {
  const pollIntervalMs = options.pollIntervalMs ?? 2000;
  const timeoutMs = options.timeoutMs ?? 180_000;
  const started = Date.now();

  for (;;) {
    options.signal?.throwIfAborted();
    const status = await qutisGetTurn(config, requestId, options.signal);
    if (status.status === "done" || status.status === "failed") {
      return status;
    }
    if (Date.now() - started >= timeoutMs) {
      return { ...status, error: status.error ?? "poll timeout" };
    }
    await sleep(pollIntervalMs, options.signal);
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(), ms);
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        reject(signal.reason ?? new Error("aborted"));
        return;
      }
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(signal.reason ?? new Error("aborted"));
        },
        { once: true },
      );
    }
  });
}