// Lab 09 — 错误 / 正确 两种订单处理的对照
//
// 同一 worker 提供 /buggy 和 /correct 两个端点，各自模拟 3 并发支付请求。
// 运行后你会看到：
//   ❌ /buggy   → 同一订单被扣 3 次款（跨 fetch 的状态检查不原子）
//   ✅ /correct → 只扣 1 次，另外 2 个识别到 'processing' 直接 return

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function runBuggy() {
  console.log("=== Lab 09a: 错误版（processOrderBuggy）===");
  console.log("场景：用户重复点击支付按钮（3 并发）\n");

  const data = (await (await fetch(`${BASE_URL}/buggy`)).json()) as any;
  console.log("3 个并发返回:", data.results);
  console.log("订单状态:", data.status);

  if (data.status.charge_count > 1) {
    console.log(`\n❌ 灾难：订单被扣了 ${data.status.charge_count} 次款`);
    console.log("   原因：3 个请求都读到 status='pending'（第 1 个正在 await fetch），");
    console.log("   各自调用支付接口，各自扣款。");
  } else {
    console.log("\n（没复现？本地 dev 太快，改用生产环境再跑。）");
  }
}

async function runCorrect() {
  console.log("\n\n=== Lab 09b: 正确版（processOrderCorrect）===");
  console.log("场景：同样的 3 个并发，但同步段内提前标记 processing\n");

  const data = (await (await fetch(`${BASE_URL}/correct`)).json()) as any;
  console.log("3 个并发返回:", data.results);
  console.log("订单状态:", data.status);

  const paid = data.results.filter((r: string) => r === "paid").length;
  const skipped = data.results.filter((r: string) => r === "already processed").length;

  if (data.status.charge_count === 1 && paid === 1 && skipped === 2) {
    console.log(`\n✅ 完美：只扣 1 次款；其他 ${skipped} 个请求识别出订单已在处理中`);
    console.log("\n核心原理：DO 单线程 + 同步 SQL 保证 'SELECT → IF pending → UPDATE'");
    console.log("是原子的，不需要 CAS 子句。");
  } else {
    console.log(`\n❌ 意外：扣款 ${data.status.charge_count} 次`);
  }
}

async function main() {
  await runBuggy();
  await runCorrect();
}

main().catch(console.error);

export {};
