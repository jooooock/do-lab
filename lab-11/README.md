# Lab 11 — 单 DO vs 50 分片 DO 吞吐量

**验证点**：DO 是 scale OUT 不是 scale UP。同样 2000 请求：
- `/single`：都打到一个 DO，吞吐被单实例限制（约 500-1000 req/s）
- `/sharded`：随机分发到 50 个 DO 实例，吞吐线性放大

**路由**（DO 类：`Order`，绑定 `ORDER`）
- `GET /single` — 所有请求到同一个 `getByName("lab11")`
- `GET /sharded` — 随机挑 50 个 shard 之一

**跑法（生产最明显）**
```bash
npx wrangler deploy
URL=https://do-lab-11.<your-subdomain>.workers.dev npm test
```

本地 dev 缺少真实的网络 / 负载特性，差距不明显。

参考 README §9.3。
