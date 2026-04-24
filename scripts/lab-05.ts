// scripts/lab-05.ts
// 运行: npx tsx scripts/lab-05.ts
//
// ⚠️ 纠正版：README 原版宣称"连续同步 SQL 写 + throw 会自动回滚"。
// 实测（本地 + 生产）都不成立。Cloudflare 官方文档 sqlite-storage-api 说：
//   "Automatic write coalescing ... In case of a machine failure,
//    either all of the writes will have been stored to disk or none..."
// coalescing 保证的是【机器崩溃时的 flush 原子性】，不是【JS throw 就回滚】。
// 要真正"抛错即回滚"，必须显式包进 ctx.storage.transactionSync()。

// const BASE_URL = process.env.URL ?? "http://localhost:8787";
const BASE_URL = process.env.URL ?? "https://do-lab.jooooock.workers.dev";
console.log(BASE_URL);

async function main() {
  console.log("=== 实验 5: 隐式 coalescing vs 显式 transactionSync ===\n");

  // 1. 初始化
  console.log("步骤 1: 初始化 (alice=100, bob=100)");
  let res = await fetch(`${BASE_URL}/lab5-setup`);
  console.log("  结果:", await res.json());

  // 2. 无 await + throw —— 常见误解：以为会自动回滚
  console.log("\n步骤 2: ❌ 无事务，连续同步 SQL + throw（误解：以为会自动回滚）");
  res = await fetch(`${BASE_URL}/lab5-transfer-error`);
  const r1 = await res.json() as any;
  console.log("  结果:", r1);
  if (r1.balances.alice === 50 && r1.balances.bob === 100) {
    console.log("  ⚠️ alice 被扣了 50，UPDATE 并没有因为 throw 而回滚。");
    console.log("     coalescing 的原子性 ≠ 异常回滚。");
  }

  // 3. 有 await + throw —— 结果应与步骤 2 相同，说明"有没有 await"不改变 rollback 行为
  console.log("\n步骤 3: ❌ 中间插入 await 再 throw（结果应与步骤 2 相同）");
  res = await fetch(`${BASE_URL}/lab5-transfer-await`);
  const r2 = await res.json() as any;
  console.log("  结果:", r2);
  if (r2.balances.alice === 50) {
    console.log('  ⚠️ 同样不回滚。说明关键不在"有没有 await"，而在"有没有事务"。');
  }

  // 4. transactionSync —— 真正的显式事务
  console.log("\n步骤 4: ✅ 用 ctx.storage.transactionSync() 包住 + throw（真事务 → 回滚）");
  res = await fetch(`${BASE_URL}/lab5-transfer-txn`);
  const r3 = await res.json() as any;
  console.log("  结果:", r3);
  if (r3.balances.alice === 100 && r3.balances.bob === 100) {
    console.log("  ✅ alice 的扣款被 SQLite ROLLBACK 撤销，账本恢复原状。");
  } else {
    console.log(`  ❌ 意外：alice=${r3.balances.alice}, bob=${r3.balances.bob}`);
  }

  console.log("\n=== 结论 ===");
  console.log("1. sql.exec 直接对 SQLite 下发语句，立即生效；throw 不会撤销已执行的语句。");
  console.log('2. Automatic write coalescing 的"原子性"只保证【崩溃时 flush 要么全成要么全败】，');
  console.log("   不提供 JS 层的 try/throw 回滚。");
  console.log("3. 想要抛错自动回滚，必须显式 ctx.storage.transactionSync(() => { ... })。");
  console.log("   注意该 callback 必须是同步的，不能内含 await。");
}

main().catch(console.error);

export {};
