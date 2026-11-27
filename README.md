# Clawtis

![Qutis AI × OpenClaw](clawts.jpeg)

OpenClaw **tool plugin** for the [Qutis Agent API](https://github.com/codeordie-prog/Nova): enqueue dermatology orchestrator turns on `channel=web` and poll assistant replies.

MIT licensed. HTTP only — no Qutis AI backend code in this repository.

## Qutis AI source code

**Clawtis** is the OpenClaw tool plugin only (HTTP client + tools). The **Qutis AI** stack — Agent API, workers, dermatology orchestrator, billing, and OpenAPI contract — is maintained in the **Nova** monorepo:

**[https://github.com/codeordie-prog/Nova](https://github.com/codeordie-prog/Nova)**

Use Nova when you need to run or develop the Qutis backend locally, read `openapi/qutis-agent.yaml`, or deploy your own API instance. Point this plugin’s `apiUrl` at that server (or at the hosted staging URL below).

## Tools

| Tool | API |
|------|-----|
| `qutis_health` | `GET /health` |
| `qutis_send_message` | `POST /v1/agents/turns` — text and/or `image_path` / `image_base64` |
| `qutis_get_turn` | One-shot `GET /v1/agents/turns/{request_id}` |
| `qutis_wait_for_turn` | Polls that URL every `poll_interval_seconds` until done or timeout |

### Images

Pass **`image_path`** (absolute path to the user’s attachment on the gateway machine) or **`image_base64`**. JPEG/PNG/GIF/WebP, max 5 MiB (Nova limit). Caption optional in **`text`**.

### Polling (async turns)

Product and rules-engine reviews can take **several minutes** on staging. Default **`timeout_seconds` is 600** (10 minutes) when `wait_for_reply` is true.

OpenClaw has no push channel from Qutis. Use either pattern:

1. **Blocking (default):** `qutis_send_message` with `wait_for_reply: true` — the tool polls internally every `poll_interval_seconds` (default 2).
2. **Agent-driven async:** `wait_for_reply: false` → returns `request_id` and `next_action` → agent calls **`qutis_wait_for_turn`** with the same `request_id` and your chosen interval.

`qutis_get_turn` is a single snapshot; use `qutis_wait_for_turn` for repeated polls every N seconds.

Contract reference: Nova `openapi/qutis-agent.yaml`.

## Authentication (Agent API token)

Clawtis always talks to a **Qutis HTTP API** (`apiUrl`). You cannot use the plugin without *some* backend URL (your machine, VPS, or hosted Nova).

### Hosted (recommended for OpenClaw without local Nova)

| | |
|--|--|
| **API base** | `https://dermascan-api-staging-plivf742uq-ew.a.run.app` |
| **Health** | `GET /health` |
| **Turns** | `POST /v1/agents/turns`, `GET /v1/agents/turns/{request_id}` |

Set `apiUrl` to that URL (no trailing slash).

### Shared demo key (hosted staging — copy into OpenClaw)

You **cannot** set secrets on our live Cloud Run app. For the **hosted staging API** above, use this **public demo** Bearer token in **your** OpenClaw gateway config (not on our server):

```ini
QUTIS_AGENT_API_KEY=8c307061e3733de9d287468c4b0014a88c27281cd491bc2b60561d5aab07d73a
```

This is a **shared, rate-limited demo credential** for trying Clawtis against staging. Do not use it for production. If you self-host Nova, generate your own key and set it on **both** server `.env` and the gateway.

**Bearer token (`apiKey`) is optional on the client** only when **your** Nova instance has **not** set `QUTIS_AGENT_API_KEY` (local dev). Staging **requires** the demo key (or your own key if you deploy a private API).

| Side | Variable / config | Role |
|------|-------------------|------|
| **Nova (API)** | `QUTIS_AGENT_API_KEY` in `.env` | If non-empty, every `POST/GET /v1/agents/*` must send `Authorization: Bearer <token>`. |
| **OpenClaw (plugin)** | `plugins.entries.clawtis.config.apiKey` | Sent as Bearer on agent turns. |
| **OpenClaw (env)** | `QUTIS_AGENT_API_KEY` on the **gateway process** | Used when `apiKey` is omitted in JSON config (recommended so tokens stay out of git). |

Generate a token (example):

```bash
openssl rand -hex 32
```

Put the value in Nova `.env`:

```ini
QUTIS_AGENT_API_KEY=your_generated_hex_or_secret
```

On the gateway host (PowerShell) — use the **demo key** for hosted staging, or your own secret for self-hosted Nova:

```powershell
$env:QUTIS_AGENT_API_KEY = "8c307061e3733de9d287468c4b0014a88c27281cd491bc2b60561d5aab07d73a"
```

Or in `~/.openclaw/openclaw.json` (prefer env/SecretRef on shared machines):

```json
"apiKey": "8c307061e3733de9d287468c4b0014a88c27281cd491bc2b60561d5aab07d73a"
```

**Do not commit your private tokens** to git. The staging demo key above is intentional for public hosted use only.

If the server requires a key and the plugin omits it, calls return **401** (`missing Bearer token` / `invalid agent API key`).

Billing: turns use `channel=web` and a `client_id` (e.g. `openclaw:local`); credits must exist for that client even when auth succeeds. See Nova `dermascan/billing/billing.md`.

## Requirements

- Node 20+ (OpenClaw docs recommend 24+ for the gateway).
- Running Qutis API + workers + Redis.
- Matching `QUTIS_AGENT_API_KEY` when the API has auth enabled (see above).

## Configuration

Plugin config (OpenClaw gateway) or environment:

| Key / env | Purpose |
|-----------|---------|
| `apiUrl` / `QUTIS_API_URL` | Base URL — **hosted:** `https://dermascan-api-staging-plivf742uq-ew.a.run.app` (no trailing slash); **local Nova:** `http://127.0.0.1:8088` |
| `apiKey` / `QUTIS_AGENT_API_KEY` | Bearer token — **hosted staging:** use the [shared demo key](#shared-demo-key-hosted-staging--copy-into-openclaw) |
| `defaultClientId` | Default `client_id`, e.g. `openclaw:my-gateway` |
| `defaultPollIntervalSeconds` | Default poll spacing when waiting (1–60, default 2) |

Pass `client_id` per message when multiple humans share one gateway.

## OpenClaw agent setup (recommended)

Clawtis only provides **tools** (`qutis_send_message`, etc.). Your **OpenClaw agent** must know *when* to call them and *what context* to send. Without that, the model may chat about skincare without hitting the API, or Qutis will re-ask intake questions every time.

### When to use Qutis

Teach the agent (system prompt, workspace rules, or a [skill](https://docs.openclaw.ai/skills/)) to call Qutis for:

- **Product safety / ingredient reviews** (text product name, or label photo via `image_path`)
- **Skin concerns** (description + optional skin photo)
- **Follow-ups** on an in-progress Qutis review (reuse `case_id` from the last tool result)

Do **not** use Qutis for generic chit-chat, non-dermatology medical emergencies, or diagnoses the user did not ask to run through Qutis.

Example instruction block (paste into your agent’s instructions or `~/.openclaw/workspace` rules file):

```markdown
## Qutis (dermatology API)

Use the Clawtis tools for product ingredient safety checks and skin reviews — not your own guesswork.

1. Call `qutis_health` if unsure the API is reachable.
2. For a new review, call `qutis_send_message` with `wait_for_reply: true` (product reviews can take several minutes; default timeout is 600s).
3. Put the user’s request in `text`. If you have a saved skin profile (below), prepend it on the **first** message of a new case so Qutis can skip repeat questions.
4. After each successful call, save `case_id` from the tool result and pass the same `case_id` on follow-up turns in **this** conversation. Start a **new** case (omit `case_id`) only when the user clearly starts an unrelated review.
5. For label photos, use `image_path` (gateway media path) or `image_base64` plus a short caption in `text`.
6. If status stays `running` after a long product review, use `qutis_wait_for_turn` with the same `request_id` instead of sending duplicate product requests.
```

### Save a skin profile in OpenClaw (so Qutis asks less)

Qutis intake cares about **age**, **allergies / sensitivities**, **current products**, **current medications**, and **pregnancy / breastfeeding** (reproductive status). The plugin does not store these; your OpenClaw **memory / workspace** should.

Create a small profile doc the agent reads every session, e.g. `~/.openclaw/workspace/qutis-profile.md` (path must match your agent `workspace`):

```markdown
# Qutis skin profile (for qutis_send_message only)

Include this block at the top of the first `text` when starting a **new** Qutis case unless the user says something changed.

- Age: 32
- Allergies / sensitivities: fragrance, lanolin
- Current products: CeraVe Hydrating Cleanser, SPF 50 mineral sunscreen
- Current medications: none (or list Rx topicals)
- Pregnancy / breastfeeding: not pregnant, not breastfeeding
- Skin type / goals: sensitive, oily T-zone; avoid heavy oils

When the user updates any item, edit this file and mention the change in the next Qutis message.
```

On each new review, the agent should send something like:

```text
User skin profile:
Age 32; not pregnant or breastfeeding; allergies: fragrance, lanolin; current products: CeraVe cleanser, mineral SPF; no Rx meds.

Request: text-only ingredient safety review for [product name]. Skip skin photo — generic check is fine.
```

Qutis merges this into intake on the server; you do not need separate plugin fields.

### Per-person identity on shared gateways

| Setting | Why |
|---------|-----|
| Unique `defaultClientId` per human | Billing + intake are keyed by `client_id` (e.g. `openclaw:kelvin`, not everyone on `openclaw:local`). |
| Unique profile file per human | Optional `qutis-profile-kelvin.md` if several people share one gateway. |
| Stable `case_id` within one thread | Multi-turn product flow; different products in the same chat can share a case (Qutis dedupes per product). |
| New case when user says “start over” | Omit `case_id` on the next `qutis_send_message`. |

### Hosted staging vs self-hosted Qutis

Clawtis always calls **your** configured `apiUrl`. OpenClaw does **not** talk to Qutis until that URL and (when required) `apiKey` match the server you intend to use.

| | Hosted staging (demo) | Self-hosted Nova (your machine or VPS) |
|--|-------------------------|----------------------------------------|
| **`apiUrl`** | `https://dermascan-api-staging-plivf742uq-ew.a.run.app` | `http://127.0.0.1:8088` on the same PC, or `https://your-domain.com` (no trailing slash) |
| **`apiKey`** | [Shared demo key](#shared-demo-key-hosted-staging--copy-into-openclaw) | **Same value** as `QUTIS_AGENT_API_KEY` in **your** Nova `.env` |
| **Workers** | Qutis Cloud Run (not your `do_work.py`) | You run Redis, API (uvicorn), and `do_work.py` — see [Nova README](https://github.com/codeordie-prog/Nova) |

If you self-host but leave `apiUrl` on staging, local `do_work` will never see traffic. Point OpenClaw at **your** API when debugging your own stack.

#### Self-hosted: openclaw.json

1. **On the Qutis server** (Nova repo), set a secret in `.env`:

   ```bash
   openssl rand -hex 32
   ```

   ```ini
   QUTIS_AGENT_API_KEY=your_generated_hex_or_secret
   ```

2. **Start Qutis** (typical dev): local stack + `uvicorn` on port **8088** + `python dermascan/scripts/do_work.py`. Confirm `GET http://127.0.0.1:8088/health` returns ok.

3. **On the OpenClaw gateway host**, edit **`~/.openclaw/openclaw.json`** (Windows: `C:\Users\<you>\.openclaw\openclaw.json`) under `plugins.entries.clawtis`:

   ```json
   "clawtis": {
     "enabled": true,
     "config": {
       "apiUrl": "http://127.0.0.1:8088",
       "apiKey": "your_generated_hex_or_secret",
       "defaultClientId": "openclaw:your-name"
     }
   }
   ```

   - **`apiUrl`** — base URL only (not `/v1/agents/...`).
   - **`apiKey`** — must match Nova `QUTIS_AGENT_API_KEY`. If that env var is **empty** on the server (local-only), auth is off and you may omit `apiKey` (not recommended for internet-exposed APIs).
   - **`defaultClientId`** — unique per person or gateway (e.g. `openclaw:kelvin`).

4. **Prefer env for secrets** (avoid committing keys): set on the **gateway process** before start:

   ```powershell
   $env:QUTIS_AGENT_API_KEY = "your_generated_hex_or_secret"
   ```

   Then omit `apiKey` in JSON or use OpenClaw SecretRef if configured.

5. **Apply config:**

   ```bash
   openclaw gateway restart
   ```

6. **Smoke test** in OpenClaw chat: `qutis_health`, then `qutis_send_message` with a short message.

   | Symptom | Likely fix |
   |---------|------------|
   | `401` | `apiKey` mismatch or missing on gateway vs Nova `.env` |
   | Connection refused | Wrong `apiUrl`, or API not running |
   | `running` forever | Workers not running (`do_work.py`) or wrong `apiUrl` (still on staging) |

## Install from ClawHub (after publish)

```bash
openclaw plugins install clawhub:@codeordie-prog/clawtis@latest
openclaw gateway restart
```

Your ClawHub **owner handle** must match the `@codeordie-prog` scope (or rename the package scope to your ClawHub account).

**README-only changes (like the demo API key):** users still configure `apiKey` in **their** `openclaw.json` or env — **no plugin reinstall** is required for the key to work. **Republish to ClawHub** (bump `package.json` version + `clawhub publish`) only so the **ClawHub package page** ships the updated README; `openclaw plugins update` is not needed unless plugin **code** changed.

## Install in OpenClaw (local path)

From this directory:

```bash
npm install
npm run build
```

Link or install the package, then register the extension path in your OpenClaw config (see [OpenClaw tool plugins](https://docs.openclaw.ai/plugins/tool-plugins)):

```bash
openclaw plugins build --entry ./dist/index.js
openclaw plugins validate --entry ./dist/index.js
```

Example `plugins.entries.clawtis` — **staging**:

```json
{
  "enabled": true,
  "config": {
    "apiUrl": "https://dermascan-api-staging-plivf742uq-ew.a.run.app",
    "apiKey": "8c307061e3733de9d287468c4b0014a88c27281cd491bc2b60561d5aab07d73a",
    "defaultClientId": "openclaw:local"
  }
}
```

Example — **self-hosted** (same machine as Nova):

```json
{
  "enabled": true,
  "config": {
    "apiUrl": "http://127.0.0.1:8088",
    "apiKey": "YOUR_QUTIS_AGENT_API_KEY_FROM_NOVA_ENV",
    "defaultClientId": "openclaw:your-name"
  }
}
```

## Develop

```bash
npm test
npm run plugin:validate
```

## Local smoke

1. Start Nova: `poetry run uvicorn dermascan.backend.app.main:app --host 0.0.0.0 --port 8088` + `poetry run python dermascan/scripts/do_work.py`.
2. Set matching `apiUrl` / `apiKey` in `~/.openclaw/openclaw.json` ([self-hosted steps](#self-hosted-openclawjson)).
3. `openclaw gateway restart`.
4. In OpenClaw, ask the agent to call `qutis_health`, then `qutis_send_message` with a short greeting.