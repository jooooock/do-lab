import { DurableObject } from "cloudflare:workers";

/**
 * Lab 07 — 内存状态 vs 持久状态
 *
 * 验证点：
 *   - this.xxx 类属性会在 DO 休眠 / 崩溃 / 唤醒时丢失；
 *   - 写入 SQLite 的数据则可靠存活；
 *   - 每次 constructor 被再次调用，instanceStartedAt 会刷新，可以
 *     用来证明确实是新实例。
 *
 * 跑法：
 *   1. npm run dev
 *   2. npm test    （inc 3 次 → /crash → 再 inc 一次，对比两种计数）
 */
export class Lifecycle extends DurableObject<Env> {
  // 💥 内存状态：重启后丢
  inMemoryCount: number = 0;
  // 实例启动时间戳，每次 constructor 执行时刷新
  instanceStartedAt: number = Date.now();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS persistent_count (id INTEGER PRIMARY KEY, value INTEGER)",
      );
      this.ctx.storage.sql.exec(
        "INSERT OR IGNORE INTO persistent_count (id, value) VALUES (1, 0)",
      );
    });
  }

  async incrementBoth(): Promise<{
    inMemoryCount: number;
    persistentCount: number;
    instanceStartedAt: number;
    instanceAgeSeconds: number;
  }> {
    this.inMemoryCount++;

    this.ctx.storage.sql.exec(
      "UPDATE persistent_count SET value = value + 1 WHERE id = 1",
    );
    const persistent = this.ctx.storage.sql
      .exec<{ value: number }>(
        "SELECT value FROM persistent_count WHERE id = 1",
      )
      .one().value;

    return {
      inMemoryCount: this.inMemoryCount,
      persistentCount: persistent,
      instanceStartedAt: this.instanceStartedAt,
      instanceAgeSeconds: Math.floor((Date.now() - this.instanceStartedAt) / 1000),
    };
  }

  async crash(): Promise<void> {
    throw new Error("Intentional crash to reset instance");
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const stub = env.LIFECYCLE.getByName("lab07");

    if (url.pathname === "/inc") {
      return Response.json(await stub.incrementBoth());
    }
    if (url.pathname === "/crash") {
      try { await stub.crash(); } catch { /* 忽略 */ }
      return new Response("Crashed (instance reset)");
    }

    return new Response("Try /inc, /crash", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
