# Lab 02 — Input Gate 关闭期间请求不交错

**验证点**：storage 的 await（get/put）会保持 Input Gate 关闭，并发请求在 DO 内被串行化。

**路由**（DO 类：`Counter`，绑定 `COUNTER`）
- `GET /trace` — 触发一次 5000 并发的 `traceIncrement`，把每个请求的 4 个时间戳拼成文本返回

**跑法**
```bash
npm run dev
npm test
```

**预期**：按时间戳排序后，5000 个请求的 `[start → end]` 区间一个接一个、单调推进，无任何交错。

参考 README §4.2 / §4.3。
