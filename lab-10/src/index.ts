import { DurableObject } from "cloudflare:workers";

/**
 * Lab 10 — blockConcurrencyWhile 的吞吐量代价
 *
 * 验证点：两种写法各 100 并发写，对比耗时——
 *   - normalWrite：普通同步写，靠 Input Gate + coalescing 自然保护；
 *   - blockedWrite：把每次写包进 blockConcurrencyWhile 且 callback 里
 *                   sleep 5ms。Cloudflare runtime 会强行把所有请求串行化
 *                   执行这个 callback，吞吐量会锐减数倍。
 *
 * 结论：blockConcurrencyWhile 只应放在 constructor 初始化或极个别关键段，
 *       日常请求不要碰。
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
        CREATE TABLE IF NOT EXISTS payment_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id TEXT,
          timestamp INTEGER
        )
      `);
    });
  }

  async normalWrite(): Promise<string> {
    this.ctx.storage.sql.exec(
      "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
      "bench",
      Date.now(),
    );
    return "ok";
  }

  async blockedWrite(): Promise<string> {
    await this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
        "bench",
        Date.now(),
      );
      await new Promise((r) => setTimeout(r, 5));
    });
    return "ok";
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const stub = env.ORDER.getByName("lab10");

    if (url.pathname === "/normal") {
      const start = Date.now();
      await Promise.all(Array.from({ length: 100 }, () => stub.normalWrite()));
      return new Response(`100 normal writes: ${Date.now() - start}ms`);
    }

    if (url.pathname === "/blocked") {
      const start = Date.now();
      await Promise.all(Array.from({ length: 100 }, () => stub.blockedWrite()));
      return new Response(`100 blocked writes: ${Date.now() - start}ms`);
    }

    return new Response("Try /normal, /blocked", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
