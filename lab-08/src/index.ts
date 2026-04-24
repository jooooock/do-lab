import { DurableObject } from "cloudflare:workers";

/**
 * Lab 08 — KV API vs SQL API 性能对比
 *
 * 验证点：每轮对同一个 DO 跑 4 个 benchmark——
 *   - await storage.put 100 次（KV 写，每次独立 Promise）
 *   - sql.exec INSERT 100 次（SQL 写，整段同步被 coalesce）
 *   - await storage.get 100 次
 *   - sql.exec SELECT 100 次
 * SQL 通常快 8~10 倍，因为 (1) 同步无 Promise 开销 (2) 写被 coalesce
 * 到一次 follower 复制里。
 *
 * 跑法：
 *   1. npm run dev
 *   2. npm test（生产环境差距更明显：URL=https://... npm test）
 */
export class StoragePerf extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS perf_items (key TEXT PRIMARY KEY, value TEXT)",
      );
    });
  }

  async benchKvWrite(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      await this.ctx.storage.put(`kv-item-${i}`, `value-${i}`);
    }
    return { ms: Date.now() - start };
  }

  async benchSqlWrite(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO perf_items (key, value) VALUES (?, ?)",
        `sql-item-${i}`,
        `value-${i}`,
      );
    }
    return { ms: Date.now() - start };
  }

  async benchKvRead(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      await this.ctx.storage.get(`kv-item-${i}`);
    }
    return { ms: Date.now() - start };
  }

  async benchSqlRead(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      this.ctx.storage.sql
        .exec("SELECT value FROM perf_items WHERE key = ?", `sql-item-${i}`)
        .one();
    }
    return { ms: Date.now() - start };
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/") {
      return new Response("Try / (runs all 4 benchmarks once)", { status: 404 });
    }

    const stub = env.STORAGE_PERF.getByName("perf");
    const kvWrite  = await stub.benchKvWrite();
    const sqlWrite = await stub.benchSqlWrite();
    const kvRead   = await stub.benchKvRead();
    const sqlRead  = await stub.benchSqlRead();

    return Response.json({
      "KV write 100 items (ms)":  kvWrite.ms,
      "SQL write 100 items (ms)": sqlWrite.ms,
      "KV read 100 items (ms)":   kvRead.ms,
      "SQL read 100 items (ms)":  sqlRead.ms,
    });
  },
} satisfies ExportedHandler<Env>;
