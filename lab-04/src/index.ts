import { DurableObject } from "cloudflare:workers";

/**
 * Lab 04 — 同步 SQL API 天然原子
 *
 * 验证点：ctx.storage.sql.exec 是完全同步的。`SELECT → UPDATE` 整段
 *         是不可打断的同步代码，Input Gate 根本没机会打开，1000 并发
 *         increment 的最终值精确等于 1000。
 *
 * 跑法：
 *   1. npm run dev
 *   2. npm test    （1000 并发 sql-increment，验证精确自增）
 */
export class SqlCounter extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS counter (id INTEGER PRIMARY KEY, value INTEGER)",
      );
      this.ctx.storage.sql.exec(
        "INSERT OR IGNORE INTO counter (id, value) VALUES (1, 0)",
      );
    });
  }

  async sqlIncrement(): Promise<number> {
    // 完全同步：SELECT → 加 1 → UPDATE，全程没有 await
    const row = this.ctx.storage.sql
      .exec<{ value: number }>("SELECT value FROM counter WHERE id = 1")
      .one();
    const next = row.value + 1;
    this.ctx.storage.sql.exec(
      "UPDATE counter SET value = ? WHERE id = 1",
      next,
    );
    return next;
  }

  async sqlGet(): Promise<number> {
    return this.ctx.storage.sql
      .exec<{ value: number }>("SELECT value FROM counter WHERE id = 1")
      .one().value;
  }

  async sqlReset(): Promise<void> {
    this.ctx.storage.sql.exec("UPDATE counter SET value = 0 WHERE id = 1");
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const [, route, name] = url.pathname.split("/");
    if (!name) {
      return new Response("Try /sql-increment/NAME, /sql-get/NAME, /sql-reset/NAME", { status: 404 });
    }
    const stub = env.COUNTER.getByName(name);

    if (route === "sql-increment") return new Response(String(await stub.sqlIncrement()));
    if (route === "sql-get")       return new Response(String(await stub.sqlGet()));
    if (route === "sql-reset")     { await stub.sqlReset(); return new Response("reset"); }

    return new Response("Try /sql-increment/NAME, /sql-get/NAME, /sql-reset/NAME", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
