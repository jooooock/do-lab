// Lab 06 — Output Gate 复制延迟测量
//
// 在生产环境（部署后）才能看到真实的 follower 复制延迟。
// 本地 dev 没有跨机复制，写读延迟差别很小。

const BASE_URL = process.env.URL ?? "http://localhost:8787";
const ROUNDS = 20;

async function measure(endpoint: string): Promise<number> {
  const start = Date.now();
  await fetch(`${BASE_URL}${endpoint}`);
  return Date.now() - start;
}

async function main() {
  console.log("=== Lab 06: 测量 Output Gate 的复制延迟 ===\n");
  console.log(`Running ${ROUNDS} rounds each...\n`);

  // 预热
  await measure("/write");
  await measure("/read");

  const writeTimes: number[] = [];
  for (let i = 0; i < ROUNDS; i++) writeTimes.push(await measure("/write"));

  const readTimes: number[] = [];
  for (let i = 0; i < ROUNDS; i++) readTimes.push(await measure("/read"));

  const avg = (arr: number[]) => Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
  const median = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };

  console.log(`写请求 (/write):  avg=${avg(writeTimes)}ms  median=${median(writeTimes)}ms`);
  console.log(`读请求 (/read):   avg=${avg(readTimes)}ms  median=${median(readTimes)}ms`);

  const diff = avg(writeTimes) - avg(readTimes);
  console.log(`\n写 vs 读差值: ~${diff}ms`);
  console.log("这差值主要来自 Output Gate 等 Storage Relay Service 把变更复制到 quorum 个 follower。");

  if (BASE_URL.includes("localhost")) {
    console.log(`\n⚠️ 本地运行（wrangler dev）看不到真实的 follower 复制延迟。`);
    console.log(`   运行 'npx wrangler deploy' 部署后，用 URL=https://... npm test 再跑一次。`);
  }
}

main().catch(console.error);

export {};
