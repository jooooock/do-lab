---
description: Repository guidance for Claude Code (Chinese).
---

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目性质

这是一个配合博客文章《Cloudflare Durable Objects 由浅入深》使用的**实验教学仓库**，不是生产应用。`README.md` 是文章本体，其中列出了编号实验（lab-01 到 lab-12）；每个实验演示一个 DO 并发 / 一致性 / 生命周期现象。

改代码时要记住：**示例的目的是让现象出现**（比如故意引发丢失更新、故意阻塞并发）。不要把"看起来不对"的代码重构掉——先读 `README.md` 中对应实验的描述确认意图。

## 常用命令

```bash
npx wrangler dev            # 本地起 Worker + DO（保持运行，脚本会连上来）
npx wrangler deploy         # 部署到 Cloudflare
npx wrangler types          # 改了 wrangler.jsonc 的 bindings 后必须重新生成
npx tsx scripts/lab-XX.ts   # 跑单个实验脚本（默认打 http://localhost:8787）
URL=https://... npx tsx scripts/lab-XX.ts   # 指向部署环境
```

没有测试框架、没有 lint / format 命令——交付物是脚本输出里的"现象"。

## 架构

- **单文件 Worker**：[src/index.ts](src/index.ts) 同时导出 `Counter` Durable Object 类和默认 `fetch` handler。所有实验需要的 DO 方法都加到这一个类上，路由也都放 handler 里用 `url.pathname` 判断。目前有三类端点：
  - `/increment/:name`、`/get/:name`、`/reset/:name` — 通用命名计数器（实验 1 用）
  - `/lab2` — 并发触发 `traceIncrement`，观察 Input Gate
  - `/lab3` — `traceIncrementWithFetch` 中间 `await fetch(...)`，演示 fetch 打开 gate 造成的交错 / 丢失更新
- **DO 实例按名字分片**：每个端点用 `env.COUNTER.getByName(name)` 拿 stub，`name` 即实例 ID。要做 scale-out / 分片实验直接换 name。
- **Trace 机制**：`Counter` 内部把事件 push 到一个 `log: string[]` 并返回给 handler，handler 汇总后按文本行返回。脚本端用正则解析这些行做交错检测。添加新实验时保持这个约定，`scripts/lab-XX.ts` 里的解析逻辑才能复用。
- **SQLite-backed DO**：`wrangler.jsonc` 的 migration 使用 `new_sqlite_classes`（不是 `new_classes`），这是 SQLite 存储后端。改 `Counter` 的持久化方式前先确认这点——切换存储后端需要新的 migration tag。
- **绑定**：只有一个 DO 绑定 `COUNTER`（class `Counter`）。`worker-configuration.d.ts` 由 `wrangler types` 生成，不要手动改。

## 工作流注意事项

- 改 `wrangler.jsonc`（尤其是 `durable_objects.bindings` 或 `migrations`）之后一定要跑 `npx wrangler types`，否则 `Env` 类型会过时。
- `compatibility_date` 固定在 2026-04-24，`nodejs_compat` 已开。
- 脚本写的是 **Node 原生 fetch**（18+），不要引 `node-fetch`。
- DO 实验的可观测性靠 `observability.enabled = true` + `upload_source_maps = true`，排查线上现象时优先看 Cloudflare 控制台日志。

## Cloudflare 文档约定（继承自 AGENTS.md）

你对 Workers / DO / KV / R2 / D1 / Queues / Vectorize / AI / Agents SDK 的知识可能过时。写新 binding、API 或查限额前，从 `https://developers.cloudflare.com/` 对应产品的 `/platform/limits/` 页面取当前数据。DO 专项参考 `/durable-objects/best-practices/rules-of-durable-objects/`。
