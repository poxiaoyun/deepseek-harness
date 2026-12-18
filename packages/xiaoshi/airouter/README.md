---
description: "The Rune model gateway as an LLM provider, with AIRouter usage, balance, and audit tools and the settings-page channel."
kind: "package-reference"
---

# @xiaoshiai/dsh-airouter

## Summary

Mount the Rune model gateway. The plugin registers the tenant's AIRouter model catalog as the `xiaoshi-airouter` LLM provider and answers a `/xiaoshi-airouter` RPC channel with usage, balance, audit, model, and voice operations for the settings page. Five tools expose the usage, balance, audit, operations, and channel readers to the model; their results also render as dashboard cards in the conversation with tables for metrics, rankings, and channel rows. The model routes re-register when the signed-in tenant changes, and an agent created under a retired route is moved to the current default.

## Use this package

Mount the row beside `connection`. The runtime entry exports `name`, `inject`, `Config`, and `apply`; the HTTP reader, usage projections, account operations, model routes, and voice operations live in sibling modules.

The conversation picker and Settings → Models share one catalog for the signed-in tenant. The settings response includes the route's visibility, wire model ID, channel, recommendation, and any published token capacities. The conversation picker previews the selected route's published description, model capabilities, and effective tenant prices. Token rates are per million tokens and fixed request rates are per request.

Settings → API key marks the tenant key selected for conversation inference. The Host keeps the secret and sends Settings the selected key's ID and name. Enabling or disabling a key refreshes this selection. Create and delete keys in the Rune Console.

Settings → Plans and billing reads the current member's subscription, quotas, model consumption, and purchase history through AIRouter. The tenant account balance is read separately from subscription credits. If one source in the overview fails, the available sections still render.

| Field | Default | Meaning |
|---|---|---|
| `apiserverUrl` | `https://rune.exp.xiaoshiai.cn` | APIServer origin; the model data plane base URL is derived from it |
| `channel` | `/xiaoshi-airouter` | Browser RPC channel |
| `interval` | `7d` | Default usage and audit window |
| `usagePath` | `/api/airouter/v1/me/usage/dashboard` | Usage dashboard read |
| `auditPath` | `/api/airouter/v1/me/audit/records` | Audit record read |
| `profilePath` | `/api/airouter/v1/me/profile` | Profile read that names the billing organization |
| `balancePath` | `/api/airouter/v2/tenants/{organization}/me/account` | Billing balance read |
| `operationsPath` | `/api/airouter/v1/operations/dashboard` | Operations dashboard read by calendar month |
| `channelDashboardPath` | `/api/airouter/v1/channel-dashboard` | Channel dashboard read by time window |
| `tokenUrlPath` | `/iam/oauth2/token` | Client-credentials token endpoint |
| `timeoutMs` | `10000` | Per-request timeout |
| `usageTimeoutMs` | `20000` | Timeout of the analytics reads |
| `catalogTtlMs` | `30000` | How long a tenant catalog stays valid |
| `serviceToken` | — | Explicit deployment credential |
| `resource` / `scope` | — | Client-credentials audience and scope |
| `clientId` / `clientSecret` | — | Client-credentials identity |

A caller without a browser Peer falls back to a deployment credential: an explicit `serviceToken`, then `XIAOSHI_DSH_SERVICE_TOKEN` or `XIAOSHI_AIROUTER_TOKEN`, then IAM client credentials cached until shortly before they expire.

## Model Experience

### AIRouter tool results

#### What the model sees

Five tools — `airouter_usage`, `airouter_balance`, `airouter_audit`, `airouter_operations`, and `airouter_channels` — return bounded JSON text blocks from AIRouter's usage, balance, audit, operations, and channel readers. Each result carries the window it was read over, so a later turn can ask for a different interval or month. Operations keeps at most 62 daily rows and 10 rows per ranking; channels keeps at most 50 channel and model rows.

#### Token effect

Each call adds one tool result whose size follows the window: the usage and audit summaries are compact, and a rendered block is truncated past 20,000 characters. The plugin registers no system prompt section of its own.

#### KV Cache effect

Tool results enter the conversation transcript like any other tool output (and a recorded dashboard card projection alongside each result), so they invalidate the cached prefix from the call onward. The catalog reads behind them are host-side and never enter a model request.

## Known Limitations and Deferred Work

- The tenant model catalog is read through the APIServer, so a gateway outage leaves the previous generation registered until the next successful read.
- Voice operations are capped at 8 MiB of audio and a 90-second upstream timeout.
- A balance read needs a billing organization; a tenant without Billing reports `not-configured` rather than an error.
- The deployment credential is resolved once per process and is not rotated while the plugin stays mounted.
