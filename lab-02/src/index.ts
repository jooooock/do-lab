import { DurableObject } from "cloudflare:workers";

/**
 * Lab 02 — Input Gate 关闭期间请求不交错
 *
 * 验证点：storage 的 await（get/put）会保持 Input Gate 关闭，
 *         并发请求在 DO 内部被串行化执行，不会相互打断。
 *
 * 跑法：
 *   1. npm run dev
 *   2. npm test    （一次 /trace 触发 5000 并发 traceIncrement；
 *                    按时间戳排序后应看到请求一个接一个执行）
 */
export class Counter extends DurableObject<Env> {
  // 并发压进来的每个请求会调用这个方法，方法里打 4 个时间戳
  async traceIncrement(reqId: string): Promise<string[]> {
    const log: string[] = [];
    log.push(`[${reqId}] start ${Date.now()}`);

    const value: number = (await this.ctx.storage.get("count")) ?? 0;
    log.push(`[${reqId}] read=${value} ${Date.now()}`);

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
    if (url.pathname !== "/trace") {
      return new Response("Try /trace", { status: 404 });
    }

    const stub = env.COUNTER.getByName("lab02");
    await stub.clearTrace();

    const tasks = Array.from({ length: 5000 }, (_, i) => i);
    const results = await Promise.all(
      tasks.map((i) => stub.traceIncrement(`req${i}`)),
    );
    return new Response(results.flat().join("\n"));
  },
} satisfies ExportedHandler<Env>;
