/**
 * P1-3 — 正在运行的聊天轮次。
 *
 * 一个线程（`task:<id>` / `project:<id>`）同一时间只允许一轮：第二次请求直接
 * 失败，而不是排队或并发跑两遍。注册表同时握着 `AbortController`，「停止当前
 * 轮次」就是在这里兑现的——取消信号一路传到 `chatCompletion` 的 fetch。
 */
import { chatThreadKey } from '../src/shared/chatModel'

export interface ChatRunHandle {
  key: string
  controller: AbortController
}

const inflight = new Map<string, ChatRunHandle>()

/** 占位；返回 `null` 表示这个线程已经有一轮在跑（调用方据此去重）。 */
export function beginChatRun(key: string): ChatRunHandle | null {
  if (inflight.has(key)) return null
  const handle: ChatRunHandle = { key, controller: new AbortController() }
  inflight.set(key, handle)
  return handle
}

export function finishChatRun(handle: ChatRunHandle): void {
  // 只清自己那一轮：中间被 stop 后用同一个 key 又起了一轮时不会误删。
  if (inflight.get(handle.key) === handle) inflight.delete(handle.key)
}

/** 取消一个线程正在跑的轮次；返回是否真的取消了。 */
export function stopChatRun(key: string): boolean {
  const handle = inflight.get(key)
  if (!handle) return false
  inflight.delete(key)
  handle.controller.abort()
  return true
}

export function isChatRunning(key: string): boolean {
  return inflight.has(key)
}

export function runningChatKeys(): string[] {
  return [...inflight.keys()]
}

/** 同 `chatThreadKey`，但给「只知道 taskId/projectId」的 API 层用。 */
export function chatRunKey(scope: { taskId?: string | null; projectId?: string | null }): string {
  return chatThreadKey(scope)
}
