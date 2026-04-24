// scripts/lab-06.ts
// 运行: URL=https://your-worker.workers.dev npx tsx scripts/lab-06.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";
const ROUNDS = 20;

async function measure(endpoint: string): Promise<number> {
  const start = Date.now();
  await fetch(`${BASE_URL}${endpoint}`);
  return Date.now() - start;
}

async function main() {
  console.log("=== 实验 6: 测量 Output Gate 的复制延迟 ===\n");
  console.log(`Running ${ROUNDS} rounds each...\n`);

  // 预热（避免冷启动影响）
  await measure("/lab6-write");
  await measure("/lab6-read");

  const writeTimes: number[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    writeTimes.push(await measure("/lab6-write"));
  }

  const readTimes: number[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    readTimes.push(await measure("/lab6-read"));
  }

  const avg = (arr: number[]) => Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
  const median = (arr: number[]) => {
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  console.log(`写请求 (/lab6-write):`);
  console.log(`  avg=${avg(writeTimes)}ms  median=${median(writeTimes)}ms`);
  console.log(`  samples: ${writeTimes.join(", ")}ms`);

  console.log(`\n读请求 (/lab6-read):`);
  console.log(`  avg=${avg(readTimes)}ms  median=${median(readTimes)}ms`);
  console.log(`  samples: ${readTimes.join(", ")}ms`);

  const diff = avg(writeTimes) - avg(readTimes);
  console.log(`\n写 vs 读的差值: ~${diff}ms`);
  console.log(`这个差值主要来自 Output Gate 等待 Storage Relay Service 把变更复制到 ≥3 个 follower 节点。`);

  if (BASE_URL.includes("localhost")) {
    console.log(`\n⚠️ 你在本地运行 (wrangler dev)，看不到真实的 follower 复制延迟。`);
    console.log(`   运行 'npx wrangler deploy' 部署到生产后，用 URL=https://your-worker.workers.dev 再跑一次。`);
  }
}

main().catch(console.error);

export {};
