// scripts/lab-04.ts
// 运行: npx tsx scripts/lab-04.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";
const NAME = "lab4";
const TOTAL = 1000;
const CONCURRENCY = 100;

async function pool<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  const executing: Promise<void>[] = [];
  for (const item of items) {
    const p = fn(item).then(() => {
      executing.splice(executing.indexOf(p), 1);
    });
    executing.push(p);
    if (executing.length >= limit) await Promise.race(executing);
  }
  await Promise.all(executing);
}

async function main() {
  console.log("=== 实验 4: 同步 SQL API 压测 ===\n");

  await fetch(`${BASE_URL}/sql-reset/${NAME}`);

  const start = Date.now();
  await pool(Array.from({ length: TOTAL }, (_, i) => i), CONCURRENCY, async () => {
    await fetch(`${BASE_URL}/sql-increment/${NAME}`);
  });
  const elapsed = Date.now() - start;

  const finalRes = await fetch(`${BASE_URL}/sql-get/${NAME}`);
  const finalValue = parseInt(await finalRes.text());

  console.log(`并发 ${CONCURRENCY}，总共 ${TOTAL} 个 sql-increment 请求`);
  console.log(`耗时: ${elapsed}ms (${Math.round(TOTAL * 1000 / elapsed)} req/s)`);
  console.log(`最终值: ${finalValue}`);

  if (finalValue === TOTAL) {
    console.log(`\n✅ 原子性验证通过：SQL API 同步执行，完全无竞态`);
  } else {
    console.log(`\n❌ 丢失了 ${TOTAL - finalValue} 次更新`);
  }
}

main().catch(console.error);

export {};
