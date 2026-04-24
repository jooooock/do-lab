# Lab 06 — Output Gate 的复制延迟

**验证点**：写请求必须等 Storage Relay Service 把变更复制到 quorum 个 follower 后才放行响应；读请求不需要等。生产上写 - 读 ≈ 几十 ms。

**路由**（DO 类：`Latency`，绑定 `LATENCY`）
- `GET /write` — 一次同步 SQL UPDATE，返回耗时
- `GET /read` — 一次同步 SQL SELECT，返回耗时

**跑法（必须在生产环境才能看到真实延迟差）**
```bash
npx wrangler deploy
URL=https://do-lab-06.<your-subdomain>.workers.dev npm test
```

**预期**（生产）：write avg ≈ 60ms，read avg ≈ 10ms，差值约 50ms 即 Output Gate 等 follower 复制。

本地 `wrangler dev` 没有跨机复制，写读延迟几乎相同。

参考 README §4.6 / §8。
