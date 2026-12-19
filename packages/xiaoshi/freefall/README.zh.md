---
kind: "package-reference"
description: "Rune Harness 桌面端提供的可选 Freefall 原生 macOS 自动化扩展。"
---

# Rune Harness Freefall

[English](README.md) | 中文

## 概述

使用 macOS 14 或更高版本。在「设置 → 插件管理」中启用 Freefall，操作其他应用前先检查权限。

## 模型体验

启用后，桌面端会注册 `rune_desktop`。驱动独立于 IAM、租户和集群选择。

| 操作 | 输入 | 结果 |
| --- | --- | --- |
| `status` | 无 | 检查权限和显示器 ID，不申请权限 |
| `apps`、`activate` | 列表不需要参数，打开或切换应用需要准确的应用标识 | 应用名称和标识，或启动结果 |
| `observe` | 运行中的应用标识 | 最多 100 个编号控件，排除密码框 |
| `press`、`focus`、`type` | 同一应用的标识、控件编号，输入时还需提供纯文本 | 再次验证控件后通过辅助功能执行操作 |
| `key` | 读取控件后提供同一应用的标识和单个组合键，例如 `cmd+l` | 向目标进程发送键盘事件 |
| `screenshot` | 可选显示器 ID | 向支持图片的模型提供 JPEG 附件及像素尺寸 |
| `click`、`scroll` | 目标应用标识、截图中的 x/y 像素坐标和鼠标按键或带方向的滚动行数 | 向匹配的应用窗口发送事件 |

除权限检查外，每次操作都需确认。一次写入消耗同一智能体最近一次观察结果，两分钟后结果失效。执行后应重新读取并核实结果。事件发出不保证应用已经处理。取消或结果不明时请停止。某些游戏、画布、安全控件或拒绝后台事件的应用仍需手动操作。坐标操作需要能识别应用窗口。驱动会排除 Rune 自身和受保护的系统应用。

## 构建与分发

每次请求，Host 启动固定的 Swift 程序，通过标准输入输出传递 JSON。无需 MCP 连接、Python 服务、远程控制服务或额外模型。开发启动脚本按需编译驱动。打包时会在签名前将驱动编译到 macOS 运行时，并将可执行文件放在 ASAR 外。Windows 版本隐藏此扩展。

`native/` 下的源码来自 [Freefall](https://github.com/walidboulanouar/freefall/tree/67d375713405aab12cea4bc5eadab121d822af71) 及 `feat/rune-native-driver` 分支的 RuneDriver 改动。[MIT 许可证](native/LICENSE) 随插件分发。先在 Freefall 仓库更新驱动，再在安装了 Command Line Tools 的 macOS 上从 Harness 根目录运行以下命令。

```sh
python3 ../freefall/rune/export.py packages/xiaoshi/freefall/native
node packages/xiaoshi/freefall/build.mjs
node --test packages/xiaoshi/freefall/tests/plugin.test.mjs
pnpm run dev:desktop
```

同步的 Swift 源码包含辅助功能遍历、安全字段过滤、控件排序、坐标映射、键盘布局和事件投递。导出时排除独立客户端、采集会话、音频和智能体运行时。更新前请核对上游的导出范围变化。CI 只需本仓库。
