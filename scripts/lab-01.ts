// scripts/lab-01.ts
// 运行: npx tsx scripts/lab-01.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";
const COUNTER_NAME = "lab1-atomic";
const TOTAL_REQUESTS = 5000;
const CONCURRENCY = 200;

/** 用 Promise pool 控制并发度 */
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
    if (executing.length >= limit) {
      await Promise.race(executing);
    }
  }
  await Promise.all(executing);
}

async function main() {
  console.log("=== 重置计数器 ===");
  const resetRes = await fetch(`${BASE_URL}/reset/${COUNTER_NAME}`);
  console.log(await resetRes.text());

  console.log(`\n=== 并发发送 ${TOTAL_REQUESTS} 个 increment 请求（并发度 ${CONCURRENCY}）===`);
  const start = Date.now();

  const tasks = Array.from({ length: TOTAL_REQUESTS }, (_, i) => i);
  await pool(tasks, CONCURRENCY, async () => {
    await fetch(`${BASE_URL}/increment/${COUNTER_NAME}`);
  });

  console.log(`Done in ${Date.now() - start}ms`);

  console.log("\n=== 最终值 ===");
  const finalRes = await fetch(`${BASE_URL}/get/${COUNTER_NAME}`);
  const finalText = await finalRes.text();
  console.log(finalText);

  // 自动验证
  const match = finalText.match(/(\d+)$/);
  if (match && parseInt(match[1]) === TOTAL_REQUESTS) {
    console.log(`\n✅ 原子性验证通过：期望 ${TOTAL_REQUESTS}, 实际 ${match[1]}`);
  } else {
    console.log(`\n❌ 验证失败：期望 ${TOTAL_REQUESTS}, 实际 ${match?.[1] ?? "unknown"}`);
  }
}

main().catch(console.error);

export {};
