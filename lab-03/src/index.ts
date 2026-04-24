import { DurableObject } from "cloudflare:workers";

/**
 * Lab 03 — await fetch() 打开 Input Gate，并发交错导致丢失更新
 *
 * 验证点：跨外部 I/O（fetch）的 await 会让 Input Gate 放行其他请求进来。
 *         3 个并发请求中途等外部 HTTP，互相看不见对方的写，
 *         最终 3 个都以同一个 "0" 为基数写出 "1"——丢失更新。
 *
 * 跑法：
 *   1. npm run dev
 *   2. npm test    （3 个并发 traceIncrementWithFetch，
 *                    按时间戳排序后看交错，再验证丢失更新现象）
 */
export class Counter extends DurableObject<Env> {
  async traceIncrementWithFetch(reqId: string): Promise<string[]> {
    const log: string[] = [];
    log.push(`[${reqId}] start ${Date.now()}`);

    const value: number = (await this.ctx.storage.get("count")) ?? 0;
    log.push(`[${reqId}] read=${value} ${Date.now()}`);

    // 🔴 关键：await 一个外部慢接口——Input Gate 被打开
    log.push(`[${reqId}] before fetch ${Date.now()}`);
    try {
      await fetch("https://httpbin.org/delay/1");
    } catch {
      /* 网络问题忽略，不影响教学现象 */
    }
    log.push(`[${reqId}] after fetch ${Date.now()}`);

    await this.ctx.storage.put("count", value + 1);
    log.push(`[${reqId}] wrote=${value + 1} ${Date.now()}`);

    log.push(`[${reqId}] end ${Date.now()}`);
    return log;
  }

  async clearTrace(): Promise<void> {
    await this.ctx.storage.put("count", 0);
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/trace-with-fetch") {
      return new Response("Try /trace-with-fetch", { status: 404 });
    }

    const stub = env.COUNTER.getByName("lab03");
    await stub.clearTrace();

    const results = await Promise.all(
      [1, 2, 3].map((i) => stub.traceIncrementWithFetch(`req${i}`)),
    );
    return new Response(results.flat().join("\n"));
  },
} satisfies ExportedHandler<Env>;
