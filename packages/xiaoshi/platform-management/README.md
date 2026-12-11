---
description: "The Rune Console business tools: catalogue discovery, guarded calls, guided workflows, and the settings-page channel."
kind: "package-reference"
---

# @xiaoshiai/dsh-platform-management

## Summary

Give the model the Console business surface of the signed-in IAM user. `xiaoshi_catalog` discovers gateway operations, `xiaoshi_call` runs one read or one user-confirmed write, `xiaoshi_monitor` reads resource monitoring, and `xiaoshi_workflow` drives guided dataset, application, and batch flows. Every operation passes the tenant allowlist. Question cards collect missing scope and required values. Writes require a reviewed plan and a fresh contract check before submission. A browser RPC channel serves the platform connection settings page.

## Use this package

Mount the row beside `tools`, `xiaoshiAuth`, and `userQuestions`. The runtime entry exports `name`, `inject`, `Config`, and `apply`; the catalogue session, result guards, question cards, scope resolution, workflows, tools, and RPC surface live in sibling modules.

| Field | Default | Meaning |
|---|---|---|
| `apiserverUrl` | — | APIServer origin; an environment value wins over the row |
| `billingOpenApiPath` | — | Separate Billing OpenAPI document, when one exists |
| `requestTimeoutMs` | `20000` | Per-request timeout |
| `catalogTtlMs` | `30000` | How long an indexed catalogue stays valid |
| `billingRefreshIntervalMs` | `30000` | Visible periodic quota refresh interval, from 5000 to 300000 ms |
| `allowWrites` | `false` | Volatile write switch; a change applies without a remount |

`allowWrites` is the single gate over every write. With it off the tools still read and still track dataset, application, and batch status.

The composer scope control and platform tools share the current tenant's selected cluster and the last selected workspace in each cluster. A single available cluster or workspace is selected automatically when a tool needs it. When multiple choices are available, the tools ask for an initial selection or a different target. A lookup using the selected target's display name resolves to its ID. The Account page shows this default and can clear the remembered choices. Switching tenants resets them, and status queries with a saved resource reference use that reference's location.

Resource monitoring uses Cloud's tenant workspace and instance metric endpoints. The workspace storage metric uses the Cloud storage volume collection endpoint. Queries reuse the signed-in tenant and the last confirmed cluster and workspace. The default lookback is 24 hours and callers can request up to seven days. CPU, memory and accelerator utilization are averaged across the scoped workloads. Absolute resource and network usage are summed. Storage usage is available at workspace scope. An unavailable metric or an empty time series remains distinct from measured zero usage.

New monitoring results render a trend card in Chat. Select a metric or time range to read data for the original workspace or instance through the platform channel. The Host checks the active owner session and tenant before refreshing a card. The original samples are stored with the tool presentation so the card can reopen with the same data. Interactive lookups stay in the card and do not create new model turns.

The Account page groups profile editing and session details separately from the current tenant, whose ID appears below the tenant selector.

Plans and billing shows AIRouter subscription and balance cards above quota, consumption, and purchase history. An active Plus subscription opens `/console/chatapp/tenants/{tenantId}/subscribe/{productId}` on the configured Rune origin. The route uses the active tenant and the product backing the subscription.

Periodic quota cards read `GET /api/billing/organizations/{tenant}/packages?service=airouter&limit=100` through the current owner session. They show each active or exhausted tenant package separately, including its currency, window balance, pending reservations, and server-projected reset time. Visible views refresh at `billingRefreshIntervalMs`, on window activation, and on request. A failed refresh retains the dated result with a visible failure. The page labels these values as tenant package quotas and preserves each package's independent limits.

Platform Connection opens Desktop's APIServer settings form. The form groups the address, `DSH_HOME`, and the Rune logo and saves environment changes through **Save and restart**.

The application workflow uses the current tenant and active location. It searches the Apps catalog and reads the selected Chart version's `values.schema.json` from its owning tenant. It collects required Chart settings such as the resource flavor and applies Chart defaults to optional settings. The instance takes the name supplied in the request or the name of the selected application. The workflow generates the resource ID and adds a suffix for unnamed deployments. The conversation shows the target, instance, application version, and configuration for review. Approval submits the reviewed request to Apps and cancellation ends the workflow.

## Model Experience

### Rune business tool results

#### What the model sees

`xiaoshi_catalog` returns the indexed operations with their method, path template, summary, and required parameters. `xiaoshi_call` returns one bounded JSON result, redacted of credential-shaped properties and truncated with a marker when it is oversized. `xiaoshi_monitor` returns the query scope and time window, units, latest value and time, range minimum, maximum and average. An optional trend carries up to 32 samples per metric. `xiaoshi_workflow` returns each submitted step and its status.

#### Token effect

A catalogue read is the largest result the plugin produces; a narrowed `resultFields` read and the compact paginated instance lists keep a follow-up turn small. Each rendered result is truncated past 42,000 bytes of JSON.

#### KV Cache effect

Tool results enter the transcript like any other tool output, so they invalidate the cached prefix from the call onward. The catalogue itself is host-side and never enters a model request.

### Rune capability guidance

#### What the model sees

Each tool carries one `xiaoshi:rune-business-capabilities` guidance section. It renders nothing until a business tenant is selected, and then names the capabilities the mounted tools actually provide.

##### Registered section text

```markdown
On the first greeting and when asked what you can do, explicitly name the Rune platform (“Rune 平台” in Chinese) and briefly mention real business capabilities from this list: discover available Console business operations; query the current tenant’s clusters, workspaces, and resources; check resource utilization for workspaces and instances.
Use the signed-in IAM user’s permission and the selected business tenant. For supported writes, explain that the Host asks for confirmation before submitting.
Call Rune business tools from the main conversation. Pass only values provided by the user or established by the current scope or verified platform data. Omit missing values so the Host opens a question card. End a cancelled operation without retrying it. Use compact instance lists and follow the returned pagination when more rows are needed.
Use xiaoshi_monitor for resource utilization. Include the metric time window and units. Report no_data or unavailable as missing measurements, never as zero usage.
For deployment requests, start apps.instance.create directly. Pass the requested application in fields.application (such as ubuntu or system/golang) and set fields.name only when the user gave an instance name. The Host collects the scope and required settings, shows a plan in the conversation, and writes after the user approves it. Do not create a plan file or issue a second create call after approval. Query status only for a known existing instance or a reference returned after submission.
Only offer Console business operations. BOSS and platform administration are outside the supported scope. Do not use alternative tools to perform those operations.
```

#### Token effect

The section adds roughly 250 tokens with writes enabled and a business tenant selected. The capability list follows the mounted tools.

#### KV Cache effect

The text changes when the write switch flips or the mounted tool set changes, which invalidates the cached system prefix. It is otherwise stable for the life of the selection.

## Known Limitations and Deferred Work

- Only the Console business surface is reachable; BOSS and platform administration are refused by the allowlist.
- A workflow step whose catalogue contract changed between plan and submit is refused rather than retried, so the model must plan again.
- Writes need an interactive main conversation: a delegated agent cannot answer a question card.
- Deployment cards support scalar fields, named enumerations, and workspace flavors. Chart-specific controls for other platform resources may require Rune Console.
- The settings page reports catalogue coverage per capability group, but a service the gateway publishes outside the declared groups appears only as an extra row.
