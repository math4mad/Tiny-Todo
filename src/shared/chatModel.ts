/**
 * P1-3 — 对话级模型覆盖的纯逻辑。
 *
 * 一次覆盖只属于「一个聊天线程」：任务聊天键 `task:<id>`，项目聊天键
 * `project:<id>`。两个字段都为 `null` 时即「跟随默认」，所以恢复默认不需要
 * 记住任何旧值，也不会写回 Agent 自己绑定的模型。
 */
import type { ChatEffort, ChatModelOverride } from './types'

export const CHAT_EFFORTS: ChatEffort[] = ['low', 'medium', 'high']

export function isChatEffort(value: unknown): value is ChatEffort {
  return value === 'low' || value === 'medium' || value === 'high'
}

export function emptyChatModelOverride(): ChatModelOverride {
  return { modelId: null, effort: null }
}

/** 容错：存储里出现脏值时退回默认，而不是让整个线程无法发送。 */
export function normalizeChatModelOverride(raw: unknown): ChatModelOverride {
  if (!raw || typeof raw !== 'object') return emptyChatModelOverride()
  const record = raw as Record<string, unknown>
  const modelId = typeof record.modelId === 'string' && record.modelId.trim() ? record.modelId : null
  const effort = isChatEffort(record.effort) ? record.effort : null
  return { modelId, effort }
}

export function hasChatModelOverride(override: ChatModelOverride | null | undefined): boolean {
  return Boolean(override && (override.modelId || override.effort))
}

/** 聊天线程的稳定键；与 `chatPrelude`、seat thread 的键保持同一套写法。 */
export function chatThreadKey(scope: { taskId?: string | null; projectId?: string | null }): string {
  if (scope.taskId) return `task:${scope.taskId}`
  if (scope.projectId) return `project:${scope.projectId}`
  return 'chat:detached'
}
