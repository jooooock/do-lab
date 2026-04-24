// scripts/lab-02.ts
// 运行: npx tsx scripts/lab-02.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 2: 观察 Input Gate 是否阻止请求交错 ===\n");

  const res = await fetch(`${BASE_URL}/lab2`);
  const text = await res.text();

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

  // 按 start 时间稳定排序（ms 精度下同 tick 内会并列，保持 DO 返回的请求顺序）
  const sorted = Object.entries(reqTimes)
    .filter(([, t]) => t.start !== undefined && t.end !== undefined)
    .sort((a, b) => a[1].start! - b[1].start!);

  // DO handler 把 5000 个请求的日志按 req0..req4999 顺序拼接，看不到交错；
  // 按 start 时间戳排序并只打印前 N 个区间，直观展示"一个接一个"的现象。
  const SHOW = 30;
  const t0 = sorted[0]?.[1].start ?? 0;
  console.log(`执行轨迹（按时间戳排序，共 ${sorted.length} 个请求，显示前 ${SHOW} 个）：`);
  for (const [reqId, t] of sorted.slice(0, SHOW)) {
    const s = t.start! - t0;
    const e = t.end! - t0;
    console.log(`  ${reqId.padEnd(8)} +${String(s).padStart(5)}ms → +${String(e).padStart(5)}ms  (持续 ${e - s}ms)`);
  }
  console.log();

  console.log("=== 交错检测 ===");
  let interleaveCount = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const [currId, curr] = sorted[i];
    const [nextId, next] = sorted[i + 1];
    // 严格 < 才算真交错：同 ms 的相邻请求只是时间戳精度不够，不做误报
    if (next.start! < curr.end!) {
      if (interleaveCount < 5) {
        console.log(`❌ ${currId} 和 ${nextId} 交错了！${currId} 在 ${curr.end} 结束，${nextId} 在 ${next.start} 开始`);
      }
      interleaveCount++;
    }
  }

  if (interleaveCount === 0) {
    console.log("✅ 没有任何请求交错。Input Gate 工作正常：每个请求完整执行完才开始下一个。");
  } else {
    console.log(`\n共 ${interleaveCount} 对请求交错（只显示前 5 条）。`);
  }
}

main().catch(console.error);

export {};
