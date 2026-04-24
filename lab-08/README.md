# Lab 08 — KV API vs SQL API 性能对比

**验证点**：同一个 DO 同时跑 4 个 benchmark（KV 写、SQL 写、KV 读、SQL 读，各 100 条）。SQL 通常快 8~10 倍。

- SQL 是同步的，无 Promise 开销
- 连续 SQL 写被 write coalescing 打包成一次 flush，只付一次 follower 复制延迟
- KV 每个 `await put` 都是独立 Promise，每次都触发一次 output gate 等待

**路由**（DO 类：`StoragePerf`，绑定 `STORAGE_PERF`）
- `GET /` — 顺序跑 4 个 benchmark，返回 JSON

**跑法**
```bash
npm run dev
npm test                 # 跑 3 轮取平均
# 生产差距更明显：URL=https://... npm test
```

参考 README §6.3。
