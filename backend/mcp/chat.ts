/** Chat: prompt assembly, action parsing and agent replies (Stage 2). */
import {
  createId,
  type ChatAction,
  type ChatAttachment,
  type ChatContextRef,
  type ChatEffort,
  type ChatMessage,
  type ChatQuoteRef,
  type Library,
  type Project,
  type Task,
} from '../../src/shared/types'
import { chatThreadKey } from '../../src/shared/chatModel'
import { buildChatContextPromptBlock } from '../../src/shared/chatContext'
import { buildChatQuotePromptBlock } from '../../src/shared/chatQuote'
import { buildChatAttachmentsPromptBlock } from '../../src/shared/chatAttachments'
import { beginChatRun, finishChatRun } from '../chatRuns'
import { findProject, findTaskRef, nowIso } from './present'
import type { McpOptions, McpStore } from './types'

/** ```action … ``` block an agent may append to ask the app to do something. */
const ACTION_BLOCK = /```action\s*([\s\S]*?)```/i

export function splitChatAction(output: string): { text: string; action: ChatAction | null } {
  const match = output.match(ACTION_BLOCK)
  if (!match) return { text: output.trim(), action: null }
  const text = output.replace(match[0], '').trim()
  try {
    const parsed = JSON.parse(match[1]) as { type?: unknown; payload?: unknown }
    if (typeof parsed.type !== 'string') return { text, action: null }
    return {
      text,
      action: {
        type: parsed.type as ChatAction['type'],
        payload: parsed.payload && typeof parsed.payload === 'object' ? (parsed.payload as Record<string, unknown>) : {},
      },
    }
  } catch {
    return { text, action: null }
  }
}

interface DispatchRunLike {
  id?: string
  agentId?: string
  agentName?: string
  modelId?: string
  status?: string
  errorCode?: string | null
  error?: string
  output?: string
  finishedAt?: string | null
}

const CHAT_CONTEXT_MESSAGES = 20
const CHAT_CONTEXT_MEMOS = 6

function buildChatPrompt(
  library: Library,
  scope: { task?: Task; project?: Project },
  text: string,
  extras: { contextBlock?: string; quoteBlock?: string; attachmentBlock?: string } = {},
): string {
  const contextBlock = extras.contextBlock ?? ''
  const quoteBlock = extras.quoteBlock ?? ''
  const attachmentBlock = extras.attachmentBlock ?? ''
  const task = scope.task
  const project = scope.project
  const memos = task
    ? library.memos
        .filter((memo) => memo.taskId === task.id && !memo.deletedAt)
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order)
        .slice(0, CHAT_CONTEXT_MEMOS)
    : []
  const recent = library.chatMessages
    .filter((message) =>
      task
        ? message.taskId === task.id
        : !message.taskId && message.projectId === project?.id,
    )
    .filter((message) => !message.deletedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-CHAT_CONTEXT_MESSAGES)
  const openTasks = project
    ? library.tasks
        .filter((item) => item.projectId === project.id && !item.deletedAt && item.status === 'open')
        .sort((a, b) => a.order - b.order)
        .slice(0, 30)
    : []

  const lines = [
    task
      ? '你在 Todo 应用里，正在和用户讨论下面这条待办。只回答用户的最新消息，不要复述上下文。'
      : '你在 Todo 应用里，正在和用户讨论下面这个项目。只回答用户的最新消息，不要复述上下文。',
    '',
    task ? `待办：${task.title}` : `项目：${project?.title ?? ''}`,
    project ? `项目：${project.title}` : `项目：收件箱`,
    task ? `状态：${task.status === 'open' ? task.stage : task.status}` : '',
    task?.when ? `时间：${task.when}` : '',
    task?.deadline ? `截止：${task.deadline}` : '',
    task?.notes ? `备注：${task.notes}` : '',
    !task && project?.notes ? `项目备注：${project.notes}` : '',
    !task && openTasks.length
      ? `待办（${openTasks.length}）：\n${openTasks.map((item) => `- [${item.stage}] ${item.title}`).join('\n')}`
      : '',
    memos.length ? `相关备忘录：\n${memos.map((memo) => `- ${memo.title || '未命名'}：${memo.body.slice(0, 600)}`).join('\n')}` : '',
    recent.length
      ? `最近对话：\n${recent
          .map((message) => `${message.sender === 'user' ? '用户' : message.agentName || 'Agent'}：${message.content}`)
          .join('\n')}`
      : '',
    contextBlock
      ? `附带的上下文引用（用户选择的任务/提案/备忘录/项目，请结合它们回答）：\n${contextBlock}`
      : '',
    quoteBlock ? `用户引用的对话片段：\n${quoteBlock}` : '',
    attachmentBlock ? `附件内容：\n${attachmentBlock}` : '',
    '',
    `用户最新消息：${text}`,
    '',
    '如果需要应用替你执行动作，在回复最后附加一个 action 代码块，例如：',
    '```action',
    '{"type":"complete_task","payload":{}}',
    '```',
    '可用 type：complete_task / update_status(payload.stage) / add_memo(payload.title, body) / create_subtask(payload.title)。',
  ]
  return lines.filter((line) => line !== '').join('\n')
}

export interface ChatSendParams {
  taskId?: string
  projectId?: string
  text: string
  agentIds?: string[]
  /** P1-3 — 本轮用哪个模型；`null`/未给 = 跟随每个 Agent 自己的绑定。 */
  modelId?: string | null
  /** P1-3 — 本轮推理强度；`null`/未给 = 不带。 */
  effort?: ChatEffort | null
  /** P0 — structured context chips attached to this message. */
  contextRefs?: ChatContextRef[]
  /** P1 — quoted snippets cited from earlier replies. */
  quotes?: ChatQuoteRef[]
  /** P1 — text/file attachments. */
  attachments?: ChatAttachment[]
  /** P1 — side chat: run agents without writing to the main thread library. */
  ephemeral?: boolean
}

export interface ChatSendResult {
  replies: ChatMessage[]
  skipped: { agentId: string; errorCode: string }[]
}

/**
 * Stage 2: turn one chat message into agent replies.
 *
 * Shared by the browser endpoint (`POST /api/chat/send`) and the desktop API
 * (`chat:send`), so both paths assemble the same context and write through the
 * same merge queue.
 */
export async function sendChatToAgents(input: {
  store: Pick<McpStore, 'read' | 'write'>
  dispatch: NonNullable<McpOptions['dispatch']>
  taskId?: string
  projectId?: string
  text: string
  agentIds?: string[]
  modelId?: string | null
  effort?: ChatEffort | null
  contextRefs?: ChatContextRef[]
  quotes?: ChatQuoteRef[]
  attachments?: ChatAttachment[]
  ephemeral?: boolean
}): Promise<ChatSendResult> {
  const library = await input.store.read()
  const task = input.taskId ? findTaskRef(library, input.taskId) : undefined
  if (input.taskId && !task) throw new Error(`No to-do matching “${input.taskId}”`)
  const project = task?.projectId
    ? library.projects.find((item) => item.id === task.projectId && !item.deletedAt)
    : input.projectId
      ? findProject(library, input.projectId)
      : undefined
  if (!task && !project) throw new Error(`No project matching “${input.projectId ?? ''}”`)
  const text = input.text.trim()
  if (!text) throw new Error('text is required')

  // P1-3 — 同一线程只跑一轮：第二次请求直接失败，等待中的那一轮不受影响。
  const baseRunKey = chatThreadKey({
    taskId: task?.id ?? input.taskId ?? null,
    projectId: project?.id ?? input.projectId ?? null,
  })
  const runKey = input.ephemeral ? `side:${baseRunKey}:${createId('side')}` : baseRunKey
  const handle = beginChatRun(runKey)
  if (!handle) throw new Error('ALREADY_RUNNING')

  try {
    const agentIds = (input.agentIds ?? []).filter((id) => typeof id === 'string' && id.length > 0)
    const prompt = buildChatPrompt(library, { task, project }, text, {
      contextBlock: buildChatContextPromptBlock(input.contextRefs, library),
      quoteBlock: buildChatQuotePromptBlock(input.quotes),
      attachmentBlock: buildChatAttachmentsPromptBlock(input.attachments),
    })
    const result = await input.dispatch({
      agentIds: agentIds.length ? agentIds : undefined,
      prompt,
      taskId: task?.id ?? null,
      projectId: project?.id ?? null,
      modelId: input.modelId ?? null,
      effort: input.effort ?? undefined,
      signal: handle.controller.signal,
    })

    const stamp = nowIso()
    const replies: ChatMessage[] = ((result.runs ?? []) as DispatchRunLike[]).map((run) => {
      const ok = run.status === 'ok'
      const canceled = run.status === 'canceled'
      const parsed = ok ? splitChatAction(run.output ?? '') : { text: '', action: null }
      const content = ok
        ? parsed.text || '（Agent 没有返回文字）'
        : canceled
          ? '（已停止）'
          : run.error || run.errorCode || 'Agent 执行失败'
      return {
        id: createId('chat'),
        taskId: task?.id ?? null,
        projectId: project?.id ?? null,
        sender: 'agent',
        content,
        agentId: run.agentId ?? null,
        agentName: run.agentName ?? '',
        action: parsed.action,
        meta: {
          runId: run.id,
          modelId: run.modelId,
          errorCode: ok ? undefined : run.errorCode ?? 'INTERNAL',
        },
        createdAt: run.finishedAt ?? stamp,
        updatedAt: run.finishedAt ?? stamp,
        deletedAt: null,
      }
    })

    if (!replies.length) {
      return { replies: [], skipped: result.skipped ?? [] }
    }
    if (input.ephemeral) {
      return { replies, skipped: result.skipped ?? [] }
    }
    const next = await input.store.write((current) => ({
      ...current,
      chatMessages: [...current.chatMessages, ...replies],
    }))
    return {
      replies: replies.map((reply) => next.chatMessages.find((item) => item.id === reply.id) ?? reply),
      skipped: result.skipped ?? [],
    }
  } finally {
    finishChatRun(handle)
  }
}
