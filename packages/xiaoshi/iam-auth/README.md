---
description: "XiaoShi IAM sign-in for both surfaces: the Desktop single-credential session and the Web login page, plus the platform scope the model reads."
kind: "package-reference"
---

# @xiaoshiai/dsh-iam-auth

## Summary

Own the XiaoShi IAM credential for the running installation and publish it as the `xiaoshiAuth` service. On the Desktop surface the plugin keeps one credential for the process and answers a `/xiaoshi-iam` RPC channel for status, profile, tenant selection, platform scope, sign-in, and sign-out. On the Web surface it registers a Connection authentication provider, intercepts unauthenticated page requests with a self-contained login document, and keeps one session per browser cookie. It also registers the selected platform scope as a system prompt section so the model uses the tenant and location the user picked.

## Use this package

Mount the row beside `connection`, `connection.authentication`, and `webServer`. The runtime entry exports `name`, `inject`, `Config`, and `apply`; the IAM client, session stores, login page, and Desktop channel live in sibling modules.

| Field | Default | Meaning |
|---|---|---|
| `mode` | `auto` | `desktop`, `web`, or `auto`, which selects the Desktop surface on the `desktop` profile |
| `apiserverUrl` | `https://rune.exp.xiaoshiai.cn` | IAM origin every call uses |
| `iamPrefix` | `/api/iam` | IAM path prefix |
| `loginPath` | `/__xiaoshi/iam/login` | Web sign-in endpoint |
| `logoutPath` | `/__xiaoshi/iam/logout` | Web sign-out endpoint |
| `cookieName` | `xiaoshi_dsh_session` | Cookie carrying the opaque session id |
| `sessionTtlSeconds` | `43200` | Upper bound for one session |
| `brandTitle` | `xiaoshiai` | Title the login document shows |
| `allowPassword` | `true` | Offer username and password sign-in |
| `allowApiKey` | `true` | Offer IAM API key sign-in |
| `maxAttemptsPerMinute` | `10` | Fixed-window attempt budget per client address |
| `requestTimeoutMs` | `10000` | Per-request timeout |

`XiaoShiAuth` exposes `currentToken`, `currentSession`, `currentScope`, `scopeOptions`, `signedIn`, `activeSessions`, and the per-peer accessors the other Rune packages call. `declare module '@deepseek-ai/cordis'` adds `ctx.xiaoshiAuth`.

Desktop Account settings shows the active tenant and accepts switches to enabled business tenants. The profile remembers the tenant ID for the IAM origin and account. On a later browser login, IAM verifies membership before restoring that selection. The Host exposes the active tenant to both the model catalog and platform tools.

## Model Experience

### Platform scope system prompt

#### What the model sees

On the Desktop surface the plugin registers one `xiaoshi:platform-scope` system prompt section. It renders nothing until the user selects a business tenant, and then names the selected scope so platform operations default to it.

##### Registered section text

```markdown
The user selected this XiaoShi platform scope: {"tenant":"<tenant id>","cluster":"<cluster id>","workspace":"<workspace id>"}. Use these IDs as defaults for platform operations. Omit missing scope fields. The platform tool resolves them. Never override a target explicitly named by the user.
```

#### Token effect

The section adds roughly 60 tokens once a tenant is selected and nothing before that. The location keys appear only when the user picked them, so a fresh sign-in is shorter than a scoped one.

#### KV Cache effect

The text changes when the user switches tenant, cluster, or workspace, which invalidates the cached system prefix from that point. It is otherwise stable for the life of the selection.

## Known Limitations and Deferred Work

- An IAM MFA challenge is reported as unsupported rather than continued; the second factor has no surface yet.
- The Web session table lives in process memory, so a restart signs every browser out.
- The attempt budget is a per-process fixed window keyed by client address; a deployment behind several Hosts budgets each process separately.
- The avatar is fetched as a data URL on demand; a very large upstream image is not downscaled before it reaches the client.
