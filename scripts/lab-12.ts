// scripts/lab-12.ts
// 运行: npx tsx scripts/lab-12.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function transferAndShow(label: string) {
  const res = await fetch(`${BASE_URL}/lab12-transfer`);
  const data = await res.json() as any;
  console.log(`${label}: result=${data.result}, alice=${data.alice}, bob=${data.bob}`);
  return data;
}

async function main() {
  console.log("=== 实验 12: Saga 模式实现跨 DO 转账 ===\n");
  console.log("场景：alice 每次转 200 给 bob\n");

  const t1 = await transferAndShow("转账 1");
  const t2 = await transferAndShow("转账 2");
  const t3 = await transferAndShow("转账 3");

  console.log("\n=== 资金守恒检测 ===");
  const totalMoney = t3.alice + t3.bob;
  const expectedInitial = 1000 + 1000; // alice + bob 的初始余额

  if (totalMoney === expectedInitial) {
    console.log(`✅ 资金守恒：总额 ${totalMoney} == 初始 ${expectedInitial}`);
    console.log('   即使跨 DO，每笔转账都保证了"要么都成功、要么都回滚"');
  } else {
    console.log(`❌ 资金不守恒：总额 ${totalMoney} != 初始 ${expectedInitial}`);
  }

  console.log("\n=== Saga 的关键设计 ===");
  console.log("1. tentativeDebit：先扣款，标记为 'tentative'，幂等（同 txId 只执行一次）");
  console.log("2. credit：入账到对方，写 'committed' 状态，幂等");
  console.log("3. commitDebit：最后确认扣款，把状态从 tentative 改为 committed");
  console.log("4. rollbackDebit：任何步骤失败，回滚扣款");
  console.log("\n每个子操作在各自 DO 内是原子的（单线程 + write coalescing）。");
  console.log("幂等性保证了网络重试不会产生副作用。");
}

main().catch(console.error);

export {};
