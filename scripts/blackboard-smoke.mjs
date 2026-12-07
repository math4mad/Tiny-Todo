#!/usr/bin/env node
/**
 * Stage 18 — 黑板 + 三类模型的真实联调脚本。
 *
 * 通过运行中的 Todo MCP（mcp.json 里的 url/token）调用工具，不直接依赖后端源码。
 * 流程：重置黑板 → 每个 provider 发布/认领/进度/模型调用/完成任务 → 冲突仲裁 →
 * aggregate 一致性校验 → 资源状态。
 *
 * 用法：
 *   npm run smoke:blackboard
 *   PROVIDERS=openrouter,ollama npm run smoke:blackboard
 *   OLLAMA_SMOKE_MODEL=qwen3.5:4b OMLX_SMOKE_MODEL=... npm run smoke:blackboard
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'

const CONFIG = `${homedir()}/Library/Application Support/com.todo.desktop/mcp.json`
const config = JSON.parse(readFileSync(CONFIG, 'utf8'))
const url = config.url
const headers = {
  authorization: `Bearer ${config.token}`,
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
}

let rpcId = 0
async function tool(name, args = {}) {
  rpcId += 1
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: rpcId,
    method: 'tools/call',
    params: { name, arguments: args },
  })
  const response = await fetch(url, { method: 'POST', headers, body })
  const payload = await response.json()
  if (payload.error) throw new Error(payload.error.message || 'rpc error')
  const result = payload.result ?? {}
  const text = result.content?.[0]?.text ?? 'null'
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  if (result.isError) throw new Error(typeof data === 'string' ? data : JSON.stringify(data))
  return data
}

const PROVIDERS = (process.env.PROVIDERS || 'openrouter,ollama,omlx')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)

const MODELS = {
  ollama: process.env.OLLAMA_SMOKE_MODEL || 'strands-decider:2b',
  omlx: process.env.OMLX_SMOKE_MODEL || '',
  openrouter: process.env.OPENROUTER_SMOKE_MODEL || '',
}

const report = { at: new Date().toISOString(), providers: {}, blackboard: {}, resource: null }
let failures = 0

async function main() {
  await tool('blackboard_lifecycle', { action: 'reset' })
  await tool('blackboard_lifecycle', { action: 'open' })

  for (const provider of PROVIDERS) {
    const entry = { ok: false, model: MODELS[provider] || 'default', ms: 0, text: '', error: '', skipped: false }
    report.providers[provider] = entry
    let task = null
    try {
      const published = await tool('blackboard_publish_task', {
        title: `${provider} 协同任务`,
        payload: { provider },
        priority: 1,
        actor: 'planner',
      })
      task = published.task
      const claimed = await tool('blackboard_claim_task', { id: task.id, agent: `${provider}-agent` })
      if (!claimed.ok) throw new Error(claimed.error || 'claim failed')
      await tool('blackboard_progress', { id: task.id, progress: 40, actor: `${provider}-agent` })

      const chat = await tool('model_chat', {
        provider,
        model: MODELS[provider] || undefined,
        prompt: '用一句话说明你在这次多 Agent 协同中负责什么。',
        params: { temperature: 0.2, maxTokens: 120 },
      })
      entry.model = chat.target?.model || entry.model
      entry.ms = chat.ms
      entry.ok = Boolean(chat.ok)
      entry.text = (chat.text || '').slice(0, 160)
      entry.error = chat.error || ''
      if (!chat.ok) {
        // 本地服务未启动通常表现为连接失败：标记 skipped 而不是硬失败
        const localDown = provider !== 'openrouter' && /fetch|ECONN|connect/i.test(chat.error || '')
        entry.skipped = localDown
        if (!localDown) failures += 1
      }
      if (chat.ok) {
        await tool('blackboard_progress', { id: task.id, progress: 100, actor: `${provider}-agent` })
        await tool('blackboard_complete_task', {
          id: task.id,
          result: { provider, summary: entry.text },
          actor: `${provider}-agent`,
        })
      } else {
        await tool('blackboard_fail_task', {
          id: task.id,
          error: chat.error || 'model call failed',
          actor: `${provider}-agent`,
        })
      }
    } catch (error) {
      entry.error = error instanceof Error ? error.message : String(error)
      failures += 1
      if (task) {
        try {
          await tool('blackboard_fail_task', { id: task.id, error: entry.error, actor: 'planner' })
        } catch {
          // ignore
        }
      }
    }
  }

  // 冲突仲裁：过期版本的写入必须被拒
  const first = await tool('blackboard_write', {
    key: 'shared/plan',
    value: { step: 'draft' },
    actor: 'orchestrator',
    tags: ['plan'],
  })
  const stale = await tool('blackboard_write', {
    key: 'shared/plan',
    value: { step: 'stale' },
    actor: 'worker-a',
    expectedVersion: Math.max(0, (first.entry?.version ?? 1) - 1),
  })
  const readBack = await tool('blackboard_read', { key: 'shared/plan' })

  const aggregate = await tool('blackboard_aggregate', {})
  const snapshot = await tool('blackboard_snapshot', { cursor: 0 })

  report.blackboard = {
    conflictRejected: stale.ok === false,
    version: readBack.entry?.version ?? null,
    aggregate: aggregate.aggregate,
    tasks: snapshot.snapshot?.tasks?.length ?? 0,
    events: snapshot.snapshot?.events?.length ?? 0,
    consistent:
      (aggregate.aggregate?.total ?? -1) === (snapshot.snapshot?.tasks?.length ?? -2) &&
      aggregate.aggregate?.total ===
        (aggregate.aggregate.done ?? 0) +
          (aggregate.aggregate.failed ?? 0) +
          (aggregate.aggregate.open ?? 0) +
          (aggregate.aggregate.claimed ?? 0) +
          (aggregate.aggregate.running ?? 0) +
          (aggregate.aggregate.canceled ?? 0),
  }
  if (!report.blackboard.conflictRejected) failures += 1
  if (!report.blackboard.consistent) failures += 1

  const resource = await tool('model_resource_status', {})
  report.resource = resource.status

  console.log(JSON.stringify(report, null, 2))
  const ran = Object.values(report.providers).filter((item) => !item.skipped)
  const ok = ran.filter((item) => item.ok).length
  console.log(
    `\n[blackboard-smoke] providers ok=${ok}/${ran.length} skipped=${PROVIDERS.length - ran.length}; conflict=${report.blackboard.conflictRejected}; consistent=${report.blackboard.consistent}`,
  )
  if (failures > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error('[blackboard-smoke] failed:', error)
  process.exitCode = 1
})
