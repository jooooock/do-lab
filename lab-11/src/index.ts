import { DurableObject } from "cloudflare:workers";

/**
 * Lab 11 — 单 DO vs 50 分片 DO 吞吐量对比
 *
 * 验证点：DO 是 scale OUT 不是 scale UP。
 *   - /single：所有请求都打到同一个名字的 DO 上，吞吐被单实例限制；
 *   - /sharded：请求随机分发到 50 个 DO 实例上，吞吐线性放大。
 *
 * 跑法（生产环境差距最明显）：
 *   1. npx wrangler deploy
 *   2. URL=https://do-lab-11.<your>.workers.dev npm test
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

  async heavyWork(tag: string): Promise<number> {
    this.ctx.storage.sql.exec(
      "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
      tag,
      Date.now(),
    );
    const count = this.ctx.storage.sql
      .exec<{ c: number }>("SELECT COUNT(*) as c FROM payment_log")
      .one().c;
    return count;
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/single") {
      // 所有请求打到 "lab11" 这一个 DO
      const stub = env.ORDER.getByName("lab11");
      return new Response(String(await stub.heavyWork("x")));
    }

    if (url.pathname === "/sharded") {
      // 随机分发到 50 个 DO 分片
      const shard = Math.floor(Math.random() * 50);
      const stub = env.ORDER.getByName(`lab11-shard-${shard}`);
      return new Response(String(await stub.heavyWork("x")));
    }

    return new Response("Try /single, /sharded", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
