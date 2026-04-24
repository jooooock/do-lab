// scripts/lab-10.ts
// 运行: npx tsx scripts/lab-10.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 10: blockConcurrencyWhile 的吞吐量代价 ===\n");

  // 先跑一遍预热
  await fetch(`${BASE_URL}/lab10-normal`);

  console.log("Running 100 normal writes (coalesced, let gates do their job)...");
  const res1 = await fetch(`${BASE_URL}/lab10-normal`);
  const text1 = await res1.text();
  console.log("  " + text1);

  console.log("\nRunning 100 blocked writes (wrapped in blockConcurrencyWhile)...");
  const res2 = await fetch(`${BASE_URL}/lab10-blocked`);
  const text2 = await res2.text();
  console.log("  " + text2);

  // 解析出毫秒数
  const ms1 = parseInt(text1.match(/(\d+)ms/)?.[1] ?? "0");
  const ms2 = parseInt(text2.match(/(\d+)ms/)?.[1] ?? "0");

  console.log("\n=== 对比 ===");
  console.log(`正常 API:                ${ms1}ms  (${Math.round(100 * 1000 / Math.max(1, ms1))} req/s)`);
  console.log(`blockConcurrencyWhile:   ${ms2}ms  (${Math.round(100 * 1000 / Math.max(1, ms2))} req/s)`);
  if (ms1 > 0) {
    console.log(`慢了 ${(ms2 / ms1).toFixed(1)}x`);
  }

  console.log("\n=== 为什么？===");
  console.log("blockConcurrencyWhile 强制串行化所有请求（包括不相关的）。");
  console.log("当 callback 里有一点点工作（比如 5ms setTimeout），");
  console.log("吞吐量就被卡在 ~200 req/s。");
  console.log("\n正确姿势：只在 constructor 初始化时用 blockConcurrencyWhile，");
  console.log("请求处理走 Input Gate + SQL 同步 API 的天然保护。");
}

main().catch(console.error);

export {};
