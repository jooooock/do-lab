// scripts/lab-03.ts
// 运行: npx tsx scripts/lab-03.ts

const BASE_URL = process.env.URL ?? "http://localhost:8787";

async function main() {
  console.log("=== 实验 3: 观察 fetch() 打开 Input Gate ===\n");
  console.log("(每个请求中间会 await 一个外部慢接口，持续 1 秒)\n");

  const start = Date.now();
  const res = await fetch(`${BASE_URL}/lab3`);
  const text = await res.text();
  const elapsed = Date.now() - start;

  console.log("执行轨迹：");
  console.log(text);
  console.log(`\n总耗时: ${elapsed}ms`);

  // 解析：检测是否在 req1 的 fetch 期间 req2 进来了
  const lines = text.split("\n");
  const events: Array<{ req: string; event: string; ts: number }> = [];
  for (const line of lines) {
    const m = line.match(/\[(req\d+)\] (start|read=\d+|before fetch|after fetch|wrote=\d+) (\d+)/);
    if (m) {
      events.push({ req: m[1], event: m[2], ts: parseInt(m[3]) });
    }
  }

  // 检测：req1 的 "before fetch" 到 "after fetch" 之间，是否有其他请求的 start/read
  const req1BeforeFetch = events.find(e => e.req === "req1" && e.event === "before fetch");
  const req1AfterFetch = events.find(e => e.req === "req1" && e.event === "after fetch");

  if (req1BeforeFetch && req1AfterFetch) {
    const interleaved = events.filter(
      e => e.req !== "req1" &&
        e.ts > req1BeforeFetch.ts &&
        e.ts < req1AfterFetch.ts &&
        (e.event === "start" || e.event.startsWith("read"))
    );

    console.log("\n=== 交错检测 ===");
    if (interleaved.length > 0) {
      console.log(`⚠️ 在 req1 的 fetch 期间，以下事件发生了（证明 gate 打开了）：`);
      for (const e of interleaved) {
        console.log(`   [${e.req}] ${e.event}`);
      }
    }

    // 检测丢失更新
    const writes = events.filter(e => e.event.startsWith("wrote=")).map(e => ({
      req: e.req,
      value: parseInt(e.event.split("=")[1]),
    }));
    const uniqueWrittenValues = new Set(writes.map(w => w.value));

    console.log(`\n=== 丢失更新检测 ===`);
    console.log(`3 个请求分别写入了:`, writes.map(w => `${w.req}→${w.value}`).join(", "));
    if (uniqueWrittenValues.size < writes.length) {
      console.log(`❌ 多个请求写入了相同值，说明发生了丢失更新（期望 1/2/3，实际只有 ${[...uniqueWrittenValues].join(", ")}）`);
    } else {
      console.log(`✅ 没有丢失更新`);
    }
  }
}

main().catch(console.error);

export {};
