// scripts/lab-11.ts
// 运行: npx tsx scripts/lab-11.ts
// 或 URL=https://your-worker.workers.dev npx tsx scripts/lab-11.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";
const TOTAL_REQUESTS = 2000;
const CONCURRENCY = 200;

async function pool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  const executing: Promise<void>[] = [];
  for (let i = 0; i < items.length; i++) {
    const idx = i;
    const p = fn(items[idx]).then(r => { results[idx] = r; });
    const wrapped = p.then(() => {
      executing.splice(executing.indexOf(wrapped), 1);
    });
    executing.push(wrapped);
    if (executing.length >= limit) await Promise.race(executing);
  }
  await Promise.all(executing);
  return results;
}

async function bench(endpoint: string, label: string): Promise<number> {
  // 预热
  await fetch(`${BASE_URL}${endpoint}`);

  const start = Date.now();
  const latencies: number[] = [];

  await pool(Array.from({ length: TOTAL_REQUESTS }, (_, i) => i), CONCURRENCY, async () => {
    const t = Date.now();
    try {
      await fetch(`${BASE_URL}${endpoint}`);
    } catch { /* ignore */ }
    latencies.push(Date.now() - t);
  });

  const elapsed = Date.now() - start;
  const sorted = latencies.sort((a, b) => a - b);
  const p = (pct: number) => sorted[Math.floor(sorted.length * pct / 100)];

  console.log(`\n${label}:`);
  console.log(`  总耗时: ${elapsed}ms`);
  console.log(`  吞吐量: ${Math.round(TOTAL_REQUESTS * 1000 / elapsed)} req/s`);
  console.log(`  延迟 p50=${p(50)}ms  p95=${p(95)}ms  p99=${p(99)}ms`);

  return Math.round(TOTAL_REQUESTS * 1000 / elapsed);
}

async function main() {
  console.log("=== 实验 11: 单 DO vs 分片 DO 的吞吐量对比 ===");
  console.log(`配置: 总请求 ${TOTAL_REQUESTS}, 并发度 ${CONCURRENCY}`);

  const singleQps = await bench("/lab11-single", "单个 DO（所有请求打到 'lab11'）");
  const shardedQps = await bench("/lab11-sharded", "50 个分片 DO（随机路由）");

  console.log(`\n=== 对比 ===`);
  console.log(`分片方案吞吐量是单 DO 的 ${(shardedQps / Math.max(1, singleQps)).toFixed(1)} 倍`);

  if (BASE_URL.includes("localhost")) {
    console.log("\n⚠️ 本地 dev 没有真实的网络/负载特性，差异可能不明显。");
    console.log("   部署到生产后再跑会看到数量级差异:");
    console.log("   URL=https://your-worker.workers.dev npx tsx scripts/lab-11.ts");
  }

  console.log("\n=== 核心原则 ===");
  console.log("DO 是 scale OUT（横向），不是 scale UP（纵向）。");
  console.log("单个 DO 的吞吐上限约 500-1000 req/s，想更高就必须分片。");
}

main().catch(console.error);

export {};
