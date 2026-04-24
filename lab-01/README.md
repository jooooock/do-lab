# Lab 01 — 分布式原子计数器

**验证点**：DO 的单线程语义 + Input Gate 让 `读-改-写` 天然原子，不需要任何锁。

**路由**（DO 类：`Counter`，绑定 `COUNTER`）
- `POST /increment/:name` — 对指定命名的计数器 +1
- `GET /get/:name` — 读当前值
- `POST /reset/:name` — 重置为 0

**跑法**
```bash
npm run dev              # 终端 A
npm test                 # 终端 B（5000 并发 increment）
```

**预期**：最终值 = 5000，无任何丢失更新。

参考 README §3（项目根目录）。
