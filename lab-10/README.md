# Lab 10 — `blockConcurrencyWhile` 的吞吐量代价

**验证点**：对比 100 并发下的两种写法——
- `normalWrite`：普通同步写，吞吐高（Input Gate + coalescing 自然保护）
- `blockedWrite`：把每次写包进 `blockConcurrencyWhile` + callback 里 sleep 5ms。runtime 会把所有请求串行化执行，吞吐锐减。

**路由**（DO 类：`Order`，绑定 `ORDER`）
- `GET /normal` — 100 并发 `normalWrite`
- `GET /blocked` — 100 并发 `blockedWrite`

**跑法**
```bash
npm run dev
npm test
```

**预期**：blocked 版本比 normal 版本慢数倍。

**结论**：`blockConcurrencyWhile` 只用于 constructor 初始化或极个别关键段，日常请求不要碰。

参考 README §9.2。
