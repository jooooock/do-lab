import { DurableObject } from "cloudflare:workers";

/**
 * Lab 12 — Saga 模式跨 DO 转账（DO 之间没有 ACID 事务，用补偿协议模拟）
 *
 * 验证点：
 *   1. 每个 DO（alice / bob）各自维护自己的余额 + 幂等表 pending_txs；
 *   2. 转账流程：预扣（tentative）→ 入账（credit）→ 确认（commit）；
 *   3. 任一步失败则回滚已预扣的金额；
 *   4. 同 txId 的重试幂等，不会重复扣款/入账。
 *   连续 3 次 alice→bob 各转 200，总资金永远守恒在 2000。
 *
 * 跑法：
 *   1. npm run dev
 *   2. npm test
 */
export class Account extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS balance (
          id INTEGER PRIMARY KEY,
          amount INTEGER NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS pending_txs (
          tx_id TEXT PRIMARY KEY,
          amount INTEGER NOT NULL,
          status TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(
        "INSERT OR IGNORE INTO balance (id, amount) VALUES (1, 1000)",
      );
    });
  }

  async getBalance(): Promise<number> {
    return this.ctx.storage.sql
      .exec<{ amount: number }>("SELECT amount FROM balance WHERE id = 1")
      .one().amount;
  }

  // 阶段 1：试扣（幂等）
  async tentativeDebit(txId: string, amount: number): Promise<boolean> {
    const existing = this.ctx.storage.sql
      .exec<{ status: string }>(
        "SELECT status FROM pending_txs WHERE tx_id = ?",
        txId,
      )
      .toArray();
    if (existing.length > 0) {
      return existing[0].status !== "rolled_back";
    }

    const bal = this.ctx.storage.sql
      .exec<{ amount: number }>("SELECT amount FROM balance WHERE id = 1")
      .one().amount;
    if (bal < amount) return false;

    this.ctx.storage.sql.exec(
      "UPDATE balance SET amount = amount - ? WHERE id = 1",
      amount,
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO pending_txs (tx_id, amount, status, created_at) VALUES (?, ?, 'tentative', ?)",
      txId,
      amount,
      Date.now(),
    );
    return true;
  }

  async commitDebit(txId: string): Promise<void> {
    this.ctx.storage.sql.exec(
      "UPDATE pending_txs SET status = 'committed' WHERE tx_id = ? AND status = 'tentative'",
      txId,
    );
  }

  async rollbackDebit(txId: string): Promise<void> {
    const tx = this.ctx.storage.sql
      .exec<{ amount: number; status: string }>(
        "SELECT amount, status FROM pending_txs WHERE tx_id = ?",
        txId,
      )
      .toArray();
    if (tx.length === 0 || tx[0].status !== "tentative") return;

    this.ctx.storage.sql.exec(
      "UPDATE balance SET amount = amount + ? WHERE id = 1",
      tx[0].amount,
    );
    this.ctx.storage.sql.exec(
      "UPDATE pending_txs SET status = 'rolled_back' WHERE tx_id = ?",
      txId,
    );
  }

  // 入账（幂等）
  async credit(txId: string, amount: number): Promise<void> {
    const existing = this.ctx.storage.sql
      .exec("SELECT status FROM pending_txs WHERE tx_id = ?", txId)
      .toArray();
    if (existing.length > 0) return;

    this.ctx.storage.sql.exec(
      "UPDATE balance SET amount = amount + ? WHERE id = 1",
      amount,
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO pending_txs (tx_id, amount, status, created_at) VALUES (?, ?, 'committed', ?)",
      txId,
      amount,
      Date.now(),
    );
  }
}

async function sagaTransfer(
  env: Env,
  from: string,
  to: string,
  amount: number,
): Promise<string> {
  const txId = crypto.randomUUID();
  const fromStub = env.ACCOUNT.getByName(from);
  const toStub = env.ACCOUNT.getByName(to);

  const ok = await fromStub.tentativeDebit(txId, amount);
  if (!ok) return "insufficient";

  try {
    await toStub.credit(txId, amount);
    await fromStub.commitDebit(txId);
    return "success";
  } catch {
    await fromStub.rollbackDebit(txId);
    return "failed, rolled back";
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/transfer") {
      return new Response("Try /transfer (alice -> bob, 200)", { status: 404 });
    }

    const result = await sagaTransfer(env, "alice", "bob", 200);
    const alice = await env.ACCOUNT.getByName("alice").getBalance();
    const bob = await env.ACCOUNT.getByName("bob").getBalance();
    return Response.json({ result, alice, bob });
  },
} satisfies ExportedHandler<Env>;
