# Lab 09 — 跨 `await fetch` 的状态检查不原子（经典生产事故）

**验证点**（错误 vs 正确对照）：
- ❌ `processOrderBuggy`：`SELECT status='pending'` → `await fetch` → `UPDATE`。fetch 期间 Input Gate 打开，并发请求都读到 'pending'，都去扣款。
- ✅ `processOrderCorrect`：`SELECT → 立刻 UPDATE 成 'processing'`（同步段内，Gate 不打开）→ 再 `await fetch`。后续请求看到 'processing' 直接 return。

**路由**（DO 类：`Order`，绑定 `ORDER`）
- `GET /buggy` — 3 个并发 `processOrderBuggy`
- `GET /correct` — 3 个并发 `processOrderCorrect`

**跑法**
```bash
npm run dev
npm test
```

**预期**：
- `/buggy` 返回 `charge_count: 3`（❌ 同一订单被扣 3 次）
- `/correct` 返回 `charge_count: 1`，2 个请求得到 `already processed`（✅）

参考 README §9.1。
