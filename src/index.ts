import { DurableObject } from 'cloudflare:workers';


export class Counter extends DurableObject<Env> {
  async increment(): Promise<number> {
    let value: number = (await this.ctx.storage.get("count")) ?? 0;
    await this.ctx.storage.put("count", ++value);
    return value
  }

  async getValue(): Promise<number> {
    return (await this.ctx.storage.get("count")) ?? 0;
  }

  async reset() {
    await this.ctx.storage.put("count", 0);
  }

  // 带时间戳的 increment
  async traceIncrement(reqId: string): Promise<string[]> {
    const log: string[] = []
    log.push(`[${reqId}] start ${Date.now()}`);

    let value: number = (await this.ctx.storage.get("count")) ?? 0;
    log.push(`[${reqId}] read=${value} ${Date.now()}`);

    await this.ctx.storage.put("count", value + 1);
    log.push(`[${reqId}] wrote=${value + 1} ${Date.now()}`);

    log.push(`[${reqId}] end ${Date.now()}`);

    return log
  }

  async traceIncrementWithFetch(reqId: string): Promise<string[]> {
    const log: string[] = []
    log.push(`[${reqId}] start ${Date.now()}`);

    let value: number = (await this.ctx.storage.get("count")) ?? 0;
    log.push(`[${reqId}] read=${value} ${Date.now()}`);

    // 🔴 关键：这里 await 一个外部 fetch（慢 HTTP 服务）
    // 用 httpbin 的 delay/1 接口，会阻塞 1 秒
    log.push(`[${reqId}] before fetch ${Date.now()}`);
    try {
      await fetch("https://httpbin.org/delay/3");
    } catch (e) {
      // 忽略错误
    }
    log.push(`[${reqId}] after fetch ${Date.now()}`);

    await this.ctx.storage.put("count", value + 1);
    log.push(`[${reqId}] wrote=${value + 1} ${Date.now()}`);

    log.push(`[${reqId}] end ${Date.now()}`);

    return log
  }

  async getTrace(): Promise<string[]> {
    return (await this.ctx.storage.get("trace")) ?? []
  }
  async appendTrace(lines: string[]): Promise<void> {
    const prev: string[] = (await this.ctx.storage.get("trace")) ?? [];
    await this.ctx.storage.put("trace", [...prev, ...lines]);
  }
  async clearTrace(): Promise<void> {
    await this.ctx.storage.delete("trace");
    await this.ctx.storage.put("count", 0);
  }
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/lab2") {
      const stub = env.COUNTER.getByName("lab2");
      await stub.clearTrace();

      // 同时发起 5 个并发请求
      const tasks = Array.from({ length: 5000 }, (_, i) => i);
      const results = await Promise.all(
        tasks.map(async (i) => stub.traceIncrement(`req${i}`))
      );

      // 把所有 trace 按时间排序后返回
      return new Response(results.flat().join("\n"));
    }

    if (url.pathname === "/lab3") {
      const stub = env.COUNTER.getByName("lab3");
      await stub.clearTrace();

      const results = await Promise.all(
        [1, 2, 3].map(async (i) => stub.traceIncrementWithFetch(`req${i}`))
      );
      return new Response(results.flat().join("\n"));
    }

    const name = url.pathname.split("/")[2] || "default"
    const stub = env.COUNTER.getByName(name);

    if (url.pathname.startsWith("/increment/")) {
      const v = await stub.increment()
      return new Response(`${name}: ${v}`);
    }
    if (url.pathname.startsWith("/reset/")) {
      await stub.reset()
      return new Response(`${name}: reset`);
    }
    if (url.pathname.startsWith("/get/")) {
      const v = await stub.getValue()
      return new Response(`${name}: ${v}`);
    }

    return new Response("Try /increment/NAME, /get/NAME, /reset/NAME", { status: 404 })
  }
} satisfies ExportedHandler<Env>;
