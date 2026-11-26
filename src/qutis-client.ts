/**
 * Minimal HTTP client for the Qutis Agent API (openapi/qutis-agent.yaml).
 */

export type QutisClientConfig = {
  apiUrl?: string;
  apiKey?: string;
  requestTimeoutSeconds?: number;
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

export const DEFAULT_REQUEST_TIMEOUT_SECONDS = 30;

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

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * Resolve and validate config. apiUrl is required (no hidden default) and must
 * use https, except plain http to a loopback host for local development.
 */
export function resolveQutisConfig(
  config: QutisClientConfig,
): { apiUrl: string; apiKey: string; requestTimeoutMs: number } {
  const rawUrl = (config.apiUrl ?? process.env.QUTIS_API_URL ?? "").trim();
  if (!rawUrl) {
    throw new Error(
      "Qutis apiUrl is not configured. Set plugins.entries.clawtis.config.apiUrl or QUTIS_API_URL.",
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Qutis apiUrl is not a valid URL: ${rawUrl}`);
  }
  const isLoopback = LOOPBACK_HOSTS.has(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback)) {
    throw new Error(
      "Qutis apiUrl must use https (plain http is only allowed for localhost).",
    );
  }
  const apiUrl = rawUrl.replace(/\/+$/, "");
  const apiKey = (config.apiKey ?? process.env.QUTIS_AGENT_API_KEY ?? "").trim();
  const seconds = config.requestTimeoutSeconds ?? DEFAULT_REQUEST_TIMEOUT_SECONDS;
  const requestTimeoutMs = Math.min(300, Math.max(1, seconds)) * 1000;
  return { apiUrl, apiKey, requestTimeoutMs };
}

function authHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

/** Combine the caller's cancellation signal with a per-request timeout. */
function requestSignal(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function readJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!res.ok) {
    throw new QutisApiError(res.status, text);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new QutisApiError(res.status, `Expected JSON but got: ${text}`);
  }
}

export async function qutisHealth(
  config: QutisClientConfig,
  signal?: AbortSignal,
): Promise<{ status: string }> {
  const { apiUrl, requestTimeoutMs } = resolveQutisConfig(config);
  const res = await fetch(`${apiUrl}/health`, {
    signal: requestSignal(requestTimeoutMs, signal),
  });
  return readJson<{ status: string }>(res);
}

export async function qutisCreateTurn(
  config: QutisClientConfig,
  body: AgentTurnCreateBody,
  signal?: AbortSignal,
): Promise<AgentTurnCreateResponse> {
  const { apiUrl, apiKey, requestTimeoutMs } = resolveQutisConfig(config);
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
    signal: requestSignal(requestTimeoutMs, signal),
  });
  return readJson<AgentTurnCreateResponse>(res);
}

export async function qutisGetTurn(
  config: QutisClientConfig,
  requestId: string,
  signal?: AbortSignal,
): Promise<AgentTurnStatusResponse> {
  const { apiUrl, apiKey, requestTimeoutMs } = resolveQutisConfig(config);
  const rid = encodeURIComponent(requestId.trim());
  const res = await fetch(`${apiUrl}/v1/agents/turns/${rid}`, {
    headers: authHeaders(apiKey),
    signal: requestSignal(requestTimeoutMs, signal),
  });
  return readJson<AgentTurnStatusResponse>(res);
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
  const timeoutMs = options.timeoutMs ?? 600_000;
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    options.signal?.throwIfAborted();
    const status = await qutisGetTurn(config, requestId, options.signal);
    if (status.status === "done" || status.status === "failed") {
      return status;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return { ...status, error: status.error ?? "poll timeout" };
    }
    await sleep(Math.min(pollIntervalMs, remaining), options.signal);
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
