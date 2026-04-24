import { DurableObject } from "cloudflare:workers";

/**
 * Lab 01 — 分布式原子计数器
 *
 * 验证点：DO 的单线程语义 + Input Gate 让 "读-改-写" 天然原子，
 *         不需要任何锁就能正确处理高并发 increment。
 *
 * 跑法：
 *   1. npm run dev            （启动 worker）
 *   2. npm test              （5000 并发 increment，最终值应精确等于 5000）
 */
export class Counter extends DurableObject<Env> {
  async increment(): Promise<number> {
    let value: number = (await this.ctx.storage.get("count")) ?? 0;
    await this.ctx.storage.put("count", ++value);
    return value;
  }

  async getValue(): Promise<number> {
    return (await this.ctx.storage.get("count")) ?? 0;
  }

  async reset(): Promise<void> {
    await this.ctx.storage.put("count", 0);
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const [, route, name] = url.pathname.split("/");
    if (!name) {
      return new Response("Try /increment/NAME, /get/NAME, /reset/NAME", { status: 404 });
    }
    const stub = env.COUNTER.getByName(name);

    if (route === "increment") return new Response(`${name}: ${await stub.increment()}`);
    if (route === "get")       return new Response(`${name}: ${await stub.getValue()}`);
    if (route === "reset")     { await stub.reset(); return new Response(`${name}: reset`); }

    return new Response("Try /increment/NAME, /get/NAME, /reset/NAME", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
