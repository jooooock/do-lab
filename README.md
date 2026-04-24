# Cloudflare Durable Objects 由浅入深：从零开始构建分布式有状态应用

> 一篇为新手准备、但不止于入门的技术指南。每个原理都配有**可运行的实验代码**——别光读，跑起来看现象，才能真正理解 DO。

## 如何使用这篇文章

本文所有代码（包括测试脚本）都是 **TypeScript**。本仓库已经把 12 个实验**预先拆成 12 个独立的 mini-project**（`lab-01/` … `lab-12/`），每个都是一个自包含的 Cloudflare Worker 项目——学生只需 clone 下来就能一个一个学。不需要自己跑 `npm create cloudflare`。

```bash
# 1. clone 仓库（或直接下载）
git clone https://github.com/jooooock/do-lab.git do-lab
cd do-lab

# 2. 一次性安装所有 lab 的依赖（npm workspaces 会自动打通）
npm install

# 3. 想学哪个 lab，就 cd 进去
cd lab-01
npm run dev               # 终端 A：启动 wrangler dev（监听 :8787）
npm test                  # 终端 B：运行该 lab 的测试脚本，看现象
```

> **注意**：所有 lab 都默认监听 `localhost:8787`，**同一时间只能跑一个**。学下一个 lab 时先在 A 终端 Ctrl-C 结束当前 dev server。

### 每个 lab 的结构

打开任意 `lab-NN/` 目录你会看到：

```
lab-05/
├── README.md              本 lab 做什么、怎么跑、预期输出
├── package.json           dev / test / deploy / cf-typegen 脚本
├── tsconfig.json          extends ../tsconfig.base.json
├── wrangler.jsonc         独立 worker 配置，只绑 1 个 DO 类
├── src/index.ts           DO 类 + fetch 路由（~80–150 行，完整自包含）
├── scripts/test.ts        测试脚本
└── worker-configuration.d.ts   wrangler types 生成
```

**每个 lab 互相隔离**——打开 `lab-05/src/index.ts` 只会看到 Lab 5 相关的 `Bank` 类和 4 个路由，不会被其他实验的代码干扰。

### 生产环境部署

Lab 6、Lab 11 在本地 dev 看不到完整现象（本地没有跨机 follower 复制和真实负载特性），需要部署到 Cloudflare：

```bash
cd lab-06
npm run deploy            # 独立 worker：do-lab-06.<your-subdomain>.workers.dev
URL=https://do-lab-06.<your-subdomain>.workers.dev npm test
```

其他 lab 本地就能看到完整现象，不必部署。

> 💡 **关于 TypeScript 脚本里的 fetch**：Node.js 18+ 原生支持 `fetch`，无需额外依赖。

### 实验一览

| # | 目录 | 验证点 |
|---|------|-------|
| 1 | `lab-01/` | DO 原子性（无锁 5000 并发 increment） |
| 2 | `lab-02/` | Input Gate 关闭期间请求不交错 |
| 3 | `lab-03/` | `await fetch` 打开 Gate → 丢失更新 |
| 4 | `lab-04/` | 同步 SQL API 天然原子 |
| 5 | `lab-05/` | Coalescing 是崩溃持久化原子性、不是异常回滚；回滚要用 `transactionSync` |
| 6 | `lab-06/` | Output Gate 等 follower 复制（**须部署生产**才有真实延迟差） |
| 7 | `lab-07/` | `this.xxx` 内存丢失 vs SQLite 持久 |
| 8 | `lab-08/` | KV API vs SQL API 性能对比 |
| 9 | `lab-09/` | 错误 vs 正确订单处理对照（同 worker 提供 `/buggy` 和 `/correct`） |
| 10 | `lab-10/` | `blockConcurrencyWhile` 滥用导致吞吐锐减 |
| 11 | `lab-11/` | 单 DO vs 50 分片压测（**须部署生产**才能看出差距） |
| 12 | `lab-12/` | Saga 模式跨 DO 转账（幂等 + 两阶段 + 回滚） |

如果时间有限，**强烈推荐跑这三个**：Lab 2（直观看到 Gate 作用）、Lab 9（生产事故典型）、Lab 5（coalescing 真正的边界）。



## 目录

1. [为什么你需要 Durable Objects？](#1-为什么你需要-durable-objects)
2. [DO 是什么：拆解"Durable Object"这个名字](#2-do-是什么拆解durable-object这个名字)
3. [第一个 DO：一个分布式原子计数器（🧪 实验 1）](#3-第一个-do一个分布式原子计数器)
4. [深入并发模型：Input Gates、Output Gates 与 Write Coalescing（🧪 实验 2-6）](#4-深入并发模型)
5. [对象生命周期：从诞生到休眠到复活（🧪 实验 7）](#5-对象生命周期)
6. [存储：从 KV 到 SQLite-in-DO（🧪 实验 8）](#6-存储从-kv-到-sqlite-in-do)
7. [实战项目：实时协作聊天室](#7-实战项目实时协作聊天室)
8. [底层揭秘：Storage Relay Service](#8-底层揭秘storage-relay-service)
9. [常见陷阱与最佳实践（🧪 实验 9-12）](#9-常见陷阱与最佳实践)
10. [DO vs D1 vs KV：怎么选？](#10-do-vs-d1-vs-kv怎么选)
11. [进阶：Alarms、Hibernation 与成本优化](#11-进阶)

---

## 1. 为什么你需要 Durable Objects？

在你决定学习一项新技术前，我们先问一个问题：**传统 Serverless 到底有什么毛病？**

### 1.1 传统 Serverless 的"无状态诅咒"

典型的 Serverless 架构长这样：

```
客户端 → Worker/Lambda（无状态） → 数据库（有状态）
          ↑                         ↑
      随机路由                    单点/多区域复制
```

**问题 1：状态被放逐**

Worker 是无状态的，每次请求可能落在不同实例上。想保存状态？去数据库查。但数据库在另一个数据中心，每次查询带来 5~50ms 的网络延迟。

**问题 2：无法协调**

假设你在做一个在线协作文档，Alice 和 Bob 同时编辑。他们的请求被随机路由到不同 Worker 实例，这两个实例完全不知道对方的存在——**没有一个"会合点"**。传统做法是用 Redis pub/sub 或者 WebSocket 服务器来"代理"这个协调，但这又得自己维护一个有状态的服务，Serverless 的好处就没了。

**问题 3：强一致性与低延迟不可兼得**

数据库在欧洲，用户在亚洲，每次写入都要跨洲。要低延迟？那就放弃强一致。要强一致？那就忍受延迟。

### 1.2 Durable Objects 的回答

DO 的核心思想一句话概括：

> **把代码塞到数据所在的那台机器上，而且是同一个线程里。**

这带来三个直接后果：

1. **代码和存储共处一线程**，查询延迟从毫秒级降到微秒级；
2. **每个"对象"全球唯一**，天然成为协调点，WebSocket 连上来就能广播；
3. **运行时帮你防并发**——不用锁、不用事务隔离级别，大部分代码天然正确。

这不是把传统数据库搬到边缘。这是把**计算和存储合并成一个新的基本单元**。用学术的话说，DO 是**云原生的 Actor 模型**——每个对象是一个独立的 Actor，有自己的状态和单线程事件循环，通过异步消息通信。

---

## 2. DO 是什么：拆解"Durable Object"这个名字

Cloudflare 的命名工程师挺实诚的——这个名字每个词都有讲究。我们拆开看：

### 2.1 Object（对象）

DO 就是**面向对象的对象**。字面意义上的 JavaScript class：

```typescript
import { DurableObject } from "cloudflare:workers";

export class Counter extends DurableObject {
  async increment() { /* ... */ }
  async getValue() { /* ... */ }
}
```

外部 Worker 调用 DO 的方法，就像调用本地对象的方法一样自然。底层是 RPC：参数被序列化、跨网络传输、在目标机器上反序列化执行、结果再传回。你不用关心这个过程，但知道它存在很重要——**参数和返回值必须是可序列化的**（基本类型、普通对象、ArrayBuffer 等；函数、类实例、循环引用都不行）。

### 2.2 Unique（唯一）

**全世界只有一个同名实例在运行**。

你用名字（比如 `"flight-CA123-2026-04-23"`）去找一个 DO：

- 第一次调用时，Cloudflare 找一台离你近的机器把它启动起来；
- 之后全世界所有用同一个名字访问它的请求，**无论从哪个洲发出**，都会被路由到这一个实例；
- 空闲一段时间后，这个实例会被"休眠"（evict），下次被访问时再恢复，状态从磁盘读回。

这就是"协调点"的来源：你给一个聊天室一个 DO，全球用户的消息自然汇聚到一起。

### 2.3 Durable（持久化）

和普通 JS 对象不同，DO 的状态可以**写到磁盘上**。并且这个磁盘**就在它自己运行的机器上**，存储是对象私有的。

```
普通 Worker：     代码 ←→ 网络 ←→ 数据库（几十毫秒）
Durable Object： 代码 ←→ 同线程调用 ←→ SQLite（微秒级）
```

---

## 3. 第一个 DO：一个分布式原子计数器

### 3.1 项目代码

`wrangler.jsonc`：

```jsonc
{
  "name": "do-lab",
  "main": "src/index.ts",
  "compatibility_date": "2025-04-14",
  "durable_objects": {
    "bindings": [
      { "name": "COUNTER", "class_name": "Counter" }
    ]
  },
  "migrations": [
    { "tag": "v1", "new_sqlite_classes": ["Counter"] }
  ]
}
```

`src/index.ts`：

```typescript
import { DurableObject } from "cloudflare:workers";

export class Counter extends DurableObject<Env> {
  async increment(): Promise<number> {
    let value: number = (await this.ctx.storage.get("count")) ?? 0;
    value++;
    await this.ctx.storage.put("count", value);
    return value;
  }

  async getValue(): Promise<number> {
    return (await this.ctx.storage.get("count")) ?? 0;
  }

  async reset(): Promise<void> {
    await this.ctx.storage.put("count", 0);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const name = url.pathname.split("/")[2] || "default";
    const stub = env.COUNTER.getByName(name);

    if (url.pathname.startsWith("/increment/")) {
      const v = await stub.increment();
      return new Response(`${name}: ${v}`);
    }
    if (url.pathname.startsWith("/reset/")) {
      await stub.reset();
      return new Response(`${name}: reset`);
    }
    if (url.pathname.startsWith("/get/")) {
      const v = await stub.getValue();
      return new Response(`${name}: ${v}`);
    }
    return new Response("Try /increment/NAME, /get/NAME, /reset/NAME", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

interface Env {
  COUNTER: DurableObjectNamespace<Counter>;
}
```

> 💡 **关键点**：`new_sqlite_classes`（不是 `new_classes`）。旧的 KV 后端只保留向后兼容，**新项目一律用 SQLite 后端**。

### 🧪 实验 1：验证计数器的原子性

新建 `scripts/lab-01.ts`：

```typescript
// scripts/lab-01.ts
// 运行: npx tsx scripts/lab-01.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";
const COUNTER_NAME = "lab1-atomic";
const TOTAL_REQUESTS = 500;
const CONCURRENCY = 50;

/** 用 Promise pool 控制并发度 */
async function pool<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  const executing: Promise<void>[] = [];
  for (const item of items) {
    const p = fn(item).then(() => {
      executing.splice(executing.indexOf(p), 1);
    });
    executing.push(p);
    if (executing.length >= limit) {
      await Promise.race(executing);
    }
  }
  await Promise.all(executing);
}

async function main() {
  console.log("=== 重置计数器 ===");
  const resetRes = await fetch(`${BASE_URL}/reset/${COUNTER_NAME}`);
  console.log(await resetRes.text());

  console.log(`\n=== 并发发送 ${TOTAL_REQUESTS} 个 increment 请求（并发度 ${CONCURRENCY}）===`);
  const start = Date.now();

  const tasks = Array.from({ length: TOTAL_REQUESTS }, (_, i) => i);
  await pool(tasks, CONCURRENCY, async () => {
    await fetch(`${BASE_URL}/increment/${COUNTER_NAME}`);
  });

  console.log(`Done in ${Date.now() - start}ms`);

  console.log("\n=== 最终值 ===");
  const finalRes = await fetch(`${BASE_URL}/get/${COUNTER_NAME}`);
  const finalText = await finalRes.text();
  console.log(finalText);

  // 自动验证
  const match = finalText.match(/(\d+)$/);
  if (match && parseInt(match[1]) === TOTAL_REQUESTS) {
    console.log(`\n✅ 原子性验证通过：期望 ${TOTAL_REQUESTS}, 实际 ${match[1]}`);
  } else {
    console.log(`\n❌ 验证失败：期望 ${TOTAL_REQUESTS}, 实际 ${match?.[1] ?? "unknown"}`);
  }
}

main().catch(console.error);
```

**运行**：

```bash
# 终端 1
npx wrangler dev

# 终端 2
npx tsx scripts/lab-01.ts
```

**预期输出**：

```
=== 重置计数器 ===
lab1-atomic: reset

=== 并发发送 500 个 increment 请求（并发度 50）===
Done in 1250ms

=== 最终值 ===
lab1-atomic: 500

✅ 原子性验证通过：期望 500, 实际 500
```

**🔍 你看到了什么？**

最终值**严格等于 500**。即使 50 个请求并发发送，每个请求都是"读 → +1 → 写"，没有任何一次更新丢失。

**如果你在传统 Node.js + Redis 环境下写同样的代码**（读-改-写不加锁），并发 500 次下最终值通常只有 300~450，因为会发生经典的"丢失更新"。

这就是 DO 的第一个魔法——**你什么锁都没加，但代码天然正确**。

为什么？答案在下一节。

---

## 4. 深入并发模型

这一节是整篇文章的技术核心。搞懂它，你才能真正"看穿" DO。

### 4.1 出发点：JavaScript 的 async 交错问题

JavaScript 没有线程。一段同步代码开始执行后，不会被任何东西打断，直到它自己结束或遇到 `await`。

但——**`await` 会把控制权交还给事件循环**，事件循环可能去执行另一个 Promise 的 continuation，或者另一个事件的 handler。这就是传统异步代码里的"交错"（interleaving）问题。

在传统 Node.js 环境下，"读-改-写" 没有原子性保证：

```
t1: 请求 A 执行 await db.get("count") → 返回 5，A 挂起等网络
t2: 事件循环跑请求 B，B 执行 await db.get("count") → 返回 5（A 还没写回）
t3: A 恢复，db.put(6)
t4: B 恢复，db.put(6)
结果：+1 丢了一次
```

按理说 DO 也是 JavaScript，也是 async/await，为什么实验 1 没有丢更新？

### 4.2 Input Gates：DO 如何关闭"交错的大门"

DO runtime 加了一道闸门，叫 **Input Gate**：

> **当 DO 在 `await` 一个"受保护的"操作时，Input Gate 关闭——新的请求、新的事件都会被挡在门外，不能开始执行。**

哪些操作受保护？

- ✅ **所有 storage 操作**（`ctx.storage.get/put/delete`、`sql.exec` 等）
- ❌ **外部 I/O**（`fetch()` 调用外部 API）
- ❌ **其他异步操作**（`setTimeout` Promise 等）

### 🧪 实验 2：观察 Input Gate 的存在

我们让 DO 方法内部打一个时间戳序列，验证并发请求是否交错。

修改 `src/index.ts`，给 `Counter` 加一个 `traceIncrement` 方法：

```typescript
export class Counter extends DurableObject<Env> {
  // ...保留上面的 increment/getValue/reset...

  // 新增：带时间戳的 increment
  async traceIncrement(reqId: string): Promise<string[]> {
    const log: string[] = [];
    log.push(`[${reqId}] start ${Date.now()}`);

    const v: number = (await this.ctx.storage.get("count")) ?? 0;
    log.push(`[${reqId}] read=${v} ${Date.now()}`);

    await this.ctx.storage.put("count", v + 1);
    log.push(`[${reqId}] wrote=${v + 1} ${Date.now()}`);

    log.push(`[${reqId}] end ${Date.now()}`);
    return log;
  }

  // 记录所有请求的执行轨迹
  async getTrace(): Promise<string[]> {
    return (await this.ctx.storage.get("trace")) ?? [];
  }

  async appendTrace(lines: string[]): Promise<void> {
    const prev = (await this.ctx.storage.get<string[]>("trace")) ?? [];
    await this.ctx.storage.put("trace", [...prev, ...lines]);
  }

  async clearTrace(): Promise<void> {
    await this.ctx.storage.delete("trace");
    await this.ctx.storage.put("count", 0);
  }
}
```

在 Worker 入口加一个路由来并发调用并收集 trace：

```typescript
if (url.pathname === "/lab2") {
  const stub = env.COUNTER.getByName("lab2");
  await stub.clearTrace();

  // 同时发起 5 个并发请求
  const results = await Promise.all(
    [1, 2, 3, 4, 5].map(async (i) => {
      return await stub.traceIncrement(`req${i}`);
    })
  );

  // 把所有 trace 按时间排序后返回
  const allLines = results.flat();
  return new Response(allLines.join("\n"));
}
```

**运行**：

新建 `scripts/lab-02.ts`：

```typescript
// scripts/lab-02.ts
// 运行: npx tsx scripts/lab-02.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 2: 观察 Input Gate 是否阻止请求交错 ===\n");

  const res = await fetch(`${BASE_URL}/lab2`);
  const text = await res.text();

  console.log("执行轨迹（按收集顺序）：");
  console.log(text);

  // 解析出每个请求的 start/end 时间，判断是否交错
  const lines = text.split("\n");
  const reqTimes: Record<string, { start?: number; end?: number }> = {};

  for (const line of lines) {
    const m = line.match(/\[(req\d+)\] (start|end) (\d+)/);
    if (m) {
      const [, reqId, event, ts] = m;
      reqTimes[reqId] ??= {};
      if (event === "start") reqTimes[reqId].start = parseInt(ts);
      if (event === "end") reqTimes[reqId].end = parseInt(ts);
    }
  }

  // 按 start 时间排序
  const sorted = Object.entries(reqTimes)
    .filter(([, t]) => t.start && t.end)
    .sort((a, b) => a[1].start! - b[1].start!);

  console.log("\n=== 交错检测 ===");
  let interleaved = false;
  for (let i = 0; i < sorted.length - 1; i++) {
    const [currId, curr] = sorted[i];
    const [nextId, next] = sorted[i + 1];
    if (next.start! < curr.end!) {
      console.log(`❌ ${currId} 和 ${nextId} 交错了！${currId} 在 ${curr.end} 结束，${nextId} 在 ${next.start} 开始`);
      interleaved = true;
    }
  }

  if (!interleaved) {
    console.log("✅ 没有任何请求交错。Input Gate 工作正常：每个请求完整执行完才开始下一个。");
  }
}

main().catch(console.error);
```

```bash
npx tsx scripts/lab-02.ts
```

**预期输出**（时间戳会不同，但顺序结构一致）：

```
[req1] start 1714500000000
[req1] read=0 1714500000001
[req1] wrote=1 1714500000002
[req1] end 1714500000002
[req2] start 1714500000002
[req2] read=1 1714500000003
[req2] wrote=2 1714500000003
[req2] end 1714500000003
[req3] start 1714500000003
[req3] read=2 1714500000004
...
```

**🔍 你看到了什么？**

**每个请求完整执行完才开始下一个**——没有任何交错！req1 的 `end` 发生在 req2 的 `start` 之前。

如果在传统 Node.js 里做同样的实验，你会看到：

```
[req1] start ...
[req2] start ...   ← req1 还在 await，req2 就开始了
[req1] read=0 ...
[req2] read=0 ...  ← 两个请求都读到 0！
...
```

**结论**：`await this.ctx.storage.get/put` 期间，Input Gate 关闭，其他请求无法开始。这就是为什么实验 1 里 500 次并发 increment 严格得到 500。

### 4.3 `fetch()` 为什么会打开 Gate？

因为外部 HTTP 请求可能耗时几百毫秒甚至几秒。如果这时还关着 gate，DO 就被一个慢请求堵死了，吞吐量崩溃。

### 🧪 实验 3：观察 fetch() 打开 Gate 的证据

加一个新方法，在中间调用外部 HTTP：

```typescript
async traceIncrementWithFetch(reqId: string): Promise<string[]> {
  const log: string[] = [];
  log.push(`[${reqId}] start ${Date.now()}`);

  const v: number = (await this.ctx.storage.get("count")) ?? 0;
  log.push(`[${reqId}] read=${v} ${Date.now()}`);

  // 🔴 关键：这里 await 一个外部 fetch（慢 HTTP 服务）
  // 用 httpbin 的 delay/1 接口，会阻塞 1 秒
  log.push(`[${reqId}] before fetch ${Date.now()}`);
  try {
    await fetch("https://httpbin.org/delay/1");
  } catch (e) {
    // 忽略错误
  }
  log.push(`[${reqId}] after fetch ${Date.now()}`);

  await this.ctx.storage.put("count", v + 1);
  log.push(`[${reqId}] wrote=${v + 1} ${Date.now()}`);

  return log;
}
```

Worker 入口加：

```typescript
if (url.pathname === "/lab3") {
  const stub = env.COUNTER.getByName("lab3");
  await stub.clearTrace();

  const results = await Promise.all(
    [1, 2, 3].map(async (i) => stub.traceIncrementWithFetch(`req${i}`))
  );
  return new Response(results.flat().join("\n"));
}
```

**运行**：

新建 `scripts/lab-03.ts`：

```typescript
// scripts/lab-03.ts
// 运行: npx tsx scripts/lab-03.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 3: 观察 fetch() 打开 Input Gate ===\n");
  console.log("(每个请求中间会 await 一个外部慢接口，持续 1 秒)\n");

  const start = Date.now();
  const res = await fetch(`${BASE_URL}/lab3`);
  const text = await res.text();
  const elapsed = Date.now() - start;

  console.log("执行轨迹：");
  console.log(text);
  console.log(`\n总耗时: ${elapsed}ms`);

  // 解析：检测是否在 req1 的 fetch 期间 req2 进来了
  const lines = text.split("\n");
  const events: Array<{ req: string; event: string; ts: number }> = [];
  for (const line of lines) {
    const m = line.match(/\[(req\d+)\] (start|read=\d+|before fetch|after fetch|wrote=\d+) (\d+)/);
    if (m) {
      events.push({ req: m[1], event: m[2], ts: parseInt(m[3]) });
    }
  }

  // 检测：req1 的 "before fetch" 到 "after fetch" 之间，是否有其他请求的 start/read
  const req1BeforeFetch = events.find(e => e.req === "req1" && e.event === "before fetch");
  const req1AfterFetch = events.find(e => e.req === "req1" && e.event === "after fetch");

  if (req1BeforeFetch && req1AfterFetch) {
    const interleaved = events.filter(
      e => e.req !== "req1" &&
           e.ts > req1BeforeFetch.ts &&
           e.ts < req1AfterFetch.ts &&
           (e.event === "start" || e.event.startsWith("read"))
    );

    console.log("\n=== 交错检测 ===");
    if (interleaved.length > 0) {
      console.log(`⚠️ 在 req1 的 fetch 期间，以下事件发生了（证明 gate 打开了）：`);
      for (const e of interleaved) {
        console.log(`   [${e.req}] ${e.event}`);
      }
    }

    // 检测丢失更新
    const writes = events.filter(e => e.event.startsWith("wrote=")).map(e => ({
      req: e.req,
      value: parseInt(e.event.split("=")[1]),
    }));
    const uniqueWrittenValues = new Set(writes.map(w => w.value));

    console.log(`\n=== 丢失更新检测 ===`);
    console.log(`3 个请求分别写入了:`, writes.map(w => `${w.req}→${w.value}`).join(", "));
    if (uniqueWrittenValues.size < writes.length) {
      console.log(`❌ 多个请求写入了相同值，说明发生了丢失更新（期望 1/2/3，实际只有 ${[...uniqueWrittenValues].join(", ")}）`);
    } else {
      console.log(`✅ 没有丢失更新`);
    }
  }
}

main().catch(console.error);
```

```bash
npx tsx scripts/lab-03.ts
```

**预期输出**（注意时间戳的交错）：

```
[req1] start 1714500000000
[req1] read=0 1714500000001
[req1] before fetch 1714500000001
[req2] start 1714500000001         ← req2 开始了！尽管 req1 还在 fetch
[req2] read=0 1714500000002        ← req2 读到的还是 0
[req2] before fetch 1714500000002
[req3] start 1714500000002
[req3] read=0 1714500000003        ← req3 也读到 0！
[req3] before fetch 1714500000003
[req1] after fetch 1714500001050   ← 1 秒后
[req1] wrote=1 1714500001051
[req2] after fetch 1714500001080
[req2] wrote=1 1714500001081       ← ⚠️ 覆盖为 1，而不是 2！
[req3] after fetch 1714500001100
[req3] wrote=1 1714500001101       ← ⚠️ 再次覆盖为 1！
```

**🔍 你看到了什么？**

- req1 `await fetch` 时，Input Gate 打开，req2 进来开始执行
- req2 读到的 count 还是 **0**（因为 req1 还没写）
- 最终三个请求都写入了 1，**丢失了两次 +1**

**结论**：`await fetch()`（或任何非 storage 的 await）**会**打开 gate，让新请求交错执行。这是 DO 的一个重要事实——**跨 `await fetch()` 的状态检查不是原子的**。

如何解决？第 9 节专门讲。

### 4.4 SQL API：同步的 Storage

对于 SQLite-backed DO，`ctx.storage.sql.exec()` 是**同步**的，不是 `Promise`：

```typescript
// 注意：没有 await！
const cursor = this.ctx.storage.sql.exec("SELECT * FROM users WHERE id = ?", userId);
const user = [...cursor][0];
```

为什么？因为 SQLite 作为库嵌入同一个线程，绝大部分查询在微秒级完成，根本不需要异步。

### 🧪 实验 4：SQL API 同步性的实测

把 Counter 改成用 SQL：

```typescript
export class Counter extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS counter (id INTEGER PRIMARY KEY, value INTEGER)
      `);
      this.ctx.storage.sql.exec(
        `INSERT OR IGNORE INTO counter (id, value) VALUES (1, 0)`
      );
    });
  }

  async sqlIncrement(): Promise<number> {
    // 注意：完全同步，没有 await
    const row = this.ctx.storage.sql
      .exec<{ value: number }>("SELECT value FROM counter WHERE id = 1")
      .one();
    const next = row.value + 1;
    this.ctx.storage.sql.exec(
      "UPDATE counter SET value = ? WHERE id = 1", next
    );
    return next;
  }

  async sqlGet(): Promise<number> {
    return this.ctx.storage.sql
      .exec<{ value: number }>("SELECT value FROM counter WHERE id = 1")
      .one().value;
  }

  async sqlReset(): Promise<void> {
    this.ctx.storage.sql.exec("UPDATE counter SET value = 0 WHERE id = 1");
  }
}
```

Worker 入口新路由：

```typescript
if (url.pathname.startsWith("/sql-increment/")) {
  const stub = env.COUNTER.getByName(url.pathname.split("/")[2]);
  return new Response(String(await stub.sqlIncrement()));
}
if (url.pathname.startsWith("/sql-reset/")) {
  await env.COUNTER.getByName(url.pathname.split("/")[2]).sqlReset();
  return new Response("reset");
}
if (url.pathname.startsWith("/sql-get/")) {
  const v = await env.COUNTER.getByName(url.pathname.split("/")[2]).sqlGet();
  return new Response(String(v));
}
```

**运行**：

新建 `scripts/lab-04.ts`：

```typescript
// scripts/lab-04.ts
// 运行: npx tsx scripts/lab-04.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";
const NAME = "lab4";
const TOTAL = 1000;
const CONCURRENCY = 100;

async function pool<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  const executing: Promise<void>[] = [];
  for (const item of items) {
    const p = fn(item).then(() => {
      executing.splice(executing.indexOf(p), 1);
    });
    executing.push(p);
    if (executing.length >= limit) await Promise.race(executing);
  }
  await Promise.all(executing);
}

async function main() {
  console.log("=== 实验 4: 同步 SQL API 压测 ===\n");

  await fetch(`${BASE_URL}/sql-reset/${NAME}`);

  const start = Date.now();
  await pool(Array.from({ length: TOTAL }, (_, i) => i), CONCURRENCY, async () => {
    await fetch(`${BASE_URL}/sql-increment/${NAME}`);
  });
  const elapsed = Date.now() - start;

  const finalRes = await fetch(`${BASE_URL}/sql-get/${NAME}`);
  const finalValue = parseInt(await finalRes.text());

  console.log(`并发 ${CONCURRENCY}，总共 ${TOTAL} 个 sql-increment 请求`);
  console.log(`耗时: ${elapsed}ms (${Math.round(TOTAL * 1000 / elapsed)} req/s)`);
  console.log(`最终值: ${finalValue}`);

  if (finalValue === TOTAL) {
    console.log(`\n✅ 原子性验证通过：SQL API 同步执行，完全无竞态`);
  } else {
    console.log(`\n❌ 丢失了 ${TOTAL - finalValue} 次更新`);
  }
}

main().catch(console.error);
```

```bash
npx tsx scripts/lab-04.ts
```

**预期输出**：

```
=== 实验 4: 同步 SQL API 压测 ===

并发 100，总共 1000 个 sql-increment 请求
耗时: 2840ms (352 req/s)
最终值: 1000

✅ 原子性验证通过：SQL API 同步执行，完全无竞态
```

**🔍 关键对比**：

- 第 3 节的 KV API 版本（用 `await storage.get/put`）—— 正确
- 这个版本的 SQL API（完全同步，没有任何 await）—— **也正确，而且更快**

因为 SQL 完全同步，`sqlIncrement` 里 `SELECT → UPDATE` 整个函数是一个不可打断的同步代码段。Input Gate 根本没机会打开，并发自然不存在。

**推论**：优先使用 SQL API。不仅快，还完全避开了 async/await 带来的心智负担。

### 4.5 Write Coalescing：连续写入被打包提交（⚠️ 不是异常回滚）

> **⚠️ 纠正**：本章早期版本把"write coalescing"说成了"连续同步写中途抛错会自动回滚"。这是错的，官方文档不支持这种语义。下面这版已按 Cloudflare 官方文档和实测结果订正。

看这段代码：

```typescript
async transfer(fromId: string, toId: string, amount: number) {
  this.ctx.storage.sql.exec(
    "UPDATE accounts SET balance = balance - ? WHERE id = ?",
    amount, fromId
  );
  this.ctx.storage.sql.exec(
    "UPDATE accounts SET balance = balance + ? WHERE id = ?",
    amount, toId
  );
  // 中间没有 await —— 这两个写会被 coalesce 成一批一起 flush
}
```

**Write coalescing 到底保证什么？**

Cloudflare 官方 blog "Durable Objects: Easy, Fast, Correct" 原文：

> *writes are automatically coalesced. That is, if you perform multiple put() or delete() operations without awaiting them or anything else in between, then the operations are automatically grouped together and stored atomically.* **In the case of a sudden power failure**, *after coming back up, either all of the writes will have been stored, or none of them will.*

关键限定语在 "In case of a **machine failure**"。Coalescing 保证的是：

1. **持久化原子性**：多个连续同步写被合并成一次 flush → follower → R2 的路径，机器崩溃后要么全落盘要么全没；
2. **性能**：只付一次跨节点复制的延迟。

它**不保证**：JS 里抛个异常就撤销已经执行过的 `sql.exec`。`sql.exec` 是直接对本地 SQLite 下语句，立即生效。

### 🧪 实验 5：实测 coalescing ≠ 异常回滚；要回滚得用 transactionSync

实验做三个对照：

```typescript
// ❌ 方案 A：无 await + throw（误解：以为会被 coalescing 回滚）
async transferWithError(amount: number): Promise<void> {
  this.ctx.storage.sql.exec(
    "UPDATE accounts SET balance = balance - ? WHERE id = 'alice'", amount
  );
  throw new Error("Simulated failure!");
  // 下面这行永远不会执行
  this.ctx.storage.sql.exec(
    "UPDATE accounts SET balance = balance + ? WHERE id = 'bob'", amount
  );
}

// ❌ 方案 B：中间插 await + throw（用于对照：结果跟 A 一样，证明关键不在 await）
async transferWithAwait(amount: number): Promise<void> {
  this.ctx.storage.sql.exec(
    "UPDATE accounts SET balance = balance - ? WHERE id = 'alice'", amount
  );
  await this.ctx.storage.get("some-random-key");
  throw new Error("Simulated failure after await!");
}

// ✅ 方案 C：显式 transactionSync —— 这才是真正会回滚的 API
// sqlite-storage-api 文档原文："If callback() throws an exception,
// the transaction will be rolled back."
async transferWithTxn(amount: number): Promise<void> {
  this.ctx.storage.transactionSync(() => {
    this.ctx.storage.sql.exec(
      "UPDATE accounts SET balance = balance - ? WHERE id = 'alice'", amount
    );
    throw new Error("Simulated failure inside txn!");
    this.ctx.storage.sql.exec(
      "UPDATE accounts SET balance = balance + ? WHERE id = 'bob'", amount
    );
  });
}
```

对应的三个 worker 路由 `/lab5-transfer-error`、`/lab5-transfer-await`、`/lab5-transfer-txn` 结构相同：各自调用方法、吞掉异常、返回 `getBalances()`。完整代码见 [src/index.ts](src/index.ts)。

测试脚本见 [scripts/lab-05.ts](scripts/lab-05.ts)，运行：

```bash
npx tsx scripts/lab-05.ts
```

**预期输出**：

```
步骤 1: 初始化 (alice=100, bob=100)
步骤 2: ❌ 无事务 + throw     → alice=50, bob=100  （UPDATE 没有回滚）
步骤 3: ❌ 有 await + throw   → alice=50, bob=100  （跟步骤 2 一样）
步骤 4: ✅ transactionSync + throw → alice=100, bob=100  （真正 ROLLBACK）
```

**🔍 你看到了什么？**

- 步骤 2：UPDATE 已经落到本地 SQLite，`throw` 不触发任何回滚。**"连续同步写"不等于"事务"。**
- 步骤 3：多了个 await 也是同样结果，说明 **"有没有 await" 不是决定因素**——真正的分界是"有没有显式事务"。
- 步骤 4：`ctx.storage.transactionSync(callback)` 用 SQLite 原生事务包裹；callback 抛错 → SQLite 执行 `ROLLBACK`；账本恢复原状。

**结论**：

| 需求 | 用什么 |
|---|---|
| 批量写的**崩溃原子性** + 性能（少付一次 follower 复制） | 隐式：连续同步 `sql.exec`，中间不插 await |
| **异常发生时回滚已执行的写**（真正意义的事务） | 显式：`ctx.storage.transactionSync(() => { ... })`，callback 必须同步 |

官方文档 `sqlite-storage-api` 对 `transactionSync` 的定义：

> Invokes `callback()` wrapped in a transaction, and returns its result. **If `callback()` throws an exception, the transaction will be rolled back.** The callback must complete synchronously, that is, it should not be declared `async` nor otherwise return a Promise. Only synchronous storage operations can be part of the transaction.

### 4.6 Output Gates：写确认前不让响应出门

再来一个问题：SQL API 同步返回后，数据真的落盘了吗？

答案：**还没**。但这不是 bug，而是 DO 的设计——**你不用担心**。

### 🧪 实验 6：测量 Output Gate 的延迟

测量一下"一个带写入的请求"和"一个纯读取的请求"的响应时间差：

```typescript
async writeSomething(): Promise<string> {
  this.ctx.storage.sql.exec(
    "INSERT OR REPLACE INTO counter (id, value) VALUES (99, ?)",
    Date.now()
  );
  return "ok";
}

async readOnly(): Promise<string> {
  const row = this.ctx.storage.sql
    .exec<{ value: number }>("SELECT value FROM counter WHERE id = 99")
    .one();
  return `value: ${row.value}`;
}
```

Worker 入口：

```typescript
if (url.pathname === "/lab6-write") {
  const start = Date.now();
  await env.COUNTER.getByName("lab6").writeSomething();
  return new Response(`write took ${Date.now() - start}ms`);
}
if (url.pathname === "/lab6-read") {
  const start = Date.now();
  await env.COUNTER.getByName("lab6").readOnly();
  return new Response(`read took ${Date.now() - start}ms`);
}
```

**运行（部署到生产后）**：

新建 `scripts/lab-06.ts`：

```typescript
// scripts/lab-06.ts
// 运行: URL=https://your-worker.workers.dev npx tsx scripts/lab-06.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";
const ROUNDS = 20;

async function measure(endpoint: string): Promise<number> {
  const start = Date.now();
  await fetch(`${BASE_URL}${endpoint}`);
  return Date.now() - start;
}

async function main() {
  console.log("=== 实验 6: 测量 Output Gate 的复制延迟 ===\n");
  console.log(`Running ${ROUNDS} rounds each...\n`);

  // 预热（避免冷启动影响）
  await measure("/lab6-write");
  await measure("/lab6-read");

  const writeTimes: number[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    writeTimes.push(await measure("/lab6-write"));
  }

  const readTimes: number[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    readTimes.push(await measure("/lab6-read"));
  }

  const avg = (arr: number[]) => Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
  const median = (arr: number[]) => {
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  console.log(`写请求 (/lab6-write):`);
  console.log(`  avg=${avg(writeTimes)}ms  median=${median(writeTimes)}ms`);
  console.log(`  samples: ${writeTimes.join(", ")}ms`);

  console.log(`\n读请求 (/lab6-read):`);
  console.log(`  avg=${avg(readTimes)}ms  median=${median(readTimes)}ms`);
  console.log(`  samples: ${readTimes.join(", ")}ms`);

  const diff = avg(writeTimes) - avg(readTimes);
  console.log(`\n写 vs 读的差值: ~${diff}ms`);
  console.log(`这个差值主要来自 Output Gate 等待 Storage Relay Service 把变更复制到 ≥3 个 follower 节点。`);

  if (BASE_URL.includes("localhost")) {
    console.log(`\n⚠️ 你在本地运行 (wrangler dev)，看不到真实的 follower 复制延迟。`);
    console.log(`   运行 'npx wrangler deploy' 部署到生产后，用 URL=https://your-worker.workers.dev 再跑一次。`);
  }
}

main().catch(console.error);
```

```bash
# 部署后
npx wrangler deploy

# 指向生产 URL 运行
URL=https://your-worker.workers.dev npx tsx scripts/lab-06.ts
```

**预期输出**（生产环境近似）：

```
=== 实验 6: 测量 Output Gate 的复制延迟 ===

Running 20 rounds each...

写请求 (/lab6-write):
  avg=62ms  median=60ms
  samples: 58, 61, 63, 60, 65, ...

读请求 (/lab6-read):
  avg=11ms  median=10ms
  samples: 10, 12, 11, 9, 13, ...

写 vs 读的差值: ~51ms
这个差值主要来自 Output Gate 等待 Storage Relay Service 把变更复制到 ≥3 个 follower 节点。
```

**🔍 你看到了什么？**

- **读请求**：~10ms（主要是网络 RTT）
- **写请求**：~50-80ms（除了网络 RTT，还有 "等 follower 复制确认" 的时间）

**这就是 Output Gate 在工作**：你的 `writeSomething` 函数同步返回了 "ok"，但这个 "ok" 被 Output Gate 拦住了，等到 Storage Relay Service 把变更复制到 3+ 个 follower 节点（通常 50ms 左右）后才真正发给客户端。

如果写失败了会怎样？Output Gate 会丢弃那个"虚假的成功响应"，客户端看到错误，DO 被重启。**客户端永远不会看到"响应说成功但数据没存"的情况**。

### 4.7 小结：DO 并发模型的四层保护

| 机制 | 解决什么 | 对代码的影响 |
|------|---------|------------|
| **单线程** | 多 CPU 并行导致的竞态 | 不需要内存锁 |
| **Input Gate** | async/await 交错导致的竞态 | storage await 期间不被打断 |
| **Write Coalescing** | 崩溃时的部分持久化 | 连续同步写打包 flush，machine failure 时要么全落盘要么全丢（想要异常回滚须显式 `transactionSync`） |
| **Output Gate** | 写未持久化就响应 | "成功"响应即持久 |

**一句话：DO 把你从并发编程的大部分心智负担中解放出来。** 你依然要理解哪里会 await 外部 I/O（gate 会打开），但不需要锁、事务隔离级别、mutex、semaphore 这些传统武器。

---

## 5. 对象生命周期

理解对象生命周期对写出正确的代码非常重要——特别是关于 in-memory state 什么时候会丢。

### 5.1 三个生命周期阶段

```
[冷启动]  →  [活跃/在内存]  →  [休眠/Evict]  →  [冷启动]
   ↑                              ↓
   └──── 下次有请求到达 ──────────┘
```

**1. 冷启动（Instantiation）**

首次访问、或从休眠中被唤醒时：
- Cloudflare 选一台目标机器（基于地理位置、负载等）
- 从 Storage Relay Service 下载最新的 SQLite 快照和 WAL
- 在目标机器上实例化 SQLite 数据库
- 调用 DO 类的 `constructor`
- 开始处理请求

**2. 活跃（In Memory）**

对象驻留在内存中：
- `this.xxx` 这些类属性有效
- SQLite 数据库打开，数据缓存在内存
- 所有请求都路由到这一个实例

**3. 休眠（Eviction）**

对象空闲一段时间后被从内存中踢出（官方文档只说 *"for a short period"*、*"not evicted from memory"*，**没有承诺具体的秒数，不要把业务逻辑建立在某个时长的假设上**）：
- 类实例被销毁 —— **所有 `this.xxx` 属性丢失！**
- SQLite 数据库关闭（但数据在磁盘+R2 中仍然安全）
- 从内存中释放，不再计费 duration
- **但 WebSocket 连接可以保留**（通过 Hibernation API，见第 11 节）

### 5.2 什么会把对象"留住"不让休眠？

根据官方文档：

- 有正在处理的请求或 pending I/O
- 有未完成的 alarm 回调
- 有等待被 deliver 的 WebSocket 消息

**注意**：普通的 `setTimeout` 或未完成的 Promise 不会阻止 eviction。想做定时任务要用 **Alarms**（第 11 节）。

### 🧪 实验 7：内存状态 vs 持久状态的区别

这个实验让你亲眼看到"对象重启后内存清零，但 SQLite 数据保留"。

添加两个计数器版本——内存的和持久的：

```typescript
export class LifecycleDemo extends DurableObject<Env> {
  // 💥 内存状态：休眠/崩溃后丢失
  inMemoryCount: number = 0;

  // 实例启动时间（每次实例化都是新的）
  instanceStartedAt: number = Date.now();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS persistent_count (id INTEGER PRIMARY KEY, value INTEGER)
      `);
      this.ctx.storage.sql.exec(
        `INSERT OR IGNORE INTO persistent_count (id, value) VALUES (1, 0)`
      );
    });
  }

  async incrementBoth(): Promise<{
    inMemoryCount: number;
    persistentCount: number;
    instanceStartedAt: number;
    instanceAgeSeconds: number;
  }> {
    // 累加内存计数
    this.inMemoryCount++;

    // 累加持久计数
    this.ctx.storage.sql.exec(
      "UPDATE persistent_count SET value = value + 1 WHERE id = 1"
    );
    const persistent = this.ctx.storage.sql
      .exec<{ value: number }>("SELECT value FROM persistent_count WHERE id = 1")
      .one().value;

    return {
      inMemoryCount: this.inMemoryCount,
      persistentCount: persistent,
      instanceStartedAt: this.instanceStartedAt,
      instanceAgeSeconds: Math.floor((Date.now() - this.instanceStartedAt) / 1000),
    };
  }

  // 手动触发实例"重启"：抛一个未捕获异常
  async crash(): Promise<void> {
    throw new Error("Intentional crash to reset instance");
  }
}
```

别忘了在 `wrangler.jsonc` 里注册：

```jsonc
{
  "durable_objects": {
    "bindings": [
      { "name": "COUNTER", "class_name": "Counter" },
      { "name": "LIFECYCLE", "class_name": "LifecycleDemo" }
    ]
  },
  "migrations": [
    {
      "tag": "v1",
      "new_sqlite_classes": ["Counter", "LifecycleDemo"]
    }
  ]
}
```

Worker 入口：

```typescript
if (url.pathname === "/lab7-inc") {
  const stub = env.LIFECYCLE.getByName("lab7");
  return Response.json(await stub.incrementBoth());
}

if (url.pathname === "/lab7-crash") {
  try {
    await env.LIFECYCLE.getByName("lab7").crash();
  } catch (e) {
    // 忽略
  }
  return new Response("Crashed (instance reset)");
}
```

**运行**：

新建 `scripts/lab-07.ts`：

```typescript
// scripts/lab-07.ts
// 运行: npx tsx scripts/lab-07.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 7: 内存状态 vs 持久状态 ===\n");

  // 1. 多次累加
  console.log("步骤 1: 累加 3 次");
  const results1: any[] = [];
  for (let i = 0; i < 3; i++) {
    const res = await fetch(`${BASE_URL}/lab7-inc`);
    const data = await res.json();
    results1.push(data);
    console.log(`  第 ${i + 1} 次:`, data);
  }

  const beforeCrash = results1[2] as any;

  // 2. 主动触发崩溃
  console.log("\n步骤 2: 触发实例崩溃");
  await fetch(`${BASE_URL}/lab7-crash`);
  console.log("  已触发未捕获异常，DO 实例被重置");

  // 稍等一下确保重启完成
  await new Promise(r => setTimeout(r, 500));

  // 3. 重启后再访问
  console.log("\n步骤 3: 崩溃后再次累加");
  const res = await fetch(`${BASE_URL}/lab7-inc`);
  const afterCrash = await res.json() as any;
  console.log("  结果:", afterCrash);

  // 4. 分析
  console.log("\n=== 分析 ===");
  console.log(`崩溃前: inMemoryCount=${beforeCrash.inMemoryCount}, persistentCount=${beforeCrash.persistentCount}`);
  console.log(`崩溃后: inMemoryCount=${afterCrash.inMemoryCount}, persistentCount=${afterCrash.persistentCount}`);

  if (afterCrash.inMemoryCount < beforeCrash.inMemoryCount) {
    console.log(`\n✅ 内存计数被重置为 ${afterCrash.inMemoryCount}（预期现象，this.xxx 属性丢失）`);
  }
  if (afterCrash.persistentCount === beforeCrash.persistentCount + 1) {
    console.log(`✅ 持久计数保持连续（${beforeCrash.persistentCount} → ${afterCrash.persistentCount}），SQLite 数据完好`);
  }

  if (afterCrash.instanceStartedAt > beforeCrash.instanceStartedAt) {
    const ageDiff = afterCrash.instanceStartedAt - beforeCrash.instanceStartedAt;
    console.log(`✅ 实例启动时间变了（新老实例相差 ${ageDiff}ms），证明确实是新实例`);
  }

  console.log("\n=== 结论 ===");
  console.log("this.xxx 属性只能当缓存使用。");
  console.log("业务关键数据必须写入 SQLite，才能在对象重启后保留。");
}

main().catch(console.error);
```

```bash
npx tsx scripts/lab-07.ts
```

**预期输出**：

```
=== 实验 7: 内存状态 vs 持久状态 ===

步骤 1: 累加 3 次
  第 1 次: { inMemoryCount: 1, persistentCount: 1, ... }
  第 2 次: { inMemoryCount: 2, persistentCount: 2, ... }
  第 3 次: { inMemoryCount: 3, persistentCount: 3, ... }

步骤 2: 触发实例崩溃
  已触发未捕获异常，DO 实例被重置

步骤 3: 崩溃后再次累加
  结果: { inMemoryCount: 1, persistentCount: 4, ... }

=== 分析 ===
崩溃前: inMemoryCount=3, persistentCount=3
崩溃后: inMemoryCount=1, persistentCount=4

✅ 内存计数被重置为 1（预期现象，this.xxx 属性丢失）
✅ 持久计数保持连续（3 → 4），SQLite 数据完好
✅ 实例启动时间变了（新老实例相差 532ms），证明确实是新实例
```

**🔍 你看到了什么？**

- `inMemoryCount` 从 3 掉回到 **1** —— 因为实例被重启，`this.inMemoryCount = 0` 重新开始，这次 +1 得到 1
- `persistentCount` 变成 **4** —— SQLite 数据完好，在已有的 3 基础上 +1
- `instanceStartedAt` 变了 —— 新实例的构造时间

**结论**：
- `this.xxx` 类属性在对象休眠或崩溃后会**完全丢失**
- SQLite 存储是真·持久的，即使对象重启也不会丢
- 所以：**业务关键数据必须写 SQLite**，内存属性只能当缓存用

### 5.3 In-Memory State 的正确用法

给你一张对比表：

| 类型 | 速度 | 持久性 | 用途 |
|------|------|--------|------|
| `this.cache = ...`（内存属性） | 纳秒级 | 休眠/崩溃后丢失 | 缓存、活跃连接 |
| `ctx.storage.sql`（SQLite） | 微秒级 | 持久 | 主数据存储 |
| 外部（R2、D1） | 毫秒级 | 持久、跨 DO 共享 | 大文件、全局数据 |

**正确的缓存模式**：总是先写 SQLite，再更新内存缓存。

```typescript
export class ChatRoom extends DurableObject<Env> {
  private messageCache: Message[] | null = null;

  async getRecentMessages(): Promise<Message[]> {
    // 有缓存就用缓存
    if (this.messageCache !== null) return this.messageCache;

    // 没缓存就查 SQLite
    const cursor = this.ctx.storage.sql.exec<Message>(
      "SELECT * FROM messages ORDER BY created_at DESC LIMIT 100"
    );
    this.messageCache = cursor.toArray();
    return this.messageCache;
  }

  async addMessage(userId: string, content: string) {
    // ✅ 先写 SQLite
    this.ctx.storage.sql.exec(
      "INSERT INTO messages (user_id, content, created_at) VALUES (?, ?, ?)",
      userId, content, Date.now()
    );
    // 然后让缓存失效（下次 get 时重建）
    this.messageCache = null;
  }
}
```

### 5.4 Constructor 里的初始化

Constructor 不能是 `async`，但你经常需要做 async 的初始化（创建表、恢复状态）。标准做法是 `ctx.blockConcurrencyWhile()`：

```typescript
export class ChatRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    // blockConcurrencyWhile 让 runtime 等到这个 callback 完成
    // 才开始 deliver 第一个请求
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL,
          content TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )
      `);
    });
  }
}
```

**`blockConcurrencyWhile` 的底层语义**：它强制关闭 input gate，直到 callback 完成。在 constructor 里用它是**规范做法**——确保你的数据库 schema 在第一个请求到来前就绪。

但在请求处理函数里滥用它会成为性能杀手——第 9 节详细讲（配有吞吐量对比实验）。

### 5.5 对象不知道自己叫什么名字

一个容易被忽视的事实：

> **DO 实例不知道自己的 name。**

`idFromName("room-123")` 只是把字符串哈希成一个 256-bit ID。从 ID 无法反推原始字符串。如果你的 DO 需要知道自己的名字（比如用来日志记录、自引用），你必须**显式传进去**：

```typescript
export class ChatRoom extends DurableObject<Env> {
  async init(roomId: string) {
    const existing = await this.ctx.storage.get("roomId");
    if (existing) return; // 幂等

    await this.ctx.storage.put("roomId", roomId);
    await this.ctx.storage.put("createdAt", Date.now());
  }
}

// 调用方
const stub = env.CHAT_ROOM.getByName("room-123");
await stub.init("room-123"); // 显式传入名字
```

---

## 6. 存储：从 KV 到 SQLite-in-DO

DO 的存储在 2024 年 9 月经历了一次重大升级。理解新旧的区别很重要。

### 6.1 两套存储 API 并存

SQLite-backed DO 里你有**两个 storage 接口**：

```typescript
export class MyDO extends DurableObject {
  async example() {
    // 接口 1：KV API（异步 Promise）
    await this.ctx.storage.put("key", { foo: "bar" });
    const value = await this.ctx.storage.get("key");

    // 接口 2：SQL API（同步，仅 SQLite-backed 可用）
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT)
    `);
    this.ctx.storage.sql.exec("INSERT INTO users (name) VALUES (?)", "Alice");
    const cursor = this.ctx.storage.sql.exec("SELECT * FROM users");
    for (const row of cursor) {
      console.log(row.id, row.name);
    }
  }
}
```

**冷知识**：SQLite-backed DO 的 KV API 底下也是 SQLite——键值被存到一张隐藏表 `__cf_kv` 里。所以两套 API 用的是同一份底层存储，可以共存。

### 🧪 实验 8：对比 KV API 和 SQL API 的性能

```typescript
export class StoragePerfDemo extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS perf_items (
          key TEXT PRIMARY KEY,
          value TEXT
        )
      `);
    });
  }

  // 写 100 条：KV API 版本
  async benchKvWrite(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      await this.ctx.storage.put(`kv-item-${i}`, `value-${i}`);
    }
    return { ms: Date.now() - start };
  }

  // 写 100 条：SQL API 版本
  async benchSqlWrite(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO perf_items (key, value) VALUES (?, ?)",
        `sql-item-${i}`, `value-${i}`
      );
    }
    return { ms: Date.now() - start };
  }

  // 读 100 条：KV API
  async benchKvRead(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      await this.ctx.storage.get(`kv-item-${i}`);
    }
    return { ms: Date.now() - start };
  }

  // 读 100 条：SQL API
  async benchSqlRead(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      this.ctx.storage.sql.exec(
        "SELECT value FROM perf_items WHERE key = ?", `sql-item-${i}`
      ).one();
    }
    return { ms: Date.now() - start };
  }
}
```

注册到 `wrangler.jsonc`：

```jsonc
{
  "durable_objects": {
    "bindings": [
      { "name": "COUNTER", "class_name": "Counter" },
      { "name": "LIFECYCLE", "class_name": "LifecycleDemo" },
      { "name": "STORAGE_PERF", "class_name": "StoragePerfDemo" }
    ]
  },
  "migrations": [
    {
      "tag": "v1",
      "new_sqlite_classes": ["Counter", "LifecycleDemo", "StoragePerfDemo"]
    }
  ]
}
```

Worker 入口：

```typescript
if (url.pathname === "/lab8") {
  const stub = env.STORAGE_PERF.getByName("perf");

  const kvWrite = await stub.benchKvWrite();
  const sqlWrite = await stub.benchSqlWrite();
  const kvRead = await stub.benchKvRead();
  const sqlRead = await stub.benchSqlRead();

  return Response.json({
    "KV write 100 items (ms)": kvWrite.ms,
    "SQL write 100 items (ms)": sqlWrite.ms,
    "KV read 100 items (ms)": kvRead.ms,
    "SQL read 100 items (ms)": sqlRead.ms,
  });
}
```

**运行（推荐部署到生产测）**：

新建 `scripts/lab-08.ts`：

```typescript
// scripts/lab-08.ts
// 运行: npx tsx scripts/lab-08.ts
// 或 URL=https://your-worker.workers.dev npx tsx scripts/lab-08.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 8: KV API vs SQL API 性能对比 ===\n");
  console.log("每轮各写/读 100 条数据\n");

  // 跑 3 轮取平均
  const rounds = 3;
  const results: Record<string, number[]> = {
    "KV write": [],
    "SQL write": [],
    "KV read": [],
    "SQL read": [],
  };

  for (let r = 0; r < rounds; r++) {
    console.log(`Round ${r + 1}/${rounds}...`);
    const res = await fetch(`${BASE_URL}/lab8`);
    const data = await res.json() as any;
    results["KV write"].push(data["KV write 100 items (ms)"]);
    results["SQL write"].push(data["SQL write 100 items (ms)"]);
    results["KV read"].push(data["KV read 100 items (ms)"]);
    results["SQL read"].push(data["SQL read 100 items (ms)"]);
  }

  const avg = (arr: number[]) => Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);

  console.log("\n=== 结果 (平均耗时) ===");
  console.log(`KV 写 100 条:  ${avg(results["KV write"])}ms`);
  console.log(`SQL 写 100 条: ${avg(results["SQL write"])}ms  ← 快 ${(avg(results["KV write"]) / avg(results["SQL write"])).toFixed(1)} 倍`);
  console.log(`KV 读 100 条:  ${avg(results["KV read"])}ms`);
  console.log(`SQL 读 100 条: ${avg(results["SQL read"])}ms  ← 快 ${(avg(results["KV read"]) / avg(results["SQL read"])).toFixed(1)} 倍`);

  console.log("\n=== 为什么 SQL 快这么多？===");
  console.log("1. SQL 是同步的，没有 Promise 开销");
  console.log("2. 连续的 SQL 写被 write coalescing 打包成一次 flush，只付一次 follower 复制延迟");
  console.log("3. KV 的每个 await put 都是独立的 output gate 等待");
}

main().catch(console.error);
```

```bash
npx tsx scripts/lab-08.ts
```

**预期输出**：

```
=== 实验 8: KV API vs SQL API 性能对比 ===

每轮各写/读 100 条数据

Round 1/3...
Round 2/3...
Round 3/3...

=== 结果 (平均耗时) ===
KV 写 100 条:  118ms
SQL 写 100 条: 14ms  ← 快 8.4 倍
KV 读 100 条:  82ms
SQL 读 100 条: 9ms  ← 快 9.1 倍
```

**🔍 你看到了什么？**

- **SQL 写入比 KV 写入快约 8 倍** —— 因为 SQL 同步、所有 100 次 INSERT 被 write coalescing 打包成一次 flush，只付一次 follower 复制延迟；KV 每次 `await put` 都是独立 Promise，每次都要触发一次 gate/output 处理
- **SQL 读取比 KV 读取快约 10 倍** —— 同步 API 没有 Promise 开销

**结论**：能用 SQL API 就用 SQL API。即便只是简单键值对，用一张两列表 + SQL 反而更快。

### 6.2 为什么 SQLite 在 DO 里这么快？

关键是**嵌入式**。

```
D1（或传统云数据库）：
  Worker → 网络 → 数据库进程 → 磁盘
  查询延迟：5~50ms

SQLite-in-DO：
  DO 代码 → SQLite 库（同一线程）→ 本地 SSD
  查询延迟：几十微秒
```

因为没有网络，也没有进程间通信，甚至不需要线程切换。这就是为什么 SQLite 的 API 可以设计成同步的。

### 6.3 零延迟带来的架构简化：N+1 不再是问题

在传统架构下，下面这段代码是反模式：

```typescript
// 👎 传统环境下这是灾难：101 次网络往返 = 500ms+
const docs = await db.query("SELECT * FROM documents ORDER BY modified DESC LIMIT 100");
for (const doc of docs) {
  const author = await db.query("SELECT name FROM users WHERE id = ?", doc.authorId);
  doc.authorName = author.name;
}
```

传统解决方案：用 JOIN 合并成一次查询。但 JOIN 有 7 种写法，很多开发者搞不清。

在 SQLite-in-DO 里：

```typescript
// ✅ 完全可以这么写，性能和 JOIN 几乎一样
const docs = this.ctx.storage.sql.exec(
  "SELECT * FROM documents ORDER BY modified DESC LIMIT 100"
).toArray();

for (const doc of docs) {
  doc.authorName = this.ctx.storage.sql.exec(
    "SELECT name FROM users WHERE id = ?", doc.authorId
  ).one().name;
}
```

101 次查询总共 2~3ms，和一次 JOIN 查询差不多。**用代码逻辑代替复杂 SQL**，可读性更好。

### 6.4 Schema 迁移：生产环境必备

`CREATE TABLE IF NOT EXISTS` 能应付简单场景，但真实应用需要系统化的 schema 版本管理。DO 不支持 `PRAGMA user_version`，你需要自己追踪版本：

```typescript
export class ChatRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      await this.migrate();
    });
  }

  private async migrate() {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS _schema_migrations (
        id INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    const version = this.ctx.storage.sql
      .exec<{ version: number }>(
        "SELECT COALESCE(MAX(id), 0) as version FROM _schema_migrations"
      )
      .one().version;

    if (version < 1) {
      this.ctx.storage.sql.exec(`
        CREATE TABLE messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL,
          content TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX idx_messages_created_at ON messages(created_at);
        INSERT INTO _schema_migrations (id) VALUES (1);
      `);
    }

    if (version < 2) {
      this.ctx.storage.sql.exec(`
        ALTER TABLE messages ADD COLUMN edited_at INTEGER;
        INSERT INTO _schema_migrations (id) VALUES (2);
      `);
    }
  }
}
```

生产项目推荐使用现成的库：`durable-utils` 或 `@cloudflare/actors`，它们自动处理版本追踪。

### 6.5 Point-in-Time Recovery（时间点回滚）

这是 SQLite-backed DO 的一个赠品特性：

> **任何 DO 都可以被回滚到过去 30 天内的任何时刻。**

```typescript
const bookmark = await this.ctx.storage.getBookmarkForTime(
  Date.now() - 3600 * 1000 // 1 小时前
);
await this.ctx.storage.onNextSessionRestoreBookmark(bookmark);
// 下次 DO 实例启动时会从这个时点恢复
```

这个能力怎么来的？第 8 节讲 SRS 的时候会解释——简单说，因为 SRS 本来就把所有变更记成日志存到 R2，保留 30 天就顺便支持了回滚。

### 6.6 存储限制

- 单个 DO 的 SQLite 存储：**10 GB**
- 单个 KV 值：**128 KB**
- 如果你的对象数据量接近上限，考虑**拆分成多个 DO**（分片）

---

## 7. 实战项目：实时协作聊天室

现在把前面学到的组合起来——一个真实可用的多房间聊天室。功能清单：

- 多个房间，每个房间一个 DO 实例
- WebSocket 实时推送消息（使用 Hibernation API 省钱）
- 最近 100 条历史消息持久化
- 每个连接的用户身份通过 `serializeAttachment` 持久化（休眠不丢）

### 7.1 配置文件

`wrangler.jsonc` 加入 `ChatRoom`：

```jsonc
{
  "durable_objects": {
    "bindings": [
      { "name": "ROOMS", "class_name": "ChatRoom" }
    ]
  },
  "migrations": [
    { "tag": "v1", "new_sqlite_classes": ["ChatRoom"] }
  ]
}
```

### 7.2 ChatRoom DO 实现

```typescript
import { DurableObject } from "cloudflare:workers";

type ConnectionState = {
  userId: string;
  username: string;
  joinedAt: number;
};

type Message = {
  id: number;
  username: string;
  content: string;
  created_at: number;
};

export class ChatRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL,
          content TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(
        `CREATE INDEX IF NOT EXISTS idx_msg_time ON messages(created_at DESC)`
      );
    });
  }

  // HTTP 入口，处理 WebSocket 升级
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const url = new URL(request.url);
    const userId = url.searchParams.get("userId") ?? crypto.randomUUID();
    const username = url.searchParams.get("user") ?? "anonymous";

    const { 0: client, 1: server } = new WebSocketPair();

    // 关键：acceptWebSocket 启用 Hibernation
    this.ctx.acceptWebSocket(server);

    // serializeAttachment 存连接级状态，休眠不丢
    const state: ConnectionState = { userId, username, joinedAt: Date.now() };
    server.serializeAttachment(state);

    // 发送历史消息
    const history = this.getRecentMessages(50);
    server.send(JSON.stringify({ type: "history", messages: history }));

    // 广播加入消息
    this.broadcast({ type: "system", content: `${username} joined` });

    return new Response(null, { status: 101, webSocket: client });
  }

  // WebSocket 消息处理（Hibernation API 自动调用）
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return;

    let payload: { text: string };
    try {
      payload = JSON.parse(message);
    } catch {
      return;
    }

    if (!payload.text || typeof payload.text !== "string") return;
    if (payload.text.length > 1000) return;

    // 从 WebSocket 恢复连接状态
    const state = ws.deserializeAttachment() as ConnectionState;

    // 以下两个同步写被 coalesce 成一次 flush（崩溃时要么全成要么全败）
    this.ctx.storage.sql.exec(
      "INSERT INTO messages (username, content, created_at) VALUES (?, ?, ?)",
      state.username, payload.text, Date.now()
    );
    this.ctx.storage.sql.exec(`
      DELETE FROM messages WHERE id NOT IN (
        SELECT id FROM messages ORDER BY id DESC LIMIT 100
      )
    `);

    this.broadcast({
      type: "message",
      username: state.username,
      content: payload.text,
      timestamp: Date.now(),
    });
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    // 必须调用 ws.close() 完成关闭握手
    ws.close(code, reason);

    try {
      const state = ws.deserializeAttachment() as ConnectionState;
      this.broadcast({ type: "system", content: `${state.username} left` });
    } catch { /* 可能没有 attachment */ }
  }

  async webSocketError(ws: WebSocket, error: unknown) {
    console.error("WebSocket error:", error);
  }

  private broadcast(payload: unknown) {
    const message = JSON.stringify(payload);
    // getWebSockets() 返回所有活跃连接（包括休眠中的）
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch {
        // 发送失败的连接会被 webSocketClose 清理
      }
    }
  }

  private getRecentMessages(limit: number): Message[] {
    const cursor = this.ctx.storage.sql.exec<Message>(
      "SELECT * FROM messages ORDER BY id DESC LIMIT ?",
      limit
    );
    return cursor.toArray().reverse();
  }
}

// Worker 入口
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/room\/([^/]+)$/);
    if (!match) return new Response("Not found", { status: 404 });

    const roomId = match[1];
    const stub = env.ROOMS.getByName(roomId);
    return stub.fetch(request);
  },
} satisfies ExportedHandler<Env>;

interface Env {
  ROOMS: DurableObjectNamespace<ChatRoom>;
}
```

### 7.3 前端测试页面

`public/index.html`：

```html
<!DOCTYPE html>
<html>
<body>
<input id="username" placeholder="你的名字" value="guest">
<input id="room" placeholder="房间" value="lobby">
<button onclick="connect()">连接</button>
<div id="log" style="border:1px solid #ccc; height:300px; overflow:auto; padding:10px;"></div>
<input id="msg" placeholder="输入消息">
<button onclick="send()">发送</button>

<script>
let ws;
function connect() {
  const u = document.getElementById('username').value;
  const r = document.getElementById('room').value;
  ws = new WebSocket(`wss://${location.host}/room/${r}?user=${u}`);
  ws.onmessage = e => {
    const data = JSON.parse(e.data);
    const log = document.getElementById('log');
    if (data.type === 'history') {
      data.messages.forEach(m =>
        log.innerHTML += `<div>[历史] ${m.username}: ${m.content}</div>`);
    } else if (data.type === 'message') {
      log.innerHTML += `<div>${data.username}: ${data.content}</div>`;
    } else if (data.type === 'system') {
      log.innerHTML += `<div style="color:gray">${data.content}</div>`;
    }
    log.scrollTop = log.scrollHeight;
  };
}
function send() {
  const msg = document.getElementById('msg');
  ws.send(JSON.stringify({ text: msg.value }));
  msg.value = '';
}
</script>
</body>
</html>
```

**测试**：打开两个浏览器窗口，都连接到 `lobby` 房间，互相发消息应该实时出现在对方窗口。

### 7.4 Hibernation：省钱的关键

上面用的是 `ctx.acceptWebSocket()` 而不是 `server.accept()`。这两个有天壤之别：

| 方式 | 行为 | 计费 |
|-----|------|------|
| `server.accept()` | DO 必须一直在内存中，长连接期间持续计费 | 24 小时在线 = 86400 秒 duration |
| `ctx.acceptWebSocket()` | 空闲时 DO 可以休眠，内存释放 | 只计算实际处理消息的时间 |

在 hibernation 模式下：

1. 客户端连上来、初始逻辑跑完、对象空闲一段时间后，runtime 把它踢出内存（类实例销毁、`this.xxx` 全部丢失），但边缘节点保留着 WebSocket 连接；
2. 有消息到达时，runtime **重新 `new` 一个实例**——**constructor 会再跑一遍**——然后调用 `webSocketMessage()`；
3. 处理完继续休眠。

> 官方文档 [WebSockets → How hibernation works](https://developers.cloudflare.com/durable-objects/best-practices/websockets/#how-hibernation-works) 原文：*"When an event arrives, the Durable Object is re-initialized and its `constructor` runs."* 并特别提醒 *"Minimize work in the constructor when using hibernation."*——因为每次被唤醒都要付这笔开销。

> 同样地，要保留跨休眠的连接状态，用 `ws.serializeAttachment()` / `ws.deserializeAttachment()`，别依赖 `this.xxx`。

**实测：一个 10000 人在线、平均每分钟 1 条消息的聊天室，hibernation 能让成本降低 95%+。**

### 7.5 Hibernation 的关键约束

理解这几点能避免一堆奇怪的 bug：

1. **不要把 WebSocket 或相关状态存在 `this.xxx` 属性里**
    - 对象休眠时这些会丢
    - 连接状态 → 用 `serializeAttachment()`
    - 连接列表 → 用 `ctx.getWebSockets()`

2. **`serializeAttachment` 的数据必须可序列化**
    - 普通对象、数组、基本类型可以
    - 函数、Map/Set、循环引用不行

3. **`webSocketClose` 里必须调 `ws.close()`**
    - 不调会导致 `1006` 异常关闭错误
    - 因为 DO 需要主动回应关闭握手

---

## 8. 底层揭秘：Storage Relay Service

如果 SQLite 只存在一台机器的本地磁盘，那机器坏了数据不就丢了？这个问题 Cloudflare 用一个叫 **Storage Relay Service (SRS)** 的系统解决。

理解 SRS 能解释很多"为什么"——为什么写操作的延迟是 50ms 而不是 5ms（实验 6 就是这么来的），为什么 write coalescing 重要，为什么 Point-in-Time Recovery 是免费的。

### 8.1 核心矛盾

- **本地 SSD**：快（微秒级），但一台机器挂了就完蛋；
- **对象存储（R2）**：便宜且持久（11 个 9），但上传一次要几十毫秒，而且需要整个 blob 一起传。

要兼得"快"和"可靠"，SRS 用了两个核心技巧。

### 8.2 技巧一：上传变更日志（WAL），而不是整个数据库

SQLite 本来就有一个叫 **WAL（Write-Ahead Log）** 的机制：修改数据时先写一个日志文件，再慢慢合并到主文件。

SRS 把 SQLite 配置成 WAL 模式，然后监控 WAL 文件。每 10 秒（或每 16 MB），把累积的变更打包上传到 R2。

```
t=0:  INSERT 语句1  → WAL 追加
t=1:  UPDATE 语句2  → WAL 追加
t=3:  DELETE 语句3  → WAL 追加
... 累积到 10 秒 ...
t=10: 把 t=0 到 t=10 的变更打包成一个 R2 对象上传
```

恢复数据时，从 R2 下载所有变更日志，按顺序重放，就得到最新状态。

但如果数据库活了很多年，变更日志会无限增长。所以 SRS 还会**定期上传完整快照**——每当日志总量超过当前数据库大小，触发一次快照上传，之后老日志可以删。这个启发式规则保证了恢复时最多下载 2x 数据库大小的数据。

### 8.3 技巧二：Follower 机制解决 10 秒窗口

问题来了：R2 上传是每 10 秒一次。如果第 9 秒时机器挂了，这 9 秒的写入不就丢了吗？但是 DO 已经告诉客户端"写成功"了啊！

这就是 **Output Gate 的后盾**：**DO 不会告诉客户端"成功"，直到数据安全落地。**

怎么做？**每次 commit 时，变更会被同步复制到一组 follower 节点**（分布在不同物理数据中心）。SRS 会等到**足够数量的 follower 确认收到**（即 quorum 达成），才认为这次写"已持久化"，Output Gate 才放行响应。

```
主 DO 所在节点   →  commit 变更
     ├──→ Follower A (不同数据中心)  ✓
     ├──→ Follower B (不同数据中心)  ✓
     └──→ Follower C ...  ← quorum 达成才放行

     ↓
等到下一次 R2 批次上传成功，通知 followers 可以丢弃自己的副本
```

如果主节点挂了，任何 follower 会在超时后自己把数据上传到 R2，保证不丢。

> **注**：官方文档/blog 没有公开具体的 follower 个数和 quorum 阈值（过去不同写作里引用过不同数字），这里刻意不写死。要同时丢数据，需要 quorum 所覆盖的多个不同数据中心的机器**同时**挂掉——这个概率极低。

### 8.4 为什么 Point-in-Time Recovery 是"免费"的

因为 SRS 本来就在 R2 里存了完整的变更历史（日志 + 快照）。正常情况下，新快照上传后老日志就可以删了，但 SRS 选择再保留 30 天。

于是你就可以说"把这个 DO 回滚到 3 天前"，SRS 从 3 天前的快照开始重放到目标时刻即可。

### 8.5 对开发的启示

现在你回看实验 6 的输出（write ~60ms, read ~10ms），就能理解那 50ms 差值是什么——**等 quorum 个 follower 复制确认**。

这带来几条开发原则：

1. **写入的"真正成本"**：不是"写到本地 SSD 就完事"，而是要等多个远程 follower 确认 quorum。所以 write coalescing 非常重要——一个同步代码段里写 10 次，只付一次 follower 复制的延迟；
2. **读取通常是本地**：主节点的本地 SSD 就是权威数据，不需要去 R2 或 follower 查；
3. **对象迁移时的冷启动**：DO 迁移到新机器时，需要从 R2 下载快照+日志重建 SQLite。数据越大越慢，所以**控制单个 DO 的大小**很重要。

---

## 9. 常见陷阱与最佳实践

这一节是真正把你从"能跑"带到"不翻车"的关键。每个陷阱都配有**原理级解释 + 可运行的实验**——知其所以然才能避免踩坑。

### 9.1 陷阱 1：跨 `await fetch` 的状态检查不是原子的

这是生产事故的高发地。前面实验 3 已经演示过问题，这里我们做一个**完整的对照实验**——用订单处理来模拟真实场景。

**场景**：用户点击"支付"按钮，网络卡顿又点了一次。我们想保证只扣一次款。

#### 🧪 实验 9a：错误的订单处理（会扣两次钱）

```typescript
export class OrderProcessor extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS orders (
          id TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          charge_count INTEGER DEFAULT 0
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS payment_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id TEXT,
          timestamp INTEGER
        )
      `);
    });
  }

  async createOrder(orderId: string): Promise<void> {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO orders (id, status, charge_count) VALUES (?, 'pending', 0)",
      orderId
    );
  }

  // 🔴 错误版本：跨 fetch 检查 status
  async processOrderBuggy(orderId: string): Promise<string> {
    const order = this.ctx.storage.sql
      .exec<{ status: string }>("SELECT status FROM orders WHERE id = ?", orderId)
      .one();

    if (order.status !== "pending") return "already processed";

    // ⚠️ 这里 Input Gate 打开！模拟慢支付接口
    await fetch("https://httpbin.org/delay/1");

    // 扣款！但可能已经有另一个请求执行到这里了
    this.ctx.storage.sql.exec(
      "UPDATE orders SET status = 'paid', charge_count = charge_count + 1 WHERE id = ?",
      orderId
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
      orderId, Date.now()
    );
    return "paid";
  }

  async getOrderStatus(orderId: string) {
    const order = this.ctx.storage.sql
      .exec<{ status: string; charge_count: number }>(
        "SELECT status, charge_count FROM orders WHERE id = ?", orderId
      ).one();
    const logs = this.ctx.storage.sql
      .exec("SELECT * FROM payment_log WHERE order_id = ?", orderId)
      .toArray();
    return { ...order, charge_times: logs.length };
  }
}
```

在 `wrangler.jsonc` 注册这个类，Worker 入口：

```typescript
if (url.pathname === "/lab9-buggy") {
  const stub = env.ORDER.getByName("lab9-buggy");
  await stub.createOrder("order-1");

  // 并发 3 个请求模拟用户重复点击
  const results = await Promise.all([
    stub.processOrderBuggy("order-1"),
    stub.processOrderBuggy("order-1"),
    stub.processOrderBuggy("order-1"),
  ]);

  const status = await stub.getOrderStatus("order-1");
  return Response.json({ results, status });
}
```

**运行**：

新建 `scripts/lab-09a.ts`：

```typescript
// scripts/lab-09a.ts
// 运行: npx tsx scripts/lab-09a.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 9a: 错误的订单处理 ===\n");
  console.log("场景：用户重复点击支付按钮（模拟 3 个并发的 processOrder 请求）\n");

  const res = await fetch(`${BASE_URL}/lab9-buggy`);
  const data = await res.json() as any;

  console.log("3 个并发请求的返回:", data.results);
  console.log("订单状态:", data.status);

  console.log("\n=== 分析 ===");
  if (data.status.charge_count > 1) {
    console.log(`❌ 灾难：同一个订单被扣了 ${data.status.charge_count} 次款！`);
    console.log("\n原因：");
    console.log("1. 3 个请求几乎同时到达");
    console.log("2. 第 1 个读到 status='pending'，开始 await fetch");
    console.log("3. Input Gate 打开，第 2/3 个请求也读到 'pending'（第 1 个还没 UPDATE）");
    console.log("4. 3 个都去调用支付接口，各自扣一次款");
  } else {
    console.log("(这次没复现？可能是本地 dev server 太快，请改用生产环境)");
  }
}

main().catch(console.error);
```

```bash
npx tsx scripts/lab-09a.ts
```

**预期输出**：

```json
{
  "results": ["paid", "paid", "paid"],
  "status": {
    "status": "paid",
    "charge_count": 3,
    "charge_times": 3
  }
}
```

**🔍 灾难现场**：同一个订单被扣了 3 次款！三个请求都看到 `status='pending'`，都去 fetch 外部支付接口，都成功地 UPDATE 了。

#### 🧪 实验 9b：正确的订单处理

在发起 fetch **之前**先同步地把状态改成 `processing`：

```typescript
async processOrderCorrect(orderId: string): Promise<string> {
  // —— 同步代码段开始，Input Gate 关着 ——
  const order = this.ctx.storage.sql
    .exec<{ status: string }>("SELECT status FROM orders WHERE id = ?", orderId)
    .one();

  if (order.status !== "pending") return "already processed";

  // 原子地标记为"处理中"。从 SELECT 到这里没有任何 await，
  // 所以不会有另一个请求交错进来
  this.ctx.storage.sql.exec(
    "UPDATE orders SET status = 'processing' WHERE id = ?", orderId
  );
  // —— 同步代码段结束 ——

  // 现在 await fetch，Input Gate 打开。
  // 但即使有并发请求进来，它会看到 status='processing' 并直接 return
  try {
    await fetch("https://httpbin.org/delay/1");

    this.ctx.storage.sql.exec(
      "UPDATE orders SET status = 'paid', charge_count = charge_count + 1 WHERE id = ?",
      orderId
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
      orderId, Date.now()
    );
    return "paid";
  } catch (err) {
    // 失败时恢复状态，让后续请求能重试
    this.ctx.storage.sql.exec(
      "UPDATE orders SET status = 'pending' WHERE id = ?", orderId
    );
    throw err;
  }
}
```

Worker 入口：

```typescript
if (url.pathname === "/lab9-correct") {
  const stub = env.ORDER.getByName("lab9-correct");
  await stub.createOrder("order-2");

  const results = await Promise.all([
    stub.processOrderCorrect("order-2"),
    stub.processOrderCorrect("order-2"),
    stub.processOrderCorrect("order-2"),
  ]);

  const status = await stub.getOrderStatus("order-2");
  return Response.json({ results, status });
}
```

**运行**：

新建 `scripts/lab-09b.ts`：

```typescript
// scripts/lab-09b.ts
// 运行: npx tsx scripts/lab-09b.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 9b: 正确的订单处理 ===\n");
  console.log("场景：同样的 3 个并发请求，但使用了同步代码段提前标记 processing\n");

  const res = await fetch(`${BASE_URL}/lab9-correct`);
  const data = await res.json() as any;

  console.log("3 个并发请求的返回:", data.results);
  console.log("订单状态:", data.status);

  console.log("\n=== 分析 ===");
  const paidCount = data.results.filter((r: string) => r === "paid").length;
  const skippedCount = data.results.filter((r: string) => r === "already processed").length;

  console.log(`${paidCount} 个请求执行支付, ${skippedCount} 个请求被跳过`);

  if (data.status.charge_count === 1 && paidCount === 1 && skippedCount === 2) {
    console.log("\n✅ 完美：只扣了 1 次款，其他 2 个请求识别出订单已在处理中");
    console.log("\n原因：");
    console.log("1. 第 1 个请求进入后，SELECT 到 UPDATE 之间没有 await，是原子的");
    console.log("2. UPDATE 完成后，status='processing' 已经写入 SQLite");
    console.log("3. await fetch 让 Input Gate 打开");
    console.log("4. 第 2/3 个请求进来，SELECT 读到 'processing'，直接 return");
  } else {
    console.log(`❌ 意外：扣款 ${data.status.charge_count} 次`);
  }

  console.log("\n=== 核心原理 ===");
  console.log("不需要 CAS 的 AND 子句，不需要回读确认。");
  console.log("DO 单线程 + 同步 SQL 已经保证了：");
  console.log("  'SELECT → IF pending → UPDATE processing' 是不可打断的原子操作。");
}

main().catch(console.error);
```

```bash
npx tsx scripts/lab-09b.ts
```

**预期输出**：

```json
{
  "results": ["paid", "already processed", "already processed"],
  "status": {
    "status": "paid",
    "charge_count": 1,
    "charge_times": 1
  }
}
```

**🔍 你看到了什么？**

- 第一个请求成功处理，扣款一次
- 第二、三个请求进来时，Input Gate 虽然打开了（因为第一个请求在 await fetch），但它们读到的 `status` 已经是 `processing`，直接返回 `"already processed"`
- **订单只被扣了 1 次款**

**核心原理总结**：
1. SELECT 到 UPDATE 之间**没有 await**，是一个不可打断的同步代码段
2. 这个段内 Input Gate 一直关着（同步代码本来就不会被打断）
3. 一旦写入 `processing`，后续请求看到新状态自然就放弃

不需要 `AND status='pending'` 这种 CAS 子句（那是传统多实例数据库的产物），也不需要回读确认——DO 的单线程性质已经保证了原子性。

### 9.2 陷阱 2：`blockConcurrencyWhile` 的滥用

看到上面的陷阱后，新手的下一个反应往往是"那我全用 `blockConcurrencyWhile` 包起来就万无一失了？"

**别这么干。** `blockConcurrencyWhile` 会**无条件阻塞所有并发**——包括处理其他完全无关的请求。

#### 🧪 实验 10：`blockConcurrencyWhile` 的吞吐量代价

对比正常同步代码 vs 用 `blockConcurrencyWhile` 包起来：

```typescript
async normalWrite(): Promise<string> {
  this.ctx.storage.sql.exec(
    "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
    "bench", Date.now()
  );
  return "ok";
}

async blockedWrite(): Promise<string> {
  await this.ctx.blockConcurrencyWhile(async () => {
    this.ctx.storage.sql.exec(
      "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
      "bench", Date.now()
    );
    // 模拟一点点工作
    await new Promise(r => setTimeout(r, 5));
  });
  return "ok";
}
```

Worker 入口：

```typescript
if (url.pathname === "/lab10-normal") {
  const stub = env.ORDER.getByName("lab10");
  const start = Date.now();

  // 并发 100 个
  await Promise.all(
    Array.from({ length: 100 }, () => stub.normalWrite())
  );

  return new Response(`100 normal writes: ${Date.now() - start}ms`);
}

if (url.pathname === "/lab10-blocked") {
  const stub = env.ORDER.getByName("lab10");
  const start = Date.now();

  await Promise.all(
    Array.from({ length: 100 }, () => stub.blockedWrite())
  );

  return new Response(`100 blocked writes: ${Date.now() - start}ms`);
}
```

**运行**：

新建 `scripts/lab-10.ts`：

```typescript
// scripts/lab-10.ts
// 运行: npx tsx scripts/lab-10.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 10: blockConcurrencyWhile 的吞吐量代价 ===\n");

  // 先跑一遍预热
  await fetch(`${BASE_URL}/lab10-normal`);

  console.log("Running 100 normal writes (coalesced, let gates do their job)...");
  const res1 = await fetch(`${BASE_URL}/lab10-normal`);
  const text1 = await res1.text();
  console.log("  " + text1);

  console.log("\nRunning 100 blocked writes (wrapped in blockConcurrencyWhile)...");
  const res2 = await fetch(`${BASE_URL}/lab10-blocked`);
  const text2 = await res2.text();
  console.log("  " + text2);

  // 解析出毫秒数
  const ms1 = parseInt(text1.match(/(\d+)ms/)?.[1] ?? "0");
  const ms2 = parseInt(text2.match(/(\d+)ms/)?.[1] ?? "0");

  console.log("\n=== 对比 ===");
  console.log(`正常 API:                ${ms1}ms  (${Math.round(100 * 1000 / ms1)} req/s)`);
  console.log(`blockConcurrencyWhile:   ${ms2}ms  (${Math.round(100 * 1000 / ms2)} req/s)`);
  console.log(`慢了 ${(ms2 / ms1).toFixed(1)}x`);

  console.log("\n=== 为什么？===");
  console.log("blockConcurrencyWhile 强制串行化所有请求（包括不相关的）。");
  console.log("当 callback 里有一点点工作（比如 5ms setTimeout），");
  console.log("吞吐量就被卡在 ~200 req/s。");
  console.log("\n正确姿势：只在 constructor 初始化时用 blockConcurrencyWhile，");
  console.log("请求处理走 Input Gate + SQL 同步 API 的天然保护。");
}

main().catch(console.error);
```

```bash
npx tsx scripts/lab-10.ts
```

**预期输出**：

```
100 normal writes: 120ms
100 blocked writes: 540ms
```

**🔍 你看到了什么？**

- **正常版本**：~120ms，因为同步写可以 coalesce，只付一次 output gate 延迟
- **blockedWrite 版本**：~540ms（5ms × 100 + 开销），因为每个请求都串行执行，`blockConcurrencyWhile` 在每次调用时都独占 DO

`blockConcurrencyWhile` 里 callback 执行的 5ms 期间，DO 不处理任何其他请求。如果你的 DO QPS 较高，这直接把吞吐量砍到 **~200 req/s**。

**更糟糕的是跨 `fetch()` 使用 `blockConcurrencyWhile`**：

```typescript
// 🔴 严重反模式
async callApiWithBlock(payload: any) {
  await this.ctx.blockConcurrencyWhile(async () => {
    const response = await fetch("https://slow-api.example.com", { ... });
    return response.json();
  });
}
```

这相当于在其他语言里"跨 I/O 持有锁"——如果 fetch 要 3 秒，DO 整整 3 秒不能处理任何请求。

而且 Cloudflare runtime 有保护机制：**如果 `blockConcurrencyWhile` 的 callback 执行过久，runtime 会认为 DO 卡死，直接 reset 整个实例！**（不少用户遇到过 `blockConcurrencyWhile waited for too long` 错误。）

**正确使用 `blockConcurrencyWhile` 的场景**：

1. **Constructor 里的初始化**（schema 创建、状态恢复）
2. **确信 callback 很快（< 几毫秒）且不能容忍并发的关键操作**

**对于"异常发生时回滚"的需求，用 `ctx.storage.transactionSync()`**：

```typescript
// SQLite-backed DO 专用的显式事务 API。
// 官方文档："If callback() throws an exception, the transaction will be rolled back."
this.ctx.storage.transactionSync(() => {
  this.ctx.storage.sql.exec("UPDATE accounts SET balance = balance - 100 WHERE id = 'alice'");
  this.ctx.storage.sql.exec("UPDATE accounts SET balance = balance + 100 WHERE id = 'bob'");
  // 任意一行抛错，整个事务 ROLLBACK
});
```

约束：callback 必须是**同步的**，不能 `async`、不能 `await`。只能包含同步 storage 操作（`sql.exec` 这种）。

> 另有一个异步版 `ctx.storage.transaction(async txn => ...)`，但官方文档已经注明 *"Explicit transactions are no longer necessary. Any series of write operations with no intervening await will automatically be submitted atomically"*——那是 KV-backed 时代的遗留 API，SQLite-backed DO 要显式事务请用 `transactionSync`。

### 9.3 陷阱 3：单个 DO 的吞吐量硬上限

❌ **错误心智模型**：

> "我有一个超级热的 DO，QPS 100k，给它配个更大的机器？"

DO **单实例吞吐量有硬上限**。官方给出的经验数据：

| 操作类型 | 大约吞吐 |
|---------|---------|
| 简单透传（极少解析） | ~1000 req/s |
| 中等处理（JSON 解析、验证） | ~500-750 req/s |
| 复杂操作（多次存储写入） | ~200-500 req/s |

#### 🧪 实验 11：单 DO vs 分片 DO 的吞吐量

首先在 `OrderProcessor` 类中加一个"稍微有点工作"的方法：

```typescript
// 加到 OrderProcessor 类里
async heavyWork(tag: string): Promise<number> {
  // 几次 DB 操作
  this.ctx.storage.sql.exec(
    "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
    tag, Date.now()
  );
  const count = this.ctx.storage.sql
    .exec<{ c: number }>("SELECT COUNT(*) as c FROM payment_log")
    .one().c;
  return count;
}
```

然后在 Worker 入口加两个路由——一个把所有请求打到同一个 DO，一个随机分发到 50 个分片：

```typescript
if (url.pathname === "/lab11-single") {
  // 所有请求都打到同一个 DO
  const stub = env.ORDER.getByName("lab11");
  const count = await stub.heavyWork("x");
  return new Response(String(count));
}

if (url.pathname === "/lab11-sharded") {
  // 随机分发到 50 个分片
  const shard = Math.floor(Math.random() * 50);
  const stub = env.ORDER.getByName(`lab11-shard-${shard}`);
  const count = await stub.heavyWork("x");
  return new Response(String(count));
}
```

用 TypeScript 写一个简单的压测工具 `scripts/lab-11.ts`：

```typescript
// scripts/lab-11.ts
// 运行: npx tsx scripts/lab-11.ts
// 或 URL=https://your-worker.workers.dev npx tsx scripts/lab-11.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";
const TOTAL_REQUESTS = 2000;
const CONCURRENCY = 200;

async function pool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  const executing: Promise<void>[] = [];
  for (let i = 0; i < items.length; i++) {
    const p = fn(items[i]).then(r => { results[i] = r; });
    const wrapped = p.then(() => {
      executing.splice(executing.indexOf(wrapped), 1);
    });
    executing.push(wrapped);
    if (executing.length >= limit) await Promise.race(executing);
  }
  await Promise.all(executing);
  return results;
}

async function bench(endpoint: string, label: string) {
  // 预热
  await fetch(`${BASE_URL}${endpoint}`);

  const start = Date.now();
  const latencies: number[] = [];

  await pool(Array.from({ length: TOTAL_REQUESTS }, (_, i) => i), CONCURRENCY, async () => {
    const t = Date.now();
    try {
      await fetch(`${BASE_URL}${endpoint}`);
    } catch { /* ignore */ }
    latencies.push(Date.now() - t);
  });

  const elapsed = Date.now() - start;
  const sorted = latencies.sort((a, b) => a - b);
  const p = (pct: number) => sorted[Math.floor(sorted.length * pct / 100)];

  console.log(`\n${label}:`);
  console.log(`  总耗时: ${elapsed}ms`);
  console.log(`  吞吐量: ${Math.round(TOTAL_REQUESTS * 1000 / elapsed)} req/s`);
  console.log(`  延迟 p50=${p(50)}ms  p95=${p(95)}ms  p99=${p(99)}ms`);

  return Math.round(TOTAL_REQUESTS * 1000 / elapsed);
}

async function main() {
  console.log("=== 实验 11: 单 DO vs 分片 DO 的吞吐量对比 ===");
  console.log(`配置: 总请求 ${TOTAL_REQUESTS}, 并发度 ${CONCURRENCY}`);

  const singleQps = await bench("/lab11-single", "单个 DO（所有请求打到 'lab11'）");
  const shardedQps = await bench("/lab11-sharded", "50 个分片 DO（随机路由）");

  console.log(`\n=== 对比 ===`);
  console.log(`分片方案吞吐量是单 DO 的 ${(shardedQps / singleQps).toFixed(1)} 倍`);

  if (BASE_URL.includes("localhost")) {
    console.log("\n⚠️ 本地 dev 没有真实的网络/负载特性，差异可能不明显。");
    console.log("   部署到生产后再跑会看到数量级差异:");
    console.log("   URL=https://your-worker.workers.dev npx tsx scripts/lab-11.ts");
  }

  console.log("\n=== 核心原则 ===");
  console.log("DO 是 scale OUT（横向），不是 scale UP（纵向）。");
  console.log("单个 DO 的吞吐上限约 500-1000 req/s，想更高就必须分片。");
}

main().catch(console.error);
```

```bash
npx tsx scripts/lab-11.ts
```

**预期输出**（生产环境，近似）：

```
=== 实验 11: 单 DO vs 分片 DO 的吞吐量对比 ===
配置: 总请求 2000, 并发度 200

单个 DO（所有请求打到 'lab11'）:
  总耗时: 4820ms
  吞吐量: 414 req/s
  延迟 p50=420ms  p95=680ms  p99=890ms

50 个分片 DO（随机路由）:
  总耗时: 780ms
  吞吐量: 2564 req/s
  延迟 p50=50ms  p95=130ms  p99=210ms

=== 对比 ===
分片方案吞吐量是单 DO 的 6.2 倍
```

**🔍 你看到了什么？**

- 单 DO：吞吐量锁死在 ~400 req/s，请求在 DO 端排队，p99 延迟飙升
- 分片 DO：50 个 DO 并行工作，吞吐量大幅提升，延迟也低得多

如果你继续加分片数（100、500），吞吐量还会继续线性增长，直到你的 Worker 本身（不是 DO）成为瓶颈。

**核心原则**：DO 是 scale out（横向），不是 scale up（纵向）。

### 9.4 陷阱 4：跨 DO 没有 ACID 事务

你不能这么写：

```typescript
// ❌ 这不是原子操作！
await userStub.withdraw(100);
await merchantStub.deposit(100);
// 如果两行之间系统崩溃，钱就不见了
```

每个 DO 的存储是**私有的**，没有跨 DO 的 ACID 事务。

#### 🧪 实验 12：Saga 模式实现跨 DO 转账

用"两阶段 + 幂等 + 回滚"模拟真实的分布式事务：

```typescript
export class Account extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS balance (
          id INTEGER PRIMARY KEY,
          amount INTEGER NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS pending_txs (
          tx_id TEXT PRIMARY KEY,
          amount INTEGER NOT NULL,
          status TEXT NOT NULL,  -- 'tentative' | 'committed' | 'rolled_back'
          created_at INTEGER NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(
        `INSERT OR IGNORE INTO balance (id, amount) VALUES (1, 1000)`
      );
    });
  }

  async getBalance(): Promise<number> {
    return this.ctx.storage.sql
      .exec<{ amount: number }>("SELECT amount FROM balance WHERE id = 1")
      .one().amount;
  }

  // 阶段 1：试扣（写入一条 tentative 记录）
  async tentativeDebit(txId: string, amount: number): Promise<boolean> {
    // 幂等：如果已经有同 txId 的记录，说明是重试
    const existing = this.ctx.storage.sql
      .exec("SELECT status FROM pending_txs WHERE tx_id = ?", txId)
      .toArray();
    if (existing.length > 0) {
      return existing[0].status !== "rolled_back";
    }

    const bal = this.ctx.storage.sql
      .exec<{ amount: number }>("SELECT amount FROM balance WHERE id = 1")
      .one().amount;

    if (bal < amount) return false;

    // 同步代码段里两个写自动 coalesce
    this.ctx.storage.sql.exec(
      "UPDATE balance SET amount = amount - ? WHERE id = 1", amount
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO pending_txs (tx_id, amount, status, created_at) VALUES (?, ?, 'tentative', ?)",
      txId, amount, Date.now()
    );
    return true;
  }

  // 阶段 2：确认（幂等）
  async commitDebit(txId: string): Promise<void> {
    this.ctx.storage.sql.exec(
      "UPDATE pending_txs SET status = 'committed' WHERE tx_id = ? AND status = 'tentative'",
      txId
    );
  }

  // 失败时回滚（幂等）
  async rollbackDebit(txId: string): Promise<void> {
    const tx = this.ctx.storage.sql
      .exec<{ amount: number; status: string }>(
        "SELECT amount, status FROM pending_txs WHERE tx_id = ?", txId
      ).toArray();

    if (tx.length === 0) return; // 不存在
    if (tx[0].status !== "tentative") return; // 已处理

    this.ctx.storage.sql.exec(
      "UPDATE balance SET amount = amount + ? WHERE id = 1", tx[0].amount
    );
    this.ctx.storage.sql.exec(
      "UPDATE pending_txs SET status = 'rolled_back' WHERE tx_id = ?", txId
    );
  }

  // 入账（幂等）
  async credit(txId: string, amount: number): Promise<void> {
    const existing = this.ctx.storage.sql
      .exec("SELECT status FROM pending_txs WHERE tx_id = ?", txId)
      .toArray();
    if (existing.length > 0) return; // 已处理

    this.ctx.storage.sql.exec(
      "UPDATE balance SET amount = amount + ? WHERE id = 1", amount
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO pending_txs (tx_id, amount, status, created_at) VALUES (?, ?, 'committed', ?)",
      txId, amount, Date.now()
    );
  }
}
```

Worker 入口实现 Saga 协调：

```typescript
async function transfer(env: Env, from: string, to: string, amount: number): Promise<string> {
  const txId = crypto.randomUUID();
  const fromStub = env.ACCOUNT.getByName(from);
  const toStub = env.ACCOUNT.getByName(to);

  // 1. 预扣款
  const ok = await fromStub.tentativeDebit(txId, amount);
  if (!ok) return "insufficient";

  try {
    // 2. 入账
    await toStub.credit(txId, amount);
    // 3. 确认扣款
    await fromStub.commitDebit(txId);
    return "success";
  } catch (e) {
    // 4. 任何一步失败，回滚
    await fromStub.rollbackDebit(txId);
    return "failed, rolled back";
  }
}

if (url.pathname === "/lab12-transfer") {
  const result = await transfer(env, "alice", "bob", 200);
  const aliceBal = await env.ACCOUNT.getByName("alice").getBalance();
  const bobBal = await env.ACCOUNT.getByName("bob").getBalance();
  return Response.json({ result, alice: aliceBal, bob: bobBal });
}
```

**运行**：

新建 `scripts/lab-12.ts`：

```typescript
// scripts/lab-12.ts
// 运行: npx tsx scripts/lab-12.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function transferAndShow(label: string) {
  const res = await fetch(`${BASE_URL}/lab12-transfer`);
  const data = await res.json() as any;
  console.log(`${label}: result=${data.result}, alice=${data.alice}, bob=${data.bob}`);
  return data;
}

async function main() {
  console.log("=== 实验 12: Saga 模式实现跨 DO 转账 ===\n");
  console.log("场景：alice 每次转 200 给 bob\n");

  const t1 = await transferAndShow("转账 1");
  const t2 = await transferAndShow("转账 2");
  const t3 = await transferAndShow("转账 3");

  console.log("\n=== 资金守恒检测 ===");
  const totalMoney = t3.alice + t3.bob;
  const expectedInitial = 1000 + 1000; // alice + bob 的初始余额

  if (totalMoney === expectedInitial) {
    console.log(`✅ 资金守恒：总额 ${totalMoney} == 初始 ${expectedInitial}`);
    console.log('   即使跨 DO，每笔转账都保证了"要么都成功、要么都回滚"');
  } else {
    console.log(`❌ 资金不守恒：总额 ${totalMoney} != 初始 ${expectedInitial}`);
  }

  console.log("\n=== Saga 的关键设计 ===");
  console.log("1. tentativeDebit：先扣款，标记为 'tentative'，幂等（同 txId 只执行一次）");
  console.log("2. credit：入账到对方，写 'committed' 状态，幂等");
  console.log("3. commitDebit：最后确认扣款，把状态从 tentative 改为 committed");
  console.log("4. rollbackDebit：任何步骤失败，回滚扣款");
  console.log("\n每个子操作在各自 DO 内是原子的（单线程 + write coalescing）。");
  console.log("幂等性保证了网络重试不会产生副作用。");
}

main().catch(console.error);
```

```bash
npx tsx scripts/lab-12.ts
```

**预期输出**：

```
=== 实验 12: Saga 模式实现跨 DO 转账 ===

场景：alice 每次转 200 给 bob

转账 1: result=success, alice=800, bob=1200
转账 2: result=success, alice=600, bob=1400
转账 3: result=success, alice=400, bob=1600

=== 资金守恒检测 ===
✅ 资金守恒：总额 2000 == 初始 2000
   即使跨 DO，每笔转账都保证了"要么都成功、要么都回滚"
```

**关键点**：
- 每个子操作幂等（用 `txId` 去重）
- 每个 DO 内部的"扣余额 + 写 pending_txs"被 Input Gate 保护成不可打断的同步段；要防止方法中途抛错导致半成品，把敏感写改包进 `ctx.storage.transactionSync(() => { ... })` 即可
- 失败时主动补偿回滚而不是祈祷一致性

**简化方案**：如果两个实体总是一起改（比如同一家商户的账户和余额），直接放同一个 DO 里用 `transactionSync` 做本地事务。

### 9.5 其他重要陷阱（速览）

#### 陷阱 5：忘记 await RPC 调用

```typescript
// 🔴 错误：RPC 调用不 await
stub.sendMessage("hello");
// 返回值丢失，错误被吞掉，Worker 可能在 RPC 完成前就返回了

// ✅ 正确
const result = await stub.sendMessage("hello");
```

**原理**：RPC 调用返回 Promise。不 await 的 Promise 在 Worker 响应返回后会被丢弃（Worker 生命周期结束），RPC 可能根本没执行完。

#### 陷阱 6：Migration 配置错误永久丢数据

```jsonc
"migrations": [
  { "tag": "v1", "new_sqlite_classes": ["ChatRoom"] },
  { "tag": "v2", "renamed_classes": [{ "from": "ChatRoom", "to": "Room" }] }
]
```

**绝对不能做**：

- ❌ 删掉 v1 migration（会导致 schema 混乱）
- ❌ 修改已部署的 migration（只能追加新的）
- ❌ 误用 `deleted_classes`（**永久删除所有实例数据**，无法恢复）

#### 陷阱 7：全局单例 DO

```typescript
// 🔴 反模式：全局单例
const limiter = env.RATE_LIMITER.getByName("global");  // 所有请求都去这一个！
```

这把 scale-out 架构硬掰成 scale-up——必然成为瓶颈。**正确做法**：按"自然协调边界"分片（每个 IP、每个 user、每个 API key 一个 DO）。

#### 陷阱 8：`getByName` vs `newUniqueId`

```typescript
// 语义 1：根据名字找到"那一个"对象（99% 的情况用这个）
const stub1 = env.MY_DO.getByName("user-alice");

// 语义 2：创建新的随机对象（需要自己存 ID 映射）
const id = env.MY_DO.newUniqueId();
const stub2 = env.MY_DO.get(id);
```

### 9.6 最佳实践清单

1. ✅ **一律用 `new_sqlite_classes`** 新建 DO
2. ✅ **Constructor 用 `blockConcurrencyWhile` 做初始化**
3. ✅ **请求处理中不用 `blockConcurrencyWhile`**，用同步代码段 + 状态机
4. ✅ **SQL API 优先于异步 KV API**（保留 write coalescing）
5. ✅ **WebSocket 用 `ctx.acceptWebSocket` + `serializeAttachment`**
6. ✅ **保持单个 DO < 100MB 数据**，需要更大时分片
7. ✅ **业务状态都落 SQLite**，`this.xxx` 只做缓存
8. ✅ **按"自然协调边界"分片**，不要全局单例
9. ✅ **RPC 方法 + 完整 TypeScript 类型**
10. ✅ **所有 RPC 调用都 await**

---

## 10. DO vs D1 vs KV：怎么选？

Cloudflare 有三个存储产品，选择困难症高发。速查表：

| 维度 | KV | D1 | DO（SQLite） |
|-----|----|-----|------|
| **模型** | 全球键值存储 | 传统 SQL 数据库 | 嵌入式数据库+计算 |
| **一致性** | 最终一致 | 强一致（主副本） | 强一致 |
| **写入延迟** | 几十毫秒（全球传播） | 低延迟（主副本节点） | 微秒（同线程） |
| **读取延迟** | ~10ms（边缘缓存） | 几毫秒 | 微秒 |
| **协调能力** | ❌ | ❌ | ✅（天然协调点） |
| **WebSocket** | ❌ | ❌ | ✅ |
| **事务** | ❌ | ✅（单库内） | ✅（单对象内） |
| **典型用途** | 配置、静态内容、session | 应用主数据库 | 实时协作、状态机、Actor |

### 10.1 决策树

```
问题：你的数据是否需要实时协调（多客户端同时操作）？
├── 是 → DO
└── 否：你的数据结构是否需要关系查询（JOIN、聚合）？
    ├── 是：你是否需要一个"像传统数据库的"管理体验？
    │   ├── 是 → D1
    │   └── 否（想自己控制）→ DO + SQLite
    └── 否：你的数据是不是变化很慢、读多写少？
        ├── 是 → KV
        └── 否 → DO
```

### 10.2 有趣的事实：D1 其实建在 DO 之上

D1 本身用 SRS 做存储后端，每个 D1 数据库背后是一个（或多个）DO。所以 D1 = "Cloudflare 官方封装好的 SQLite-in-DO"。

什么时候用 DO 而不是 D1？

- 你要做**实时协作**（D1 不能协调）
- 你需要**成百上千个逻辑独立的数据库**（比如每个用户一个私有 DB）
- 你希望**代码和数据强耦合**以获得最低延迟

---

## 11. 进阶

### 11.1 Alarms：DO 的定时器

普通 JavaScript 的 `setTimeout` 在 DO 里不可靠——对象可能在定时器触发前被 evict。Cloudflare 提供了 **Alarms API**：

```typescript
export class Subscription extends DurableObject<Env> {
  async renewIn(days: number) {
    await this.ctx.storage.setAlarm(Date.now() + days * 86400 * 1000);
  }

  // 到时间时 Cloudflare 会自动唤醒对象并调用这个方法
  async alarm(alarmInfo?: AlarmInvocationInfo) {
    // 幂等检查：alarm 可能偶尔触发多次
    const lastRenewal = await this.ctx.storage.get<number>("lastRenewal");
    if (lastRenewal && Date.now() - lastRenewal < 60000) {
      return; // 最近处理过，跳过
    }

    try {
      await this.processRenewal();
      await this.ctx.storage.put("lastRenewal", Date.now());
      await this.ctx.storage.setAlarm(Date.now() + 30 * 86400 * 1000);
    } catch (err) {
      if (alarmInfo && alarmInfo.retryCount >= 5) {
        // 不要让重试耗尽，重新调度一次
        await this.ctx.storage.setAlarm(Date.now() + 3600 * 1000);
        return;
      }
      throw err;
    }
  }

  private async processRenewal() { /* ... */ }
}
```

Alarms 的特点：

- **即使对象被 evict，到时间也会被唤醒** —— setTimeout 做不到
- **每个 DO 只能有一个 pending alarm**，再次 setAlarm 会覆盖
- **Alarm 可能偶尔触发多次**（网络抖动、重试），handler 必须**幂等**
- **失败会自动重试**，最多若干次后放弃

典型用途：订阅续费、定期清理、心跳、延迟任务、rate limit 重置。

### 11.2 RPC 风格 vs fetch 风格

DO 支持两种调用方式：

**老方式：fetch 路由**

```typescript
export class MyDO extends DurableObject {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/add") { /* ... */ }
    if (url.pathname === "/remove") { /* ... */ }
  }
}

// 调用方
await stub.fetch("http://do/add", { method: "POST", body: ... });
```

**新方式：RPC 方法**（推荐，compatibility_date ≥ 2024-04-03）

```typescript
export class MyDO extends DurableObject<Env> {
  async add(item: string, priority: number): Promise<number> { /* ... */ }
  async remove(id: number): Promise<boolean> { /* ... */ }
}

// 调用方 —— 完整类型检查
await stub.add("hello", 5);
const ok = await stub.remove(42);
```

RPC 风格的优势：

- **完整的 TypeScript 类型** —— IDE 自动补全、参数类型检查、返回值类型
- **参数不用序列化到 URL/body**
- **错误传播更自然** —— 抛出的异常在调用方直接捕获
- **支持更丰富的参数类型** —— `Request`、`Response`、`ReadableStream`、甚至函数回调

什么时候还要用 fetch？**WebSocket 升级**必须用 `fetch`（因为要走 HTTP 升级协议）。其他情况都推荐 RPC。

### 11.3 父子 DO 模式：解耦协调与数据

假设你在做一个游戏服务器，每个比赛有自己的状态，但需要一个"大厅"来列出所有比赛：

```typescript
// 父：GameServer，协调层，只存比赛列表
export class GameServer extends DurableObject<Env> {
  async createMatch(matchName: string): Promise<string> {
    const matchId = crypto.randomUUID();

    // 在父 DO 的数据库里记录引用
    this.ctx.storage.sql.exec(
      "INSERT INTO matches (id, name, created_at) VALUES (?, ?, ?)",
      matchId, matchName, Date.now()
    );

    // 创建并初始化子 DO
    const childStub = this.env.GAME_MATCH.getByName(matchId);
    await childStub.init(matchId, matchName);

    return matchId;
  }

  async listMatches(): Promise<Array<{ id: string; name: string }>> {
    // 只查父的数据库，不唤醒任何子 DO
    return this.ctx.storage.sql
      .exec("SELECT id, name FROM matches ORDER BY created_at DESC")
      .toArray();
  }
}

// 子：GameMatch，每个比赛一个实例
export class GameMatch extends DurableObject<Env> {
  async init(matchId: string, matchName: string) { /* ... */ }
  async addPlayer(playerId: string) { /* ... */ }
  async updateScore(playerId: string, score: number) { /* ... */ }
}
```

**为什么这个模式好？**

- **列表查询不唤醒子 DO** —— 省钱（唤醒休眠 DO 要计费）
- **不同比赛完全并行** —— 每个比赛是独立的单线程 actor，互不阻塞
- **父 DO 成为目录** —— 提供"存在性"视图，避免扫描所有子 DO

这个 "控制平面 / 数据平面" 分离是 DO 最强大的架构范式之一。

### 11.4 成本优化速查

DO 的计费维度：

1. **Requests**：每次调用 DO 的方法算一次请求
2. **Duration**：对象在内存中的时间（GB·s）
3. **Storage (SQLite)**：存储大小 + 读写行数

常见省钱技巧：

| 问题 | 症状 | 解决 |
|-----|------|------|
| 大量长连 WebSocket | Duration 爆炸 | 用 Hibernation API |
| 频繁调用"列表"唤醒子 DO | Duration 爆炸 | 父子 DO 模式，列表查询放父层 |
| 频繁启动对象 | Request 占比高 | 批量操作、缓存结果 |
| SQL 查询低效 | Rows Read 爆炸 | 加索引、避免全表扫描 |
| Alarm 过于频繁 | Request 爆炸 | 只在有工作时排下一次 alarm |

### 11.5 测试：Vitest Pool Workers

DO 的测试最好用 `@cloudflare/vitest-pool-workers`——它提供隔离存储、直接实例访问、手动触发 alarm 等功能。

```typescript
// test/chat-room.test.ts
import { env, runInDurableObject, runDurableObjectAlarm } from "cloudflare:test";
import { describe, it, expect } from "vitest";

describe("ChatRoom", () => {
  it("should send and retrieve messages", async () => {
    const stub = env.CHAT_ROOM.getByName("test-room");

    await stub.sendMessage("user-1", "Hello!");
    await stub.sendMessage("user-2", "Hi there!");

    const messages = await stub.getMessages(10);
    expect(messages).toHaveLength(2);
  });

  it("can access instance internals", async () => {
    const stub = env.CHAT_ROOM.getByName("test-room-2");

    // 直接访问存储来验证
    await runInDurableObject(stub, async (instance, state) => {
      const count = state.storage.sql
        .exec<{ count: number }>("SELECT COUNT(*) as count FROM messages")
        .one();
      expect(count.count).toBe(0);
    });

    // 立即触发 alarm 测试
    const alarmRan = await runDurableObjectAlarm(stub);
    expect(alarmRan).toBe(false); // 没设置 alarm
  });
});
```

### 11.6 调试技巧

```typescript
// 在 DO 里打 log
console.log("[Room", this.ctx.id.toString(), "]", "got message");
```

用 `wrangler tail` 实时看生产日志：

```bash
npx wrangler tail --format pretty
```

另外，Cloudflare 仪表盘有 **Data Studio**——一个 web UI，可以直接查看和查询 SQLite-backed DO 的数据（仅 SQLite 后端）。

---

## 结语：重新思考云架构

DO 不只是一个新工具，它代表了一种**不同的云架构哲学**：

传统架构把应用切成了"无状态计算"和"有状态存储"两层，彼此之间通过网络通信。这是工程上容易理解的抽象，但它引入了本不该存在的延迟和复杂度——因为现实世界的业务逻辑和数据总是紧密耦合的。

DO 的做法是反其道而行之：**让状态成为云原生的一等公民**。每个逻辑实体（用户、文档、房间、订单）是一个对象，计算和数据在同一个线程里，协调是天然的，一致性是**runtime 帮你保证的**。

你在学 DO 时可能会反复遇到"这样也行？"的瞬间——同步的数据库 API、不用写锁、全球唯一的命名、write coalescing 自动打包事务。这些都是 Actor Model 和 edge computing 结合之后的化学反应。

掌握 DO 的关键不是记住 API，而是学会用新的视角思考：

- 不要问"怎么扩展一个数据库"，而问"怎么把状态切分成小对象"
- 不要问"怎么同步多台服务器"，而问"怎么让需要协调的东西进入同一个对象"
- 不要问"怎么避免竞态"，而问"怎么让代码天然无竞态"

### 最终自检清单

写完一个 DO 方法后，问自己：

1. **数出所有 `await`**
2. **对每个 `await`**：
    - 如果是 storage 操作（`ctx.storage.*`）—— ✅ 安全，gate 关着
    - 如果是 fetch 或其他外部 I/O —— ⚠️ gate 打开，**之前要完成的状态检查必须已经写入 SQLite**（参考实验 9）
3. **写操作连续摆放、中间不插 await** —— ✅ 被 coalesce 打包 flush（崩溃时全成或全败，*不是*异常回滚）；要抛错即回滚请用 `ctx.storage.transactionSync(() => ...)`（参考实验 5）
4. **响应返回前的所有 storage 写入** —— ✅ Output gate 保证落地才发响应
5. **`this.xxx` 类属性** —— ⚠️ 只能当缓存，关键数据必须落 SQLite（参考实验 7）

满足这五条，你就能写出正确的 DO 代码。

跑过文中 12 个实验后，你对 DO 的理解会比读十篇文章都深。祝你玩得愉快。

---

### 参考资料

- [Zero-latency SQLite storage in every Durable Object](https://blog.cloudflare.com/sqlite-in-durable-objects/) — Kenton Varda
- [Introducing Workers Durable Objects](https://blog.cloudflare.com/introducing-workers-durable-objects/) — Kenton Varda
- [Durable Objects: Easy, Fast, Correct — Choose three](https://blog.cloudflare.com/durable-objects-easy-fast-correct-choose-three/) — Cloudflare Blog
- [Rules of Durable Objects（官方最佳实践）](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/)
- [Durable Objects Documentation](https://developers.cloudflare.com/durable-objects/)
- [Cloudflare Chat Demo（官方示例）](https://github.com/cloudflare/workers-chat-demo)
