// scripts/lab-07.ts
// 运行: npx tsx scripts/lab-07.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 7: 内存状态 vs 持久状态 ===\n");

  // 1. 多次累加
  console.log("步骤 1: 累加 3 次");
  const results1: any[] = [];
  for (let i = 0; i < 3; i++) {
    const res = await fetch(`${BASE_URL}/lab7-inc`);
    const data = await res.json();
    results1.push(data);
    console.log(`  第 ${i + 1} 次:`, data);
  }

  const beforeCrash = results1[2] as any;

  // 2. 主动触发崩溃
  console.log("\n步骤 2: 触发实例崩溃");
  await fetch(`${BASE_URL}/lab7-crash`);
  console.log("  已触发未捕获异常，DO 实例被重置");

  // 稍等一下确保重启完成
  await new Promise(r => setTimeout(r, 500));

  // 3. 重启后再访问
  console.log("\n步骤 3: 崩溃后再次累加");
  const res = await fetch(`${BASE_URL}/lab7-inc`);
  const afterCrash = await res.json() as any;
  console.log("  结果:", afterCrash);

  // 4. 分析
  console.log("\n=== 分析 ===");
  console.log(`崩溃前: inMemoryCount=${beforeCrash.inMemoryCount}, persistentCount=${beforeCrash.persistentCount}`);
  console.log(`崩溃后: inMemoryCount=${afterCrash.inMemoryCount}, persistentCount=${afterCrash.persistentCount}`);

  if (afterCrash.inMemoryCount < beforeCrash.inMemoryCount) {
    console.log(`\n✅ 内存计数被重置为 ${afterCrash.inMemoryCount}（预期现象，this.xxx 属性丢失）`);
  }
  if (afterCrash.persistentCount === beforeCrash.persistentCount + 1) {
    console.log(`✅ 持久计数保持连续（${beforeCrash.persistentCount} → ${afterCrash.persistentCount}），SQLite 数据完好`);
  }

  if (afterCrash.instanceStartedAt > beforeCrash.instanceStartedAt) {
    const ageDiff = afterCrash.instanceStartedAt - beforeCrash.instanceStartedAt;
    console.log(`✅ 实例启动时间变了（新老实例相差 ${ageDiff}ms），证明确实是新实例`);
  }

  console.log("\n=== 结论 ===");
  console.log("this.xxx 属性只能当缓存使用。");
  console.log("业务关键数据必须写入 SQLite，才能在对象重启后保留。");
}

main().catch(console.error);

export {};
