// scripts/lab-08.ts
// 运行: npx tsx scripts/lab-08.ts
// 或 URL=https://your-worker.workers.dev npx tsx scripts/lab-08.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 8: KV API vs SQL API 性能对比 ===\n");
  console.log("每轮各写/读 100 条数据\n");

  const rounds = 3;
  const results: Record<string, number[]> = {
    "KV write": [],
    "SQL write": [],
    "KV read": [],
    "SQL read": [],
  };

  for (let r = 0; r < rounds; r++) {
    console.log(`Round ${r + 1}/${rounds}...`);
    const res = await fetch(`${BASE_URL}/lab8`);
    const data = await res.json() as any;
    results["KV write"].push(data["KV write 100 items (ms)"]);
    results["SQL write"].push(data["SQL write 100 items (ms)"]);
    results["KV read"].push(data["KV read 100 items (ms)"]);
    results["SQL read"].push(data["SQL read 100 items (ms)"]);
  }

  const avg = (arr: number[]) => Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);

  console.log("\n=== 结果 (平均耗时) ===");
  console.log(`KV 写 100 条:  ${avg(results["KV write"])}ms`);
  console.log(`SQL 写 100 条: ${avg(results["SQL write"])}ms  ← 快 ${(avg(results["KV write"]) / Math.max(1, avg(results["SQL write"]))).toFixed(1)} 倍`);
  console.log(`KV 读 100 条:  ${avg(results["KV read"])}ms`);
  console.log(`SQL 读 100 条: ${avg(results["SQL read"])}ms  ← 快 ${(avg(results["KV read"]) / Math.max(1, avg(results["SQL read"]))).toFixed(1)} 倍`);

  console.log("\n=== 为什么 SQL 快这么多？===");
  console.log("1. SQL 是同步的，没有 Promise 开销");
  console.log("2. 连续的 SQL 写被 write coalescing 合并为一个事务，只付一次 follower 复制延迟");
  console.log("3. KV 的每个 await put 都是独立的 output gate 等待");
}

main().catch(console.error);

export {};
