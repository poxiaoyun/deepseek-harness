---
description: "APIServer transport, request allowlist, credential redaction, and the Console business catalogue the Rune tools call."
kind: "package-reference"
---

# @xiaoshiai/dsh-gateway

## Summary

The shared library behind the Rune product packages. It carries the APIServer transport (bearer credential, bounded body reads, credential redaction), the Console business route allowlist that decides which gateway operations a tenant may reach, and the OpenAPI catalogue that indexes those operations, validates their inputs against the published schema, and hashes the contract a write was planned against. It registers no plugin, no tool, and no prompt section of its own; `@xiaoshiai/dsh-airouter` and `@xiaoshiai/dsh-platform-management` compose it.

## Use this package

`createTransport(config)` returns one gateway caller: it resolves the APIServer origin, attaches the caller's bearer credential, fuses the caller's signal with the configured timeout, reads at most a bounded body, and returns `{ status, etag, data }`. `redact` strips credential-shaped property names before anything reaches a session log, and `toolJsonValue` materializes the JSON DTO the tool executor records.

`business-routes.ts` declares the Console surface. `isBusinessOperation(candidate, check)` answers whether one method, path, and query stay inside the caller's tenant, and `assertBusinessOperation` throws when they do not. `workspaceInstancesRoute`, `billingReadPaths`, and `scopeParameters` describe the routes the platform package reads directly. The inference wizard can list storage volumes in the selected tenant workspace with GET. The allowlist grants no volume writes.

`createCatalog(config)` indexes the published OpenAPI documents into `METHOD path` routes, filters them through the allowlist, dereferences `$ref`, and caches the result per caller identity. `prepareRequest` fills path, query, header, and body values and validates them with AJV; `contractHash` lets a submit re-check that the catalogue did not change between plan and submit. `coverage` summarizes the catalogue per capability group for the settings page.

## Known Limitations and Deferred Work

- The allowlist is a hand-maintained route table; a gateway operation the Console publishes but the table does not name is invisible to the catalogue and refused by the write guard.
- The Billing document is read separately and falls back to a built-in tenant Console supplement when the gateway does not aggregate Billing into `/openapi/openapi.json` yet; newer platform-published routes appear automatically once Billing OpenAPI aggregation is enabled.
- Response bodies are bounded; an oversized list is truncated with a marker rather than paginated for the caller.
