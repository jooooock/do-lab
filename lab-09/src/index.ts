import { DurableObject } from "cloudflare:workers";

/**
 * Lab 09 — 跨 await fetch 的状态检查不是原子的（经典生产事故）
 *
 * 验证点（对照两个版本）：
 *   ❌ processOrderBuggy：SELECT status='pending' → await fetch → UPDATE。
 *      fetch 期间 Input Gate 打开，并发请求都读到 'pending'，都去扣款。
 *   ✅ processOrderCorrect：SELECT → 立刻 UPDATE 成 'processing'（同步段内，
 *      Gate 不打开）→ 再 await fetch。后续请求看到 'processing' 直接 return。
 *
 * 跑法：
 *   1. npm run dev
 *   2. npm test
 */
export class Order extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS orders (
          id TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          charge_count INTEGER DEFAULT 0
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS payment_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id TEXT,
          timestamp INTEGER
        )
      `);
    });
  }

  async createOrder(orderId: string): Promise<void> {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO orders (id, status, charge_count) VALUES (?, 'pending', 0)",
      orderId,
    );
    this.ctx.storage.sql.exec(
      "DELETE FROM payment_log WHERE order_id = ?",
      orderId,
    );
  }

  // 🔴 错误版：跨 await fetch 的状态检查
  async processOrderBuggy(orderId: string): Promise<string> {
    const order = this.ctx.storage.sql
      .exec<{ status: string }>(
        "SELECT status FROM orders WHERE id = ?",
        orderId,
      )
      .one();

    if (order.status !== "pending") return "already processed";

    // ⚠️ Input Gate 打开——其他并发请求可以进来，也会读到 'pending'
    await fetch("https://httpbin.org/delay/1");

    this.ctx.storage.sql.exec(
      "UPDATE orders SET status = 'paid', charge_count = charge_count + 1 WHERE id = ?",
      orderId,
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
      orderId,
      Date.now(),
    );
    return "paid";
  }

  // ✅ 正确版：同步段原子标记 processing，再 await
  async processOrderCorrect(orderId: string): Promise<string> {
    // —— 同步代码段开始（Input Gate 关着）——
    const order = this.ctx.storage.sql
      .exec<{ status: string }>(
        "SELECT status FROM orders WHERE id = ?",
        orderId,
      )
      .one();

    if (order.status !== "pending") return "already processed";

    this.ctx.storage.sql.exec(
      "UPDATE orders SET status = 'processing' WHERE id = ?",
      orderId,
    );
    // —— 同步代码段结束 ——

    try {
      await fetch("https://httpbin.org/delay/1");

      this.ctx.storage.sql.exec(
        "UPDATE orders SET status = 'paid', charge_count = charge_count + 1 WHERE id = ?",
        orderId,
      );
      this.ctx.storage.sql.exec(
        "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
        orderId,
        Date.now(),
      );
      return "paid";
    } catch (err) {
      // 回滚到 pending 以便重试
      this.ctx.storage.sql.exec(
        "UPDATE orders SET status = 'pending' WHERE id = ?",
        orderId,
      );
      throw err;
    }
  }

  async getOrderStatus(orderId: string): Promise<{
    status: string;
    charge_count: number;
    charge_times: number;
  }> {
    const order = this.ctx.storage.sql
      .exec<{ status: string; charge_count: number }>(
        "SELECT status, charge_count FROM orders WHERE id = ?",
        orderId,
      )
      .one();
    const logs = this.ctx.storage.sql
      .exec("SELECT * FROM payment_log WHERE order_id = ?", orderId)
      .toArray();
    return { ...order, charge_times: logs.length };
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/buggy") {
      const stub = env.ORDER.getByName("buggy");
      await stub.createOrder("order-1");
      const results = await Promise.all([
        stub.processOrderBuggy("order-1"),
        stub.processOrderBuggy("order-1"),
        stub.processOrderBuggy("order-1"),
      ]);
      const status = await stub.getOrderStatus("order-1");
      return Response.json({ results, status });
    }

    if (url.pathname === "/correct") {
      const stub = env.ORDER.getByName("correct");
      await stub.createOrder("order-2");
      const results = await Promise.all([
        stub.processOrderCorrect("order-2"),
        stub.processOrderCorrect("order-2"),
        stub.processOrderCorrect("order-2"),
      ]);
      const status = await stub.getOrderStatus("order-2");
      return Response.json({ results, status });
    }

    return new Response("Try /buggy, /correct", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
