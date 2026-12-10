# Stage 36 — 多对端同步（peers[]）

关联：Stage 27 tailnet 同步；清单第 4 项。

## 需求

Stage 27 只有一个 `peerUrl`，等于强制星型（B、C 都指向 A，B 永远见不到 C）。
要能列出多个对端，各自启停。

## 实现

- `src/shared/peers.ts`（纯函数）
  - `PeerEntry { id, url, token, enabled, lastAt, lastResult }`；
  - `normalizePeers(raw, legacy)`：去重、丢空、**把 Stage 27 的单对端迁移成第一项**；
  - `upsertPeer` / `removePeer` / `enabledPeers` / `describePeerRound` / `peerLabel`。
- `backend/peerSync.ts`
  - 设置从 `{peerUrl,peerToken}` 变成 `peers[]`，key `sync.peers`，旧两把钥匙一次性迁移后清空；
  - `runPeerSync` **按顺序**遍历启用的对端：A 合并后的结果再发给 B ——
    所以星型拓扑一轮就能收敛；某个对端失败只记它自己的消息，不影响其他；
  - 每个对端 15s 超时，结果写回该对端的 `lastResult`；
  - 后台同步只要「有启用的对端」就会跑。
- 设置页：对端列表（启用勾选、url、token、移除、添加、每个对端的最近结果）。

## 验证

- `tests/peers.test.ts`（8）：解析/去重/迁移/增删/启用过滤/结果摘要/主机名；
- `npx vitest run` 259 passed；tsc/build/lint 全绿。

## 边界

- 顺序执行：轮次时间 ≈ 对端数 × 单次耗时（各自 15s 上限），极端慢对端会拖长一轮；
- 每条对端各自一个 token；跨设备 identity 仍是「本机 sync token」。
