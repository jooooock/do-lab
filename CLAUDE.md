---
description: Repository guidance for Claude Code (Chinese).
---

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目性质

这是一个配合博客文章《Cloudflare Durable Objects 由浅入深》使用的**实验教学仓库**，不是生产应用。`README.md` 是文章本体，其中列出了编号实验（lab-01 到 lab-12）；每个实验演示一个 DO 并发 / 一致性 / 生命周期现象。

**现象优先**：示例的目的是**让现象出现**（故意引发丢失更新、故意阻塞并发、故意抛错）。不要把"看起来不对"的代码重构掉 —— 先读该 lab 的 `README.md` 确认意图。

## 架构：12 个独立 mini-project

仓库是 npm workspaces 根目录，每个实验是**完全自包含的一个 worker 项目**：

```
do-lab/
├── README.md             主文章（12 个实验的导引 + 原理讲解）
├── AGENTS.md             Cloudflare 文档约定
├── package.json          workspaces 根
├── tsconfig.base.json    所有 lab 共享的 TS 基础配置
├── node_modules/         依赖 hoist 到根（workspaces）
└── lab-NN/               12 个独立 worker（NN = 01..12）
    ├── README.md         这个实验做什么、怎么跑、预期输出
    ├── package.json      引用根依赖（wrangler、tsx、typescript）
    ├── tsconfig.json     extends ../tsconfig.base.json
    ├── wrangler.jsonc    name: "do-lab-NN"，只绑 1 个 DO 类
    ├── src/index.ts      ~80-150 行：DO 类 + fetch 路由（完整自包含）
    ├── scripts/test.ts   测试脚本（默认打 http://localhost:8787）
    └── worker-configuration.d.ts   wrangler types 生成
```

**每个 lab 是彼此隔离的**：`lab-05/src/index.ts` 里**只**有 Lab 5 的代码，不会出现其他实验的任何类或方法。学生打开一个文件就能读完这个 lab 涉及的所有 DO 代码。

## 常用命令

```bash
# 首次或换分支后
npm install                          # 在仓库根目录跑，workspaces 统一安装

# 开发某个 lab（每个 lab 一个独立 worker）
cd lab-05
npm run dev                          # = npx wrangler dev，监听 :8787
npm test                             # = npx tsx scripts/test.ts
npm run cf-typegen                   # = npx wrangler types，改 wrangler.jsonc 后必跑

# 部署
cd lab-05
npm run deploy                       # = npx wrangler deploy，每个 lab 独立的 worker name
URL=https://do-lab-05.<your>.workers.dev npm test   # 打生产
```

**注意**：所有 lab 本地 dev 都监听 8787，**同一时间只能跑一个**。想切 lab 先 Ctrl-C。

## Lab 映射

| 目录 | DO 类 | 绑定 | 关键端点 |
|---|---|---|---|
| `lab-01/` | Counter (KV) | COUNTER | `/increment/:name`, `/get/:name`, `/reset/:name` |
| `lab-02/` | Counter (KV + traceIncrement) | COUNTER | `/trace` |
| `lab-03/` | Counter (+ traceIncrementWithFetch) | COUNTER | `/trace-with-fetch` |
| `lab-04/` | SqlCounter | COUNTER | `/sql-{increment,get,reset}/:name` |
| `lab-05/` | Bank | BANK | `/setup`, `/transfer-{error,await,txn}` |
| `lab-06/` | Latency | LATENCY | `/write`, `/read` |
| `lab-07/` | Lifecycle | LIFECYCLE | `/inc`, `/crash` |
| `lab-08/` | StoragePerf | STORAGE_PERF | `/` |
| `lab-09/` | Order (buggy + correct) | ORDER | `/buggy`, `/correct` |
| `lab-10/` | Order (normal/blocked) | ORDER | `/normal`, `/blocked` |
| `lab-11/` | Order (heavyWork) | ORDER | `/single`, `/sharded` |
| `lab-12/` | Account (alice + bob) | ACCOUNT | `/transfer` |

Lab 01/02/03 各自定义一个同名但内容不同的 `Counter` 类——因为每个 worker 的 namespace 是隔离的，这样做既清晰又保持了每个文件的自包含。

## 工作流注意事项

- 改 `lab-NN/wrangler.jsonc`（尤其 `durable_objects.bindings` 或 `migrations`）之后必须在该 lab 目录跑 `npm run cf-typegen`，否则 `Env` 类型过时。
- `worker-configuration.d.ts` 由 `wrangler types` 生成，不要手动改；**每个 lab 各有一份**。
- SQLite-backed DO 在 `wrangler.jsonc` 用 `new_sqlite_classes`（不是 `new_classes`）。切换存储后端需要新的 migration tag。
- 脚本使用 **Node 原生 fetch**（18+），不要引 `node-fetch`。
- Lab 06 和 Lab 11 依赖真实跨机网络延迟，**必须部署到生产**才能看到完整现象。
- 不要在 lab 之间复制代码或抽公共 util——各自独立正是本项目的设计点。

## Cloudflare 文档约定（继承自 AGENTS.md）

你对 Workers / DO / KV / R2 / D1 / Queues / Vectorize / AI / Agents SDK 的知识可能过时。写新 binding、API 或查限额前，从 `https://developers.cloudflare.com/` 对应产品的 `/platform/limits/` 页面取当前数据。DO 专项参考 `/durable-objects/best-practices/rules-of-durable-objects/`（记得在 URL 尾加 `index.md` 或发 `Accept: text/markdown` 头拿 markdown 版）。
