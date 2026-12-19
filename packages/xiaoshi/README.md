---
description: "The XiaoShi product group: Rune branding, IAM sign-in, the model gateway, and the Console business tools this fork ships inside the application."
kind: "package-group"
---

# xiaoshi/ — Rune product family

## Summary

The xiaoshi group holds the Rune product packages this fork builds into the application. They replace the DeepSeek-hosted model and account surfaces with the Rune gateway: `brand` presents the product, `iam-auth` owns the XiaoShi IAM credential and the selected platform scope, `airouter` mounts the tenant model catalog as an LLM provider with usage, balance, and audit tools, and `platform-management` exposes the Console business catalogue, guarded calls, and guided workflows. `gateway` is the shared library the last two compose. The composition lives in the `dsh-web-app` bundle patch `xiaoshi.patch.yml`.

## Packages

| Package | Role | ctx key |
|---|---|---|
| [`freefall/`](freefall/README.md) | Optional native macOS desktop actions with per-operation confirmation | — |
| [`brand/`](brand/README.md) | Serves the Rune artwork, rewrites the served index document, and registers the harness identity | — |
| [`gateway/`](gateway/README.md) | APIServer transport, tenant route allowlist, and the validated OpenAPI catalogue | — |
| [`iam-auth/`](iam-auth/README.md) | XiaoShi IAM sign-in for the Desktop and Web surfaces, and the selected platform scope | `ctx.xiaoshiAuth` |
| [`airouter/`](airouter/README.md) | Registers the tenant model catalog as the `xiaoshi-airouter` provider and serves usage, balance, and audit reads | registers on `ctx.llm` |
| [`platform-management/`](platform-management/README.md) | Console business catalogue, guarded calls, guided workflows, and the settings-page channel | registers on `ctx.tools` |

## Related documentation

- [Account subsystem](../../docs/subsystems/account.md) — the credential and session surface `iam-auth` owns.
- [Model streaming subsystem](../../docs/subsystems/llm-streaming.md) — the provider registration `airouter` mounts.
