// scripts/lab-09a.ts
// 运行: npx tsx scripts/lab-09a.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 9a: 错误的订单处理 ===\n");
  console.log("场景：用户重复点击支付按钮（模拟 3 个并发的 processOrder 请求）\n");

  const res = await fetch(`${BASE_URL}/lab9-buggy`);
  const data = await res.json() as any;

  console.log("3 个并发请求的返回:", data.results);
  console.log("订单状态:", data.status);

  console.log("\n=== 分析 ===");
  if (data.status.charge_count > 1) {
    console.log(`❌ 灾难：同一个订单被扣了 ${data.status.charge_count} 次款！`);
    console.log("\n原因：");
    console.log("1. 3 个请求几乎同时到达");
    console.log("2. 第 1 个读到 status='pending'，开始 await fetch");
    console.log("3. Input Gate 打开，第 2/3 个请求也读到 'pending'（第 1 个还没 UPDATE）");
    console.log("4. 3 个都去调用支付接口，各自扣一次款");
  } else {
    console.log("(这次没复现？可能是本地 dev server 太快，请改用生产环境)");
  }
}

main().catch(console.error);

export {};
