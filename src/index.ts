import { defineToolPlugin } from "openclaw/plugin-sdk/tool-plugin";
import { Type } from "typebox";

import {
  defaultAllowedImageDirs,
  loadImageFromPath,
  normalizeInlineImage,
} from "./image-attach.js";
import { toTurnToolResult } from "./turn-response.js";
import {
  qutisCreateTurn,
  qutisGetTurn,
  qutisHealth,
  qutisWaitForTurn,
  resolveQutisConfig,
  type AgentTurnCreateBody,
  type QutisClientConfig,
} from "./qutis-client.js";

const turnOutputSchema = Type.Object(
  {
    request_id: Type.String(),
    case_id: Type.String(),
    client_id: Type.String(),
    status: Type.String(),
    text: Type.Optional(Type.String()),
    kind: Type.Optional(Type.String()),
    error: Type.Optional(Type.String()),
    next_action: Type.Optional(
      Type.String({
        description:
          "When still queued, call qutis_wait_for_turn with the same request_id.",
      }),
    ),
  },
  { additionalProperties: false },
);

const configSchema = Type.Object(
  {
    apiUrl: Type.Optional(
      Type.String({
        description:
          "Qutis API base URL (no trailing slash). Falls back to QUTIS_API_URL.",
      }),
    ),
    apiKey: Type.Optional(
      Type.String({
        description:
          "Bearer token for /v1/agents/*. Falls back to QUTIS_AGENT_API_KEY.",
      }),
    ),
    defaultClientId: Type.Optional(
      Type.String({
        description:
          "Default client_id when a tool omits it, e.g. openclaw:default",
      }),
    ),
    defaultPollIntervalSeconds: Type.Optional(
      Type.Integer({
        description: "Default seconds between polls when waiting for Qutis.",
        minimum: 1,
        maximum: 60,
        default: 2,
      }),
    ),
    requestTimeoutSeconds: Type.Optional(
      Type.Integer({
        description: "Timeout for each HTTP request to the Qutis API.",
        minimum: 1,
        maximum: 300,
        default: 30,
      }),
    ),
    allowedImageDirs: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "Directories image_path may read from. Defaults to the gateway media folders (or QUTIS_IMAGE_DIRS).",
      }),
    ),
  },
  { additionalProperties: false },
);

type PluginConfig = QutisClientConfig & {
  defaultClientId?: string;
  defaultPollIntervalSeconds?: number;
  allowedImageDirs?: string[];
};

type SendParams = {
  text?: string;
  client_id?: string;
  case_id?: string;
  image_path?: string;
  image_base64?: string;
  image_mime_type?: string;
  wait_for_reply?: boolean;
  timeout_seconds?: number;
  poll_interval_seconds?: number;
};

async function buildTurnBody(
  params: SendParams,
  config: PluginConfig,
): Promise<AgentTurnCreateBody> {
  const text = params.text?.trim() || undefined;
  let image_base64: string | undefined;
  let image_mime_type: string | undefined;

  if (params.image_path?.trim()) {
    if (params.image_base64?.trim()) {
      throw new Error("Use either image_path or image_base64, not both.");
    }
    const prepared = await loadImageFromPath(
      params.image_path,
      params.image_mime_type,
      config.allowedImageDirs?.length
        ? config.allowedImageDirs
        : defaultAllowedImageDirs(),
    );
    image_base64 = prepared.image_base64;
    image_mime_type = prepared.image_mime_type;
  } else if (params.image_base64?.trim()) {
    const prepared = normalizeInlineImage(
      params.image_base64,
      params.image_mime_type,
    );
    image_base64 = prepared.image_base64;
    image_mime_type = prepared.image_mime_type;
  }

  if (!text && !image_base64) {
    throw new Error("Provide text and/or image_path (or image_base64).");
  }

  return {
    client_id: "",
    text,
    image_base64,
    image_mime_type,
  };
}

function pollIntervalMs(
  config: PluginConfig,
  pollIntervalSeconds?: number,
): number {
  const sec =
    pollIntervalSeconds ??
    config.defaultPollIntervalSeconds ??
    2;
  return Math.min(60, Math.max(1, sec)) * 1000;
}

function waitHint(requestId: string, intervalSec: number): string {
  return (
    `Qutis turn is queued. Call qutis_wait_for_turn with request_id="${requestId}" ` +
    `and poll_interval_seconds=${intervalSec} (or qutis_get_turn for a single snapshot).`
  );
}

export default defineToolPlugin({
  id: "clawtis",
  name: "Clawtis",
  description:
    "Talk to Qutis (dermatology orchestrator) via the Agent API: enqueue turns and poll replies.",
  configSchema,
  tools: (tool) => [
    tool({
      name: "qutis_health",
      label: "Qutis health",
      description: "Check that the Qutis API is reachable (GET /health).",
      workspaceAccess: false,
      parameters: Type.Object({}, { additionalProperties: false }),
      outputSchema: Type.Object(
        {
          status: Type.String(),
          apiUrl: Type.String(),
        },
        { additionalProperties: false },
      ),
      async execute(_params, config, context) {
        context.signal?.throwIfAborted();
        const { apiUrl } = resolveQutisConfig(config);
        const health = await qutisHealth(config, context.signal);
        return { status: health.status, apiUrl };
      },
    }),
    tool({
      name: "qutis_send_message",
      label: "Qutis send message",
      description:
        "Enqueue text and/or an image to Qutis. Use image_path for files the user attached locally. " +
        "With wait_for_reply false, use qutis_wait_for_turn to poll by request_id.",
      workspaceAccess: "execute",
      parameters: Type.Object(
        {
          text: Type.Optional(
            Type.String({ description: "User message (optional if image sent)." }),
          ),
          image_path: Type.Optional(
            Type.String({
              description:
                "Absolute path to a JPEG/PNG/GIF/WebP chat attachment inside the gateway media folder. Other paths are rejected.",
            }),
          ),
          image_base64: Type.Optional(
            Type.String({
              description: "Raw base64 image when path is unavailable.",
            }),
          ),
          image_mime_type: Type.Optional(
            Type.String({ description: "MIME type when not inferable from path." }),
          ),
          client_id: Type.Optional(
            Type.String({
              description:
                "Stable client id (openclaw:<session>). Uses plugin defaultClientId when omitted.",
            }),
          ),
          case_id: Type.Optional(
            Type.String({ description: "Reuse prior case_id for multi-turn chat." }),
          ),
          wait_for_reply: Type.Optional(
            Type.Boolean({
              description:
                "When true, this tool polls until done/failed. When false, poll with qutis_wait_for_turn.",
              default: true,
            }),
          ),
          poll_interval_seconds: Type.Optional(
            Type.Integer({
              description: "Seconds between GET polls while waiting.",
              minimum: 1,
              maximum: 60,
              default: 2,
            }),
          ),
          timeout_seconds: Type.Optional(
            Type.Integer({
              description:
                "Max wait when wait_for_reply is true (product/rules reviews can take several minutes).",
              minimum: 5,
              maximum: 600,
              default: 600,
            }),
          ),
        },
        { additionalProperties: false },
      ),
      outputSchema: turnOutputSchema,
      async execute(params, config, context) {
        context.signal?.throwIfAborted();
        const cfg = config as PluginConfig;
        const clientId =
          params.client_id?.trim() || cfg.defaultClientId?.trim();
        if (!clientId) {
          throw new Error(
            "client_id is required (pass it or set defaultClientId in plugin config)",
          );
        }
        const partial = await buildTurnBody(params, cfg);
        const created = await qutisCreateTurn(
          config,
          {
            ...partial,
            client_id: clientId,
            case_id: params.case_id?.trim() || undefined,
          },
          context.signal,
        );
        const intervalSec = Math.round(pollIntervalMs(cfg, params.poll_interval_seconds) / 1000);
        const wait =
          params.wait_for_reply !== undefined ? params.wait_for_reply : true;
        if (!wait) {
          return toTurnToolResult(
            {
              ...created,
              status: "queued",
            },
            { next_action: waitHint(created.request_id, intervalSec) },
          );
        }
        const timeoutMs = (params.timeout_seconds ?? 600) * 1000;
        const final = await qutisWaitForTurn(config, created.request_id, {
          timeoutMs,
          pollIntervalMs: pollIntervalMs(cfg, params.poll_interval_seconds),
          signal: context.signal,
        });
        return toTurnToolResult(final);
      },
    }),
    tool({
      name: "qutis_get_turn",
      label: "Qutis get turn",
      description:
        "Single poll: fetch current status for request_id (no looping). " +
        "For automatic polling every N seconds, use qutis_wait_for_turn.",
      workspaceAccess: false,
      parameters: Type.Object(
        {
          request_id: Type.String({ description: "Turn id from qutis_send_message." }),
        },
        { additionalProperties: false },
      ),
      outputSchema: turnOutputSchema,
      async execute({ request_id }, config, context) {
        context.signal?.throwIfAborted();
        const turn = await qutisGetTurn(config, request_id, context.signal);
        const intervalSec = Math.round(
          pollIntervalMs(config as PluginConfig) / 1000,
        );
        const extra =
          turn.status === "queued" || turn.status === "running"
            ? { next_action: waitHint(turn.request_id, intervalSec) }
            : undefined;
        return toTurnToolResult(turn, extra);
      },
    }),
    tool({
      name: "qutis_wait_for_turn",
      label: "Qutis wait for turn",
      description:
        "Poll GET /v1/agents/turns/{request_id} every poll_interval_seconds until " +
        "status is done, failed, or timeout. Use after qutis_send_message with wait_for_reply false.",
      workspaceAccess: false,
      parameters: Type.Object(
        {
          request_id: Type.String({
            description: "request_id from qutis_send_message.",
          }),
          poll_interval_seconds: Type.Optional(
            Type.Integer({
              description: "Seconds between polls (default from plugin config or 2).",
              minimum: 1,
              maximum: 60,
              default: 2,
            }),
          ),
          timeout_seconds: Type.Optional(
            Type.Integer({
              description: "Give up after this many seconds.",
              minimum: 5,
              maximum: 600,
              default: 180,
            }),
          ),
        },
        { additionalProperties: false },
      ),
      outputSchema: turnOutputSchema,
      async execute(params, config, context) {
        context.signal?.throwIfAborted();
        const cfg = config as PluginConfig;
        const timeoutMs = (params.timeout_seconds ?? 600) * 1000;
        const final = await qutisWaitForTurn(config, params.request_id, {
          timeoutMs,
          pollIntervalMs: pollIntervalMs(cfg, params.poll_interval_seconds),
          signal: context.signal,
        });
        return toTurnToolResult(final);
      },
    }),
  ],
});