---
kind: "package-reference"
description: "Opt-in Freefall native macOS automation for the Rune Harness Desktop profile."
---

# Rune Harness Freefall

English | [中文](README.zh.md)

## Summary

Use macOS 14 or later. Enable Freefall in Settings → Plugin Management and check permissions before accessing other apps.

## Model experience

The Desktop profile registers `rune_desktop` after opt-in. It works independently of IAM, tenant and cluster selection.

| Action | Input | Result |
| --- | --- | --- |
| `status` | None | Permission flags and display IDs. No permission request. |
| `apps`, `activate` | No arguments for the list, exact bundle ID to open or switch | App names and identifiers, or launch result |
| `observe` | Running app bundle ID | Up to 100 numbered controls. Password fields are excluded. |
| `press`, `focus`, `type` | Same bundle, element number, plain text for insertion | AX operation on a revalidated control |
| `key` | Same bundle after observe, one combo such as `cmd+l` | Key events posted to that process |
| `screenshot` | Optional display ID | JPEG attachment for an image-capable model and pixel dimensions |
| `click`, `scroll` | Target bundle, screenshot pixels x/y and button or signed line count | Events posted to the matching app window |

The host asks once for each operation except status. A write consumes one observation from the same agent and expires after two minutes. Read again to verify outcomes. Event delivery cannot prove that the app accepted the command. Stop on cancellation or uncertain delivery. Some games, canvases, secure controls and apps that reject background events require manual interaction. Pixel actions require an identifiable app window. The driver excludes Rune itself and protected system applications.

## Build and distribution

The host spawns one fixed Swift executable per request with JSON on stdin/stdout. There is no MCP connection, Python service, remote control server or additional model. The desktop dev scripts compile on demand. Packaging compiles into the materialized macOS runtime before signing and unpacks the executable outside ASAR. The Windows release hides this extension.

The source under `native/` comes from [Freefall](https://github.com/walidboulanouar/freefall/tree/67d375713405aab12cea4bc5eadab121d822af71) plus the RuneDriver changes on `feat/rune-native-driver`. The [MIT license](native/LICENSE) ships with the plugin. Update the driver in the Freefall checkout first, then run from the Harness root on macOS with Command Line Tools installed.

```sh
python3 ../freefall/rune/export.py packages/xiaoshi/freefall/native
node packages/xiaoshi/freefall/build.mjs
node --test packages/xiaoshi/freefall/tests/plugin.test.mjs
pnpm run dev:desktop
```

The synchronized Swift subset includes AX traversal, secure-field filtering, element ordering, coordinate mapping, key layout and event posting. The export excludes the standalone client, capture session, audio and agent runtime. Review upstream changes to the export boundaries before updating. CI needs only this repository.
