# Lab 05 — Write Coalescing ≠ 异常回滚；回滚要用 `transactionSync`

⚠️ **这是纠错版**。教程早期误以为"连续同步 SQL 写 + throw 会自动回滚"，实测（本地 + 生产）都不成立。

**Cloudflare 官方文档原文**（[sqlite-storage-api](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)）：

> Automatic write coalescing ... **In case of a machine failure**, either all of the writes will have been stored to disk or none ...

Coalescing 保证的是【机器崩溃时的 flush 原子性】，不是【JS throw 就回滚】。想要异常回滚：

> `transactionSync(callback)` — If `callback()` throws an exception, the transaction will be rolled back.
> The callback must complete synchronously.

**路由**（DO 类：`Bank`，绑定 `BANK`）
- `GET /setup` — alice=100, bob=100
- `GET /transfer-error` — ❌ 无事务 + throw（结果：alice=50，不回滚）
- `GET /transfer-await` — ❌ await + throw（结果同上，说明"有 await"不是分界）
- `GET /transfer-txn` — ✅ `transactionSync` + throw（结果：alice=100，真回滚）

**跑法**
```bash
npm run dev
npm test
```

**预期输出**：
```
步骤 2: alice=50, bob=100   ⚠️ UPDATE 没回滚
步骤 3: alice=50, bob=100   ⚠️ 同样不回滚
步骤 4: alice=100, bob=100  ✅ transactionSync 触发 ROLLBACK
```

参考 README §4.5。
