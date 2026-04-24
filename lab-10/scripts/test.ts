// Lab 10 — blockConcurrencyWhile 的吞吐量代价

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== Lab 10: blockConcurrencyWhile 的吞吐量代价 ===\n");

  // 预热
  await fetch(`${BASE_URL}/normal`);

  console.log("Running 100 normal writes (coalesced, let gates do their job)...");
  const text1 = await (await fetch(`${BASE_URL}/normal`)).text();
  console.log("  " + text1);

  console.log("\nRunning 100 blocked writes (wrapped in blockConcurrencyWhile)...");
  const text2 = await (await fetch(`${BASE_URL}/blocked`)).text();
  console.log("  " + text2);

  const ms1 = parseInt(text1.match(/(\d+)ms/)?.[1] ?? "0");
  const ms2 = parseInt(text2.match(/(\d+)ms/)?.[1] ?? "0");

  console.log("\n=== 对比 ===");
  console.log(`正常 API:              ${ms1}ms  (${Math.round((100 * 1000) / Math.max(1, ms1))} req/s)`);
  console.log(`blockConcurrencyWhile: ${ms2}ms  (${Math.round((100 * 1000) / Math.max(1, ms2))} req/s)`);
  if (ms1 > 0) console.log(`慢了 ${(ms2 / ms1).toFixed(1)}x`);

  console.log("\n=== 为什么？===");
  console.log("blockConcurrencyWhile 强制串行化所有请求（包括不相关的）。");
  console.log("callback 里哪怕只有 5ms 工作，吞吐量就会被卡在 ~200 req/s。");
  console.log("\n正确姿势：只在 constructor 初始化时用 blockConcurrencyWhile，");
  console.log("请求处理走 Input Gate + SQL 同步 API 的天然保护。");
}

main().catch(console.error);

export {};
