# Lab 12 — Saga 模式跨 DO 转账

**验证点**：DO 之间**没有** ACID 事务。用"预扣 → 入账 → 确认 / 回滚"的补偿协议 + 幂等表模拟分布式事务。

**两个 DO 实例**：`ACCOUNT.getByName("alice")` 和 `ACCOUNT.getByName("bob")`，各自维护 `balance` 和 `pending_txs`。

**流程**（`sagaTransfer(from, to, amount)`）：
1. `from.tentativeDebit(txId, amount)` — 扣 from，写 'tentative'
2. `to.credit(txId, amount)` — 加 to，写 'committed'
3. `from.commitDebit(txId)` — 把 tentative 改成 committed
4. 任一步失败 → `from.rollbackDebit(txId)` 还款

幂等：同一 `txId` 的重试不会重复扣 / 加。

**路由**（DO 类：`Account`，绑定 `ACCOUNT`）
- `GET /transfer` — alice 转 200 给 bob，返回两方余额

**跑法**
```bash
npm run dev
npm test                 # 连续 3 次转账
```

**预期**：每次 alice -200, bob +200；总额永远守恒在 2000。

参考 README §9.4。
