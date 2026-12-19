---
kind: upgrade-guide
description: "Rune Desktop replaces the optional Computer Use card with the native Freefall extension on macOS."
---

# Enable Freefall on Rune Desktop

English | [中文](guide.zh.md)

## Change

Loading a profile removes the retired `@deepseek-ai/dsh-cua-bundle` selection. The new `@xiaoshiai/dsh-freefall` extension starts disabled and uses a native macOS driver. Previous approvals do not transfer. Windows has no replacement driver in this release.

## Migration

1. Remove obsolete overrides for the old Computer Use rows in your profile if you added any.
2. On macOS 14 or later, open Settings → Plugin Management and enable Desktop automation · Freefall. Follow the [permission instructions](../../../../packages/xiaoshi/freefall/README.md).
3. Ask Freefall to check permissions, then approve listing running applications. Review desktop data before sharing it with your model.
