// scripts/lab-05.ts
// 运行: npx tsx scripts/lab-05.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 5: Write Coalescing 的原子性 ===\n");

  // 1. 初始化账户
  console.log("步骤 1: 初始化 (alice=100, bob=100)");
  let res = await fetch(`${BASE_URL}/lab5-setup`);
  console.log("  结果:", await res.json());

  // 2. 触发中间抛错（无 await）
  console.log("\n步骤 2: 转账 50，中途抛错（中间无 await，触发 coalescing）");
  res = await fetch(`${BASE_URL}/lab5-transfer-error`);
  const r1 = await res.json() as any;
  console.log("  结果:", r1);

  if (r1.balances.alice === 100 && r1.balances.bob === 100) {
    console.log("  ✅ 前一个 UPDATE 被回滚，账户状态一致（证明 coalescing 生效）");
  } else {
    console.log("  ❌ 账户状态不一致！");
  }

  // 3. 重置
  await fetch(`${BASE_URL}/lab5-setup`);

  // 4. 触发中间抛错（有 await 破坏 coalescing）
  console.log("\n步骤 3: 转账 50，中途有 await 再抛错（破坏 coalescing）");
  res = await fetch(`${BASE_URL}/lab5-transfer-await`);
  const r2 = await res.json() as any;
  console.log("  结果:", r2);

  if (r2.balances.alice === 50 && r2.balances.bob === 100) {
    console.log("  ⚠️ alice 被扣了 50 但 bob 没收到 —— 钱凭空消失！");
    console.log("     这证明一旦有 await，第一个 UPDATE 独立提交，后面的错误无法回滚。");
  }

  console.log("\n=== 结论 ===");
  console.log("连续的同步 SQL 写是原子的（write coalescing）。");
  console.log("一旦中间插入 await，coalescing 被打破，失去原子保证。");
}

main().catch(console.error);

export {};
