import type { AgentTurnStatusResponse } from "./qutis-client.js";

export type TurnToolResult = {
  request_id: string;
  case_id: string;
  client_id: string;
  status: string;
  text?: string;
  kind?: string;
  error?: string;
  next_action?: string;
};

export function toTurnToolResult(
  turn: AgentTurnStatusResponse,
  extra?: { next_action?: string },
): TurnToolResult {
  return {
    request_id: turn.request_id,
    case_id: turn.case_id,
    client_id: turn.client_id,
    status: turn.status,
    text: turn.text ?? undefined,
    kind: turn.kind ?? undefined,
    error: turn.error ?? undefined,
    ...(extra?.next_action ? { next_action: extra.next_action } : {}),
  };
}
