// scripts/lab-09b.ts
// 运行: npx tsx scripts/lab-09b.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 9b: 正确的订单处理 ===\n");
  console.log("场景：同样的 3 个并发请求，但使用了同步代码段提前标记 processing\n");

  const res = await fetch(`${BASE_URL}/lab9-correct`);
  const data = await res.json() as any;

  console.log("3 个并发请求的返回:", data.results);
  console.log("订单状态:", data.status);

  console.log("\n=== 分析 ===");
  const paidCount = data.results.filter((r: string) => r === "paid").length;
  const skippedCount = data.results.filter((r: string) => r === "already processed").length;

  console.log(`${paidCount} 个请求执行支付, ${skippedCount} 个请求被跳过`);

  if (data.status.charge_count === 1 && paidCount === 1 && skippedCount === 2) {
    console.log("\n✅ 完美：只扣了 1 次款，其他 2 个请求识别出订单已在处理中");
    console.log("\n原因：");
    console.log("1. 第 1 个请求进入后，SELECT 到 UPDATE 之间没有 await，是原子的");
    console.log("2. UPDATE 完成后，status='processing' 已经写入 SQLite");
    console.log("3. await fetch 让 Input Gate 打开");
    console.log("4. 第 2/3 个请求进来，SELECT 读到 'processing'，直接 return");
  } else {
    console.log(`❌ 意外：扣款 ${data.status.charge_count} 次`);
  }

  console.log("\n=== 核心原理 ===");
  console.log("不需要 CAS 的 AND 子句，不需要回读确认。");
  console.log("DO 单线程 + 同步 SQL 已经保证了：");
  console.log("  'SELECT → IF pending → UPDATE processing' 是不可打断的原子操作。");
}

main().catch(console.error);

export {};
