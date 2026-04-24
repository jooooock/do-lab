import { DurableObject } from 'cloudflare:workers';


export class Counter extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS counter (id INTEGER PRIMARY KEY, value INTEGER)
      `);
      this.ctx.storage.sql.exec(
        `INSERT OR IGNORE INTO counter (id, value) VALUES (1, 0)`
      );
    });
  }

  // ===== Lab 1-3: KV-based counter + trace =====
  async increment(): Promise<number> {
    let value: number = (await this.ctx.storage.get("count")) ?? 0;
    await this.ctx.storage.put("count", ++value);
    return value
  }

  async getValue(): Promise<number> {
    return (await this.ctx.storage.get("count")) ?? 0;
  }

  async reset() {
    await this.ctx.storage.put("count", 0);
  }

  // 带时间戳的 increment
  async traceIncrement(reqId: string): Promise<string[]> {
    const log: string[] = []
    log.push(`[${reqId}] start ${Date.now()}`);

    let value: number = (await this.ctx.storage.get("count")) ?? 0;
    log.push(`[${reqId}] read=${value} ${Date.now()}`);

    await this.ctx.storage.put("count", value + 1);
    log.push(`[${reqId}] wrote=${value + 1} ${Date.now()}`);

    log.push(`[${reqId}] end ${Date.now()}`);

    return log
  }

  async traceIncrementWithFetch(reqId: string): Promise<string[]> {
    const log: string[] = []
    log.push(`[${reqId}] start ${Date.now()}`);

    let value: number = (await this.ctx.storage.get("count")) ?? 0;
    log.push(`[${reqId}] read=${value} ${Date.now()}`);

    // 🔴 关键：这里 await 一个外部 fetch（慢 HTTP 服务）
    // 用 httpbin 的 delay/1 接口，会阻塞 1 秒
    log.push(`[${reqId}] before fetch ${Date.now()}`);
    try {
      await fetch("https://httpbin.org/delay/1");
    } catch (e) {
      // 忽略错误
    }
    log.push(`[${reqId}] after fetch ${Date.now()}`);

    await this.ctx.storage.put("count", value + 1);
    log.push(`[${reqId}] wrote=${value + 1} ${Date.now()}`);

    log.push(`[${reqId}] end ${Date.now()}`);

    return log
  }

  async getTrace(): Promise<string[]> {
    return (await this.ctx.storage.get("trace")) ?? []
  }
  async appendTrace(lines: string[]): Promise<void> {
    const prev: string[] = (await this.ctx.storage.get("trace")) ?? [];
    await this.ctx.storage.put("trace", [...prev, ...lines]);
  }
  async clearTrace(): Promise<void> {
    await this.ctx.storage.delete("trace");
    await this.ctx.storage.put("count", 0);
  }

  // ===== Lab 4: 同步 SQL API =====
  async sqlIncrement(): Promise<number> {
    // 注意：完全同步，没有 await
    const row = this.ctx.storage.sql
      .exec<{ value: number }>("SELECT value FROM counter WHERE id = 1")
      .one();
    const next = row.value + 1;
    this.ctx.storage.sql.exec(
      "UPDATE counter SET value = ? WHERE id = 1", next
    );
    return next;
  }

  async sqlGet(): Promise<number> {
    return this.ctx.storage.sql
      .exec<{ value: number }>("SELECT value FROM counter WHERE id = 1")
      .one().value;
  }

  async sqlReset(): Promise<void> {
    this.ctx.storage.sql.exec("UPDATE counter SET value = 0 WHERE id = 1");
  }

  // ===== Lab 5: Write Coalescing 原子性 =====
  async setupBank(): Promise<void> {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, balance INTEGER)
    `);
    this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO accounts VALUES ('alice', 100)`);
    this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO accounts VALUES ('bob', 100)`);
  }

  async getBalances(): Promise<Record<string, number>> {
    const rows = this.ctx.storage.sql
      .exec<{ id: string; balance: number }>("SELECT id, balance FROM accounts")
      .toArray();
    return Object.fromEntries(rows.map(r => [r.id, r.balance]));
  }

  // 同步代码段中途抛错，前面的写会被回滚吗？
  async transferWithError(amount: number): Promise<void> {
    this.ctx.storage.sql.exec(
      "UPDATE accounts SET balance = balance - ? WHERE id = 'alice'", amount
    );
    // 前面这行写完了，但还没 commit。现在抛错：
    throw new Error("Simulated failure!");
    // 下面这行永远不会执行
    this.ctx.storage.sql.exec(
      "UPDATE accounts SET balance = balance + ? WHERE id = 'bob'", amount
    );
  }

  // 对照：把两步拆开，中间用 await（破坏 coalescing 批量）
  async transferWithAwait(amount: number): Promise<void> {
    this.ctx.storage.sql.exec(
      "UPDATE accounts SET balance = balance - ? WHERE id = 'alice'", amount
    );
    await this.ctx.storage.get("some-random-key");
    throw new Error("Simulated failure after await!");
  }

  // ✅ 正确做法：transactionSync 显式事务，callback 抛错 → SQLite 真正 ROLLBACK
  // 文档原文：If callback() throws an exception, the transaction will be rolled back.
  async transferWithTxn(amount: number): Promise<void> {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        "UPDATE accounts SET balance = balance - ? WHERE id = 'alice'", amount
      );
      throw new Error("Simulated failure inside txn!");
      // 下面这行永远不会执行；即便执行了，抛错后整个 txn 也会回滚
      this.ctx.storage.sql.exec(
        "UPDATE accounts SET balance = balance + ? WHERE id = 'bob'", amount
      );
    });
  }

  // ===== Lab 6: Output Gate 延迟 =====
  async writeSomething(): Promise<string> {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO counter (id, value) VALUES (99, ?)",
      Date.now()
    );
    return "ok";
  }

  async readOnly(): Promise<string> {
    const row = this.ctx.storage.sql
      .exec<{ value: number }>("SELECT value FROM counter WHERE id = 99")
      .one();
    return `value: ${row.value}`;
  }
}

// ===== Lab 7: 内存状态 vs 持久状态 =====
export class LifecycleDemo extends DurableObject<Env> {
  // 💥 内存状态：休眠/崩溃后丢失
  inMemoryCount: number = 0;
  // 实例启动时间（每次实例化都是新的）
  instanceStartedAt: number = Date.now();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS persistent_count (id INTEGER PRIMARY KEY, value INTEGER)
      `);
      this.ctx.storage.sql.exec(
        `INSERT OR IGNORE INTO persistent_count (id, value) VALUES (1, 0)`
      );
    });
  }

  async incrementBoth(): Promise<{
    inMemoryCount: number;
    persistentCount: number;
    instanceStartedAt: number;
    instanceAgeSeconds: number;
  }> {
    this.inMemoryCount++;

    this.ctx.storage.sql.exec(
      "UPDATE persistent_count SET value = value + 1 WHERE id = 1"
    );
    const persistent = this.ctx.storage.sql
      .exec<{ value: number }>("SELECT value FROM persistent_count WHERE id = 1")
      .one().value;

    return {
      inMemoryCount: this.inMemoryCount,
      persistentCount: persistent,
      instanceStartedAt: this.instanceStartedAt,
      instanceAgeSeconds: Math.floor((Date.now() - this.instanceStartedAt) / 1000),
    };
  }

  // 手动触发实例"重启"：抛一个未捕获异常
  async crash(): Promise<void> {
    throw new Error("Intentional crash to reset instance");
  }
}

// ===== Lab 8: KV API vs SQL API 性能对比 =====
export class StoragePerfDemo extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS perf_items (
          key TEXT PRIMARY KEY,
          value TEXT
        )
      `);
    });
  }

  async benchKvWrite(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      await this.ctx.storage.put(`kv-item-${i}`, `value-${i}`);
    }
    return { ms: Date.now() - start };
  }

  async benchSqlWrite(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO perf_items (key, value) VALUES (?, ?)",
        `sql-item-${i}`, `value-${i}`
      );
    }
    return { ms: Date.now() - start };
  }

  async benchKvRead(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      await this.ctx.storage.get(`kv-item-${i}`);
    }
    return { ms: Date.now() - start };
  }

  async benchSqlRead(): Promise<{ ms: number }> {
    const start = Date.now();
    for (let i = 0; i < 100; i++) {
      this.ctx.storage.sql.exec(
        "SELECT value FROM perf_items WHERE key = ?", `sql-item-${i}`
      ).one();
    }
    return { ms: Date.now() - start };
  }
}

// ===== Lab 9/10/11: 订单处理 + blockConcurrencyWhile + 分片 =====
export class OrderProcessor extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS orders (
          id TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          charge_count INTEGER DEFAULT 0
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS payment_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id TEXT,
          timestamp INTEGER
        )
      `);
    });
  }

  async createOrder(orderId: string): Promise<void> {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO orders (id, status, charge_count) VALUES (?, 'pending', 0)",
      orderId
    );
    this.ctx.storage.sql.exec(
      "DELETE FROM payment_log WHERE order_id = ?", orderId
    );
  }

  // 🔴 错误版本：跨 fetch 检查 status
  async processOrderBuggy(orderId: string): Promise<string> {
    const order = this.ctx.storage.sql
      .exec<{ status: string }>("SELECT status FROM orders WHERE id = ?", orderId)
      .one();

    if (order.status !== "pending") return "already processed";

    // ⚠️ Input Gate 打开！模拟慢支付接口
    await fetch("https://httpbin.org/delay/1");

    this.ctx.storage.sql.exec(
      "UPDATE orders SET status = 'paid', charge_count = charge_count + 1 WHERE id = ?",
      orderId
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
      orderId, Date.now()
    );
    return "paid";
  }

  // ✅ 正确版本：同步段原子标记 processing，再 await
  async processOrderCorrect(orderId: string): Promise<string> {
    // —— 同步代码段开始，Input Gate 关着 ——
    const order = this.ctx.storage.sql
      .exec<{ status: string }>("SELECT status FROM orders WHERE id = ?", orderId)
      .one();

    if (order.status !== "pending") return "already processed";

    this.ctx.storage.sql.exec(
      "UPDATE orders SET status = 'processing' WHERE id = ?", orderId
    );
    // —— 同步代码段结束 ——

    try {
      await fetch("https://httpbin.org/delay/1");

      this.ctx.storage.sql.exec(
        "UPDATE orders SET status = 'paid', charge_count = charge_count + 1 WHERE id = ?",
        orderId
      );
      this.ctx.storage.sql.exec(
        "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
        orderId, Date.now()
      );
      return "paid";
    } catch (err) {
      this.ctx.storage.sql.exec(
        "UPDATE orders SET status = 'pending' WHERE id = ?", orderId
      );
      throw err;
    }
  }

  async getOrderStatus(orderId: string): Promise<{ status: string; charge_count: number; charge_times: number }> {
    const order = this.ctx.storage.sql
      .exec<{ status: string; charge_count: number }>(
        "SELECT status, charge_count FROM orders WHERE id = ?", orderId
      ).one();
    const logs = this.ctx.storage.sql
      .exec("SELECT * FROM payment_log WHERE order_id = ?", orderId)
      .toArray();
    return { ...order, charge_times: logs.length };
  }

  // Lab 10: 正常的同步写
  async normalWrite(): Promise<string> {
    this.ctx.storage.sql.exec(
      "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
      "bench", Date.now()
    );
    return "ok";
  }

  // Lab 10: 被 blockConcurrencyWhile 包住的写
  async blockedWrite(): Promise<string> {
    await this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
        "bench", Date.now()
      );
      // 模拟一点点工作
      await new Promise(r => setTimeout(r, 5));
    });
    return "ok";
  }

  // Lab 11: heavy work for sharding benchmark
  async heavyWork(tag: string): Promise<number> {
    this.ctx.storage.sql.exec(
      "INSERT INTO payment_log (order_id, timestamp) VALUES (?, ?)",
      tag, Date.now()
    );
    const count = this.ctx.storage.sql
      .exec<{ c: number }>("SELECT COUNT(*) as c FROM payment_log")
      .one().c;
    return count;
  }
}

// ===== Lab 12: Saga 模式跨 DO 转账 =====
export class Account extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS balance (
          id INTEGER PRIMARY KEY,
          amount INTEGER NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS pending_txs (
          tx_id TEXT PRIMARY KEY,
          amount INTEGER NOT NULL,
          status TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(
        `INSERT OR IGNORE INTO balance (id, amount) VALUES (1, 1000)`
      );
    });
  }

  async getBalance(): Promise<number> {
    return this.ctx.storage.sql
      .exec<{ amount: number }>("SELECT amount FROM balance WHERE id = 1")
      .one().amount;
  }

  // 阶段 1：试扣（幂等）
  async tentativeDebit(txId: string, amount: number): Promise<boolean> {
    const existing = this.ctx.storage.sql
      .exec<{ status: string }>("SELECT status FROM pending_txs WHERE tx_id = ?", txId)
      .toArray();
    if (existing.length > 0) {
      return existing[0].status !== "rolled_back";
    }

    const bal = this.ctx.storage.sql
      .exec<{ amount: number }>("SELECT amount FROM balance WHERE id = 1")
      .one().amount;

    if (bal < amount) return false;

    this.ctx.storage.sql.exec(
      "UPDATE balance SET amount = amount - ? WHERE id = 1", amount
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO pending_txs (tx_id, amount, status, created_at) VALUES (?, ?, 'tentative', ?)",
      txId, amount, Date.now()
    );
    return true;
  }

  async commitDebit(txId: string): Promise<void> {
    this.ctx.storage.sql.exec(
      "UPDATE pending_txs SET status = 'committed' WHERE tx_id = ? AND status = 'tentative'",
      txId
    );
  }

  async rollbackDebit(txId: string): Promise<void> {
    const tx = this.ctx.storage.sql
      .exec<{ amount: number; status: string }>(
        "SELECT amount, status FROM pending_txs WHERE tx_id = ?", txId
      ).toArray();

    if (tx.length === 0) return;
    if (tx[0].status !== "tentative") return;

    this.ctx.storage.sql.exec(
      "UPDATE balance SET amount = amount + ? WHERE id = 1", tx[0].amount
    );
    this.ctx.storage.sql.exec(
      "UPDATE pending_txs SET status = 'rolled_back' WHERE tx_id = ?", txId
    );
  }

  // 入账（幂等）
  async credit(txId: string, amount: number): Promise<void> {
    const existing = this.ctx.storage.sql
      .exec("SELECT status FROM pending_txs WHERE tx_id = ?", txId)
      .toArray();
    if (existing.length > 0) return;

    this.ctx.storage.sql.exec(
      "UPDATE balance SET amount = amount + ? WHERE id = 1", amount
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO pending_txs (tx_id, amount, status, created_at) VALUES (?, ?, 'committed', ?)",
      txId, amount, Date.now()
    );
  }
}

async function sagaTransfer(env: Env, from: string, to: string, amount: number): Promise<string> {
  const txId = crypto.randomUUID();
  const fromStub = env.ACCOUNT.getByName(from);
  const toStub = env.ACCOUNT.getByName(to);

  const ok = await fromStub.tentativeDebit(txId, amount);
  if (!ok) return "insufficient";

  try {
    await toStub.credit(txId, amount);
    await fromStub.commitDebit(txId);
    return "success";
  } catch (e) {
    await fromStub.rollbackDebit(txId);
    return "failed, rolled back";
  }
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    // ===== Lab 2 =====
    if (url.pathname === "/lab2") {
      const stub = env.COUNTER.getByName("lab2");
      await stub.clearTrace();

      // 同时发起 5000 个并发请求
      const tasks = Array.from({ length: 5000 }, (_, i) => i);
      const results = await Promise.all(
        tasks.map(async (i) => stub.traceIncrement(`req${i}`))
      );

      return new Response(results.flat().join("\n"));
    }

    // ===== Lab 3 =====
    if (url.pathname === "/lab3") {
      const stub = env.COUNTER.getByName("lab3");
      await stub.clearTrace();

      const results = await Promise.all(
        [1, 2, 3].map(async (i) => stub.traceIncrementWithFetch(`req${i}`))
      );
      return new Response(results.flat().join("\n"));
    }

    // ===== Lab 4: SQL =====
    if (url.pathname.startsWith("/sql-increment/")) {
      const stub = env.COUNTER.getByName(url.pathname.split("/")[2]);
      return new Response(String(await stub.sqlIncrement()));
    }
    if (url.pathname.startsWith("/sql-reset/")) {
      await env.COUNTER.getByName(url.pathname.split("/")[2]).sqlReset();
      return new Response("reset");
    }
    if (url.pathname.startsWith("/sql-get/")) {
      const v = await env.COUNTER.getByName(url.pathname.split("/")[2]).sqlGet();
      return new Response(String(v));
    }

    // ===== Lab 5 =====
    if (url.pathname === "/lab5-setup") {
      await env.COUNTER.getByName("lab5").setupBank();
      const balances = await env.COUNTER.getByName("lab5").getBalances();
      return Response.json(balances);
    }
    if (url.pathname === "/lab5-transfer-error") {
      try {
        await env.COUNTER.getByName("lab5").transferWithError(50);
      } catch (e) { /* 忽略 */ }
      const balances = await env.COUNTER.getByName("lab5").getBalances();
      return Response.json({ note: "after transferWithError", balances });
    }
    if (url.pathname === "/lab5-transfer-await") {
      await env.COUNTER.getByName("lab5").setupBank();
      try {
        await env.COUNTER.getByName("lab5").transferWithAwait(50);
      } catch (e) { /* 忽略 */ }
      const balances = await env.COUNTER.getByName("lab5").getBalances();
      return Response.json({ note: "after transferWithAwait", balances });
    }
    if (url.pathname === "/lab5-transfer-txn") {
      await env.COUNTER.getByName("lab5").setupBank();
      try {
        await env.COUNTER.getByName("lab5").transferWithTxn(50);
      } catch (e) { /* 忽略 */ }
      const balances = await env.COUNTER.getByName("lab5").getBalances();
      return Response.json({ note: "after transferWithTxn", balances });
    }

    // ===== Lab 6 =====
    if (url.pathname === "/lab6-write") {
      const start = Date.now();
      await env.COUNTER.getByName("lab6").writeSomething();
      return new Response(`write took ${Date.now() - start}ms`);
    }
    if (url.pathname === "/lab6-read") {
      const start = Date.now();
      await env.COUNTER.getByName("lab6").readOnly();
      return new Response(`read took ${Date.now() - start}ms`);
    }

    // ===== Lab 7 =====
    if (url.pathname === "/lab7-inc") {
      const stub = env.LIFECYCLE.getByName("lab7");
      return Response.json(await stub.incrementBoth());
    }
    if (url.pathname === "/lab7-crash") {
      try {
        await env.LIFECYCLE.getByName("lab7").crash();
      } catch (e) { /* 忽略 */ }
      return new Response("Crashed (instance reset)");
    }

    // ===== Lab 8 =====
    if (url.pathname === "/lab8") {
      const stub = env.STORAGE_PERF.getByName("perf");
      const kvWrite = await stub.benchKvWrite();
      const sqlWrite = await stub.benchSqlWrite();
      const kvRead = await stub.benchKvRead();
      const sqlRead = await stub.benchSqlRead();
      return Response.json({
        "KV write 100 items (ms)": kvWrite.ms,
        "SQL write 100 items (ms)": sqlWrite.ms,
        "KV read 100 items (ms)": kvRead.ms,
        "SQL read 100 items (ms)": sqlRead.ms,
      });
    }

    // ===== Lab 9a/9b =====
    if (url.pathname === "/lab9-buggy") {
      const stub = env.ORDER.getByName("lab9-buggy");
      await stub.createOrder("order-1");
      const results = await Promise.all([
        stub.processOrderBuggy("order-1"),
        stub.processOrderBuggy("order-1"),
        stub.processOrderBuggy("order-1"),
      ]);
      const status = await stub.getOrderStatus("order-1");
      return Response.json({ results, status });
    }
    if (url.pathname === "/lab9-correct") {
      const stub = env.ORDER.getByName("lab9-correct");
      await stub.createOrder("order-2");
      const results = await Promise.all([
        stub.processOrderCorrect("order-2"),
        stub.processOrderCorrect("order-2"),
        stub.processOrderCorrect("order-2"),
      ]);
      const status = await stub.getOrderStatus("order-2");
      return Response.json({ results, status });
    }

    // ===== Lab 10 =====
    if (url.pathname === "/lab10-normal") {
      const stub = env.ORDER.getByName("lab10");
      const start = Date.now();
      await Promise.all(Array.from({ length: 100 }, () => stub.normalWrite()));
      return new Response(`100 normal writes: ${Date.now() - start}ms`);
    }
    if (url.pathname === "/lab10-blocked") {
      const stub = env.ORDER.getByName("lab10");
      const start = Date.now();
      await Promise.all(Array.from({ length: 100 }, () => stub.blockedWrite()));
      return new Response(`100 blocked writes: ${Date.now() - start}ms`);
    }

    // ===== Lab 11 =====
    if (url.pathname === "/lab11-single") {
      const stub = env.ORDER.getByName("lab11");
      const count = await stub.heavyWork("x");
      return new Response(String(count));
    }
    if (url.pathname === "/lab11-sharded") {
      const shard = Math.floor(Math.random() * 50);
      const stub = env.ORDER.getByName(`lab11-shard-${shard}`);
      const count = await stub.heavyWork("x");
      return new Response(String(count));
    }

    // ===== Lab 12 =====
    if (url.pathname === "/lab12-transfer") {
      const result = await sagaTransfer(env, "alice", "bob", 200);
      const aliceBal = await env.ACCOUNT.getByName("alice").getBalance();
      const bobBal = await env.ACCOUNT.getByName("bob").getBalance();
      return Response.json({ result, alice: aliceBal, bob: bobBal });
    }

    // ===== Lab 1: 通用 KV 计数器路由 =====
    const name = url.pathname.split("/")[2] || "default"
    const stub = env.COUNTER.getByName(name);

    if (url.pathname.startsWith("/increment/")) {
      const v = await stub.increment()
      return new Response(`${name}: ${v}`);
    }
    if (url.pathname.startsWith("/reset/")) {
      await stub.reset()
      return new Response(`${name}: reset`);
    }
    if (url.pathname.startsWith("/get/")) {
      const v = await stub.getValue()
      return new Response(`${name}: ${v}`);
    }

    return new Response("Try /increment/NAME, /get/NAME, /reset/NAME", { status: 404 })
  }
} satisfies ExportedHandler<Env>;
