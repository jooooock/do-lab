# Lab 04 — 同步 SQL API 天然原子

**验证点**：`ctx.storage.sql.exec` 完全同步。`SELECT → UPDATE` 整段是不可打断的同步代码，Input Gate 根本没机会打开，并发自然不存在。

**路由**（DO 类：`SqlCounter`，绑定 `COUNTER`）
- `POST /sql-increment/:name`、`GET /sql-get/:name`、`POST /sql-reset/:name`

**跑法**
```bash
npm run dev
npm test                 # 1000 并发 sql-increment
```

**预期**：最终值精确等于 1000。对比 Lab 01（KV）这里吞吐量更高，原因见 Lab 08。

参考 README §4.4。
