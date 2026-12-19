---
kind: upgrade-guide
description: "Rune 桌面端在 macOS 上用原生 Freefall 扩展替换旧的自动电脑操作入口。"
---

# 在 Rune 桌面端启用 Freefall

[English](guide.md) | 中文

## 变更

加载配置时会移除旧的 `@deepseek-ai/dsh-cua-bundle` 选项。新的 `@xiaoshiai/dsh-freefall` 扩展默认关闭，使用原生 macOS 驱动。旧授权不会转移。此版本尚未提供 Windows 替代驱动。

## 迁移

1. 如果手动配置过旧版自动电脑操作的组件，请清理对应的覆盖项。
2. 在 macOS 14 及以上版本中，进入「设置 → 插件管理」，开启「自动电脑操作 · Freefall」，按[权限说明](../../../../packages/xiaoshi/freefall/README.zh.md)设置系统权限。
3. 让 Freefall 检查权限，再确认列出运行中的应用。向模型分享桌面数据前，请先检查隐私信息。
