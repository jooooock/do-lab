import { DurableObject } from "cloudflare:workers";

/**
 * Lab 06 — Output Gate 把响应按下到 follower 确认复制之后
 *
 * 验证点：写请求必须等 Storage Relay Service 把变更复制到 quorum 个
 *         follower 节点后才放行响应；读请求不需要等。所以在生产环境
 *         跑时，/write 会比 /read 慢几十毫秒，那就是 output gate 的延迟。
 *
 * 跑法（在生产环境跑才有意义，本地看不到真实 follower 延迟）：
 *   1. npx wrangler deploy
 *   2. URL=https://do-lab-06.<your>.workers.dev npm test
 */
export class Latency extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS kv (id INTEGER PRIMARY KEY, value INTEGER)",
      );
      this.ctx.storage.sql.exec(
        "INSERT OR IGNORE INTO kv (id, value) VALUES (99, 0)",
      );
    });
  }

  async writeSomething(): Promise<string> {
    this.ctx.storage.sql.exec(
      "UPDATE kv SET value = ? WHERE id = 99",
      Date.now(),
    );
    return "ok";
  }

  async readOnly(): Promise<string> {
    const row = this.ctx.storage.sql
      .exec<{ value: number }>("SELECT value FROM kv WHERE id = 99")
      .one();
    return `value: ${row.value}`;
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const stub = env.LATENCY.getByName("lab06");

    if (url.pathname === "/write") {
      const start = Date.now();
      await stub.writeSomething();
      return new Response(`write took ${Date.now() - start}ms`);
    }
    if (url.pathname === "/read") {
      const start = Date.now();
      await stub.readOnly();
      return new Response(`read took ${Date.now() - start}ms`);
    }

    return new Response("Try /write, /read", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
