# Lab 07 — 内存状态 vs 持久状态

**验证点**：`this.xxx` 在 DO 休眠 / 崩溃 / 唤醒时会丢；写入 SQLite 的数据存活。每次 constructor 被调用 `instanceStartedAt` 会刷新。

**路由**（DO 类：`Lifecycle`，绑定 `LIFECYCLE`）
- `GET /inc` — 同时累加 `this.inMemoryCount` 和 SQLite 持久计数，返回两者及 `instanceStartedAt`
- `GET /crash` — 主动抛未捕获异常触发实例重置

**跑法**
```bash
npm run dev
npm test                 # 3 次 /inc → /crash → 再 1 次 /inc
```

**预期**：
- 崩溃前 `inMemoryCount=3, persistentCount=3`
- 崩溃后 `inMemoryCount=1, persistentCount=4`
- `instanceStartedAt` 前后不同——证明是新实例

参考 README §5。
