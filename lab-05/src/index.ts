import { DurableObject } from "cloudflare:workers";

/**
 * Lab 05 — Write Coalescing ≠ 异常回滚；真回滚要靠 transactionSync
 *
 * 验证点（对照 4 步）：
 *   1. 初始化 alice=100, bob=100
 *   2. ❌ 无事务 + throw               → alice=50（UPDATE 已落 SQLite，不回滚）
 *   3. ❌ await + throw                → alice=50（"有没有 await"不是关键）
 *   4. ✅ transactionSync + throw      → alice=100（整个事务 ROLLBACK）
 *
 * 对应 Cloudflare 官方文档：
 *   - Automatic write coalescing 保证 "In case of a machine failure" 的持久化原子性
 *   - ctx.storage.transactionSync(callback)：
 *     "If callback() throws an exception, the transaction will be rolled back."
 *
 * 跑法：
 *   1. npm run dev
 *   2. npm test
 */
export class Bank extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, balance INTEGER)",
      );
    });
  }

  async setupBank(): Promise<void> {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO accounts VALUES ('alice', 100)",
    );
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO accounts VALUES ('bob', 100)",
    );
  }

  async getBalances(): Promise<Record<string, number>> {
    const rows = this.ctx.storage.sql
      .exec<{ id: string; balance: number }>(
        "SELECT id, balance FROM accounts",
      )
      .toArray();
    return Object.fromEntries(rows.map((r) => [r.id, r.balance]));
  }

  // ❌ 方案 A：无 await + throw（常见误解：以为 coalescing 会回滚）
  async transferWithError(amount: number): Promise<void> {
    this.ctx.storage.sql.exec(
      "UPDATE accounts SET balance = balance - ? WHERE id = 'alice'",
      amount,
    );
    throw new Error("Simulated failure!");
    // 下面这行永远不会执行
    this.ctx.storage.sql.exec(
      "UPDATE accounts SET balance = balance + ? WHERE id = 'bob'",
      amount,
    );
  }

  // ❌ 方案 B：中间插 await + throw（证明 "有没有 await" 不是关键）
  async transferWithAwait(amount: number): Promise<void> {
    this.ctx.storage.sql.exec(
      "UPDATE accounts SET balance = balance - ? WHERE id = 'alice'",
      amount,
    );
    await this.ctx.storage.get("some-random-key");
    throw new Error("Simulated failure after await!");
  }

  // ✅ 方案 C：显式 transactionSync——这才是真正会回滚的 API
  async transferWithTxn(amount: number): Promise<void> {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        "UPDATE accounts SET balance = balance - ? WHERE id = 'alice'",
        amount,
      );
      throw new Error("Simulated failure inside txn!");
      this.ctx.storage.sql.exec(
        "UPDATE accounts SET balance = balance + ? WHERE id = 'bob'",
        amount,
      );
    });
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const stub = env.BANK.getByName("lab05");

    if (url.pathname === "/setup") {
      await stub.setupBank();
      return Response.json(await stub.getBalances());
    }

    if (url.pathname === "/transfer-error") {
      await stub.setupBank();
      try { await stub.transferWithError(50); } catch { /* 忽略 */ }
      return Response.json({ note: "after transferWithError", balances: await stub.getBalances() });
    }

    if (url.pathname === "/transfer-await") {
      await stub.setupBank();
      try { await stub.transferWithAwait(50); } catch { /* 忽略 */ }
      return Response.json({ note: "after transferWithAwait", balances: await stub.getBalances() });
    }

    if (url.pathname === "/transfer-txn") {
      await stub.setupBank();
      try { await stub.transferWithTxn(50); } catch { /* 忽略 */ }
      return Response.json({ note: "after transferWithTxn", balances: await stub.getBalances() });
    }

    return new Response("Try /setup, /transfer-error, /transfer-await, /transfer-txn", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
