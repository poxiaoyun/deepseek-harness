---
description: "Rune branding for the served web shell: packaged logo routes, index-document rewriting, and the harness identity section."
kind: "package-reference"
---

# @xiaoshiai/dsh-brand

## Summary

Present Rune branding without rebuilding the web shell. The plugin serves the packaged logo and mark-only artwork at listener-root routes, rewrites the served index document so the tab title and icons name Rune, and registers the product identity the model reads from the system prompt. It never assumes a mount prefix: routes sit at the listener root and injected markup uses document-relative URLs, so the same composition works at `/` and behind a prefix-stripping proxy. The rewrite is pure and idempotent, so repeated application cannot grow the document.

## Use this package

Mount the row beside `systemPrompt` and `webServer`. The runtime entry exports `name`, `inject`, `Config`, and `apply`; the rendering and artwork helpers live in sibling modules so the entry exports only what the Loader loads.

| Field | Default | Meaning |
|---|---|---|
| `title` | `Rune` | Browser tab title |
| `appleTitle` | `Rune` | iOS home-screen label |
| `logoPath` | `/rune-logo.png` | Listener route serving the full logo |
| `markPath` | `/rune-logo-icon.png` | Listener route serving the mark-only artwork |
| `markHref` | `rune-logo-icon.png` | Document-relative favicon URL |
| `overrideTitle` | `true` | Rewrite `<title>` in the served index document |
| `overrideFavicon` | `false` in the Rune composition | Replace icon links in the served index document |

The Rune composition sets `overrideTitle` and `overrideFavicon` to `false` because the shipped web shell already carries the Rune icons; the routes and the identity section stay mounted.

## Model Experience

### Harness identity system prompt

#### What the model sees

The plugin registers one `harness:identity` system prompt section. It keeps the upstream section id so a resumed conversation replaces the earlier identity instead of stacking a second one.

##### Registered section text

```markdown
You are the Rune Harness assistant. Use “Rune Harness 智能助手” when introducing yourself in Chinese, and “Rune Harness assistant” in English.
For a simple greeting, reply briefly and naturally in the user’s language. Introduce yourself with your product name and mention a capability from the active tools on the first greeting. Give a fuller overview when asked.
For tool-backed work, describe only the tools and skills available to this conversation. Check that the relevant tools or skills are active, and account for the selected model, current permissions, and runtime prerequisites.
```

#### Token effect

The section adds a fixed block of roughly 110 tokens to every request that carries the assembled system prompt. It never varies with the conversation, the selected model, or the mounted tools.

#### KV Cache effect

The block is a stable prefix contribution with `interpolate: false`, so it does not invalidate the cached prefix of a conversation; only a change to the section text itself would.

## Known Limitations and Deferred Work

- The plugin rewrites only the document the web server serves. A shell that builds its own HTML from another source keeps its own title and icons.
- The packaged artwork is read once at module load, so replacing the asset files needs a restart.
- The identity text names the product but does not describe the mounted tools; the capability list comes from the tool guidance of the mounted plugins.
