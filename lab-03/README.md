# Lab 03 — `await fetch()` 打开 Input Gate，并发交错 + 丢失更新

**验证点**：对外部 I/O（fetch）的 await 会让 Input Gate 放行其他请求进来；3 并发会互相读到同一个旧值，最后都写出 `1` —— 经典丢失更新。

**路由**（DO 类：`Counter`，绑定 `COUNTER`）
- `GET /trace-with-fetch` — 触发 3 个并发 `traceIncrementWithFetch`，每个请求中间 `await fetch("https://httpbin.org/delay/1")`

**跑法**
```bash
npm run dev
npm test
```

**预期**：
- 执行轨迹（按时间戳排序）显示 req1/req2/req3 几乎同时进入同步段、都读到 `0`，再各自 await fetch
- 丢失更新检测会打 ❌：3 个请求都写 `1`（期望 1/2/3）

> 这里"交错检测"和"丢失更新"是一枚硬币的两面——只要看到 3 个请求写同值，就能反推它们在 fetch 期间交错了。

参考 README §4.3。
