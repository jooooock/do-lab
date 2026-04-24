// scripts/lab-02.ts
// 运行: npx tsx scripts/lab-02.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 2: 观察 Input Gate 是否阻止请求交错 ===\n");

  const res = await fetch(`${BASE_URL}/lab2`);
  const text = await res.text();

  console.log("执行轨迹（按收集顺序）：");
  console.log(text);

  // 解析出每个请求的 start/end 时间，判断是否交错
  const lines = text.split("\n");
  const reqTimes: Record<string, { start?: number; end?: number }> = {};

  for (const line of lines) {
    const m = line.match(/\[(req\d+)\] (start|end) (\d+)/);
    if (m) {
      const [, reqId, event, ts] = m;
      reqTimes[reqId] ??= {};
      if (event === "start") reqTimes[reqId].start = parseInt(ts);
      if (event === "end") reqTimes[reqId].end = parseInt(ts);
    }
  }

  // 按 start 时间排序
  const sorted = Object.entries(reqTimes)
    .filter(([, t]) => t.start && t.end)
    .sort((a, b) => a[1].start! - b[1].start!);

  console.log("\n=== 交错检测 ===");
  let interleaved = false;
  for (let i = 0; i < sorted.length - 1; i++) {
    const [currId, curr] = sorted[i];
    const [nextId, next] = sorted[i + 1];
    if (next.start! < curr.end!) {
      console.log(`❌ ${currId} 和 ${nextId} 交错了！${currId} 在 ${curr.end} 结束，${nextId} 在 ${next.start} 开始`);
      interleaved = true;
    }
  }

  if (!interleaved) {
    console.log("✅ 没有任何请求交错。Input Gate 工作正常：每个请求完整执行完才开始下一个。");
  }
}

main().catch(console.error);

export {};
