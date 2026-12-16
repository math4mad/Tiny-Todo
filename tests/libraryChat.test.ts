import { describe, expect, it } from 'vitest'
import { mergeLibraries, normalizeChatMessage, normalizeLibrary } from '../src/shared/library'
import { sendChatToAgents, splitChatAction } from '../backend/mcp'
import { beginChatRun, finishChatRun } from '../backend/chatRuns'

const now = Date.now()
const iso = (offsetMs = 0) => new Date(now + offsetMs).toISOString()

const msg = (overrides: Record<string, unknown> = {}) => ({
  id: 'chat_a',
  taskId: 'task_1',
  sender: 'user',
  content: 'hi',
  createdAt: iso(-2000),
  updatedAt: iso(-2000),
  deletedAt: null,
  ...overrides,
})

describe('chat messages', () => {
  it('normalizes a message and drops rows with no to-do', () => {
    expect(normalizeChatMessage(msg())).toMatchObject({ sender: 'user', agentId: null })
    expect(normalizeChatMessage(msg({ sender: 'bogus' })).sender).toBe('user')

    const library = normalizeLibrary({
      chatMessages: [msg(), msg({ id: 'orphan', taskId: '' })],
    })
    expect(library.chatMessages.map((message) => message.id)).toEqual(['chat_a'])
  })

  it('merges two devices into one thread, oldest first', () => {
    const base = normalizeLibrary({ chatMessages: [msg()] })
    const incoming = normalizeLibrary({
      chatMessages: [
        msg({ id: 'chat_b', content: 'later', createdAt: iso(-1000), updatedAt: iso(-1000) }),
      ],
    })

    const merged = mergeLibraries(base, incoming)
    expect(merged.chatMessages.map((message) => message.id)).toEqual(['chat_a', 'chat_b'])
    expect(merged.chatMessages[1].content).toBe('later')
  })

  it('lets a newer edit win and keeps a tombstone deletion', () => {
    const base = normalizeLibrary({ chatMessages: [msg()] })
    const edited = normalizeLibrary({
      chatMessages: [
        msg({ content: 'edited', updatedAt: iso(), deletedAt: iso() }),
      ],
    })

    // Tombstones survive the merge for 60 days so the other device deletes
    // too; the UI filters `deletedAt` out.
    const merged = mergeLibraries(base, edited)
    expect(merged.chatMessages).toHaveLength(1)
    expect(merged.chatMessages[0]).toMatchObject({ content: 'edited' })
    expect(merged.chatMessages[0].deletedAt).toBeTruthy()
  })

  it('keeps a project-level message (no task) and drops unscoped rows', () => {
    const library = normalizeLibrary({
      chatMessages: [
        msg({ id: 'project_chat', taskId: null, projectId: 'proj_1' }),
        msg({ id: 'nowhere', taskId: null, projectId: null }),
      ],
    })
    expect(library.chatMessages.map((message) => message.id)).toEqual(['project_chat'])
    expect(library.chatMessages[0]).toMatchObject({ taskId: null, projectId: 'proj_1' })
  })

  it('builds project context from open tasks and writes a project reply', async () => {
    let library = normalizeLibrary({
      projects: [{ id: 'proj_1', title: 'Tiny Todo' }],
      tasks: [
        { id: 'task_1', title: 'Ship chat tab', status: 'open', stage: 'doing', projectId: 'proj_1' },
      ],
    })
    const store = {
      read: async () => library,
      write: async (mutate: (value: typeof library) => typeof library) => {
        library = normalizeLibrary(mutate(library))
        return library
      },
    }
    let seenPrompt = ''

    const result = await sendChatToAgents({
      store,
      dispatch: async (params) => {
        seenPrompt = params.prompt ?? ''
        return {
          runs: [
            {
              id: 'run_2',
              agentId: 'lola',
              agentName: 'Lola',
              status: 'ok',
              output: '项目看起来不错。',
              finishedAt: iso(),
            },
          ],
          skipped: [],
        }
      },
      projectId: 'proj_1',
      text: '项目进展如何？',
      agentIds: ['lola'],
    })

    expect(seenPrompt).toContain('Tiny Todo')
    expect(seenPrompt).toContain('Ship chat tab')
    expect(result.replies[0]).toMatchObject({
      taskId: null,
      projectId: 'proj_1',
      content: '项目看起来不错。',
    })
  })

  it('injects structured contextRefs into the agent prompt', async () => {
    let library = normalizeLibrary({
      projects: [{ id: 'proj_1', title: 'Tiny Todo', notes: 'Project brief' }],
      tasks: [
        { id: 'task_ctx', title: 'Context task', status: 'open', stage: 'doing', projectId: 'proj_1', notes: 'Task brief' },
        { id: 'task_other', title: 'Proposal task', status: 'open', stage: 'todo', projectId: 'proj_1', proposalId: 'proposal_ctx' },
      ],
      proposals: [
        {
          id: 'proposal_ctx',
          projectId: 'proj_1',
          title: 'Context proposal',
          goal: 'Make chat know the task',
          status: 'active',
        },
      ],
    })
    const store = {
      read: async () => library,
      write: async (mutate: (value: typeof library) => typeof library) => {
        library = normalizeLibrary(mutate(library))
        return library
      },
    }
    let seenPrompt = ''
    const result = await sendChatToAgents({
      store,
      dispatch: async (params) => {
        seenPrompt = params.prompt ?? ''
        return {
          runs: [
            {
              id: 'run_ctx',
              agentId: 'owly',
              agentName: 'Owly',
              status: 'ok',
              output: '结合上下文回答。',
              finishedAt: iso(),
            },
          ],
          skipped: [],
        }
      },
      projectId: 'proj_1',
      text: '这两个东西什么关系？',
      contextRefs: [
        { kind: 'task', id: 'task_ctx', label: 'Context task' },
        { kind: 'proposal', id: 'proposal_ctx', label: 'Context proposal' },
        { kind: 'task', id: 'task_missing' },
      ],
    })
    expect(seenPrompt).toContain('附带的上下文引用')
    expect(seenPrompt).toContain('### 待办：Context task')
    expect(seenPrompt).toContain('Task brief')
    expect(seenPrompt).toContain('### 提案：Context proposal')
    expect(seenPrompt).toContain('Make chat know the task')
    expect(seenPrompt).toContain('Proposal task')
    expect(seenPrompt).not.toContain('task_missing')
    expect(result.replies).toHaveLength(1)
  })

  it('separates an action block from the reply text', () => {
    const parsed = splitChatAction(
      '我已完成这条待办。\n```action\n{"type":"complete_task","payload":{}}\n```',
    )
    expect(parsed.text).toBe('我已完成这条待办。')
    expect(parsed.action).toEqual({ type: 'complete_task', payload: {} })
    expect(splitChatAction('没有动作').action).toBeNull()
  })

  it('dispatches one message and stores the agent reply with meta', async () => {
    let library = normalizeLibrary({
      tasks: [{ id: 'task_1', title: 'Ship it', status: 'open', stage: 'todo' }],
      chatMessages: [msg({ content: '@agent 进展？' })],
    })
    const store = {
      read: async () => library,
      write: async (mutate: (value: typeof library) => typeof library) => {
        library = normalizeLibrary(mutate(library))
        return library
      },
    }
    let seenPrompt = ''

    const result = await sendChatToAgents({
      store,
      dispatch: async (params) => {
        seenPrompt = params.prompt ?? ''
        return {
          runs: [
            {
              id: 'run_1',
              agentId: 'owly',
              agentName: 'Owly',
              modelId: 'deepseek/v4',
              status: 'ok',
              output: '可以合并。\n```action\n{"type":"complete_task"}\n```',
              finishedAt: iso(),
            },
          ],
          skipped: [],
        }
      },
      taskId: 'task_1',
      text: '进展？',
      agentIds: ['owly'],
    })

    expect(seenPrompt).toContain('Ship it')
    expect(result.replies).toHaveLength(1)
    expect(result.replies[0]).toMatchObject({
      sender: 'agent',
      agentName: 'Owly',
      content: '可以合并。',
      action: { type: 'complete_task', payload: {} },
      meta: { runId: 'run_1', modelId: 'deepseek/v4' },
    })
    // 只写回 Agent 回复，用户消息由前端先落库。
    expect(library.chatMessages).toHaveLength(2)
  })

  // P1-3 — 对话级覆盖只作用于这一轮，并且是显式传给 dispatch 的。
  it('forwards the per-conversation model and effort override to dispatch', async () => {
    let library = normalizeLibrary({
      tasks: [{ id: 'task_1', title: 'Ship it', status: 'open', stage: 'todo' }],
    })
    const store = {
      read: async () => library,
      write: async (mutate: (value: typeof library) => typeof library) => {
        library = normalizeLibrary(mutate(library))
        return library
      },
    }
    let seenModel: string | null | undefined
    let seenEffort: string | undefined
    let seenSignal: AbortSignal | undefined

    await sendChatToAgents({
      store,
      dispatch: async (params) => {
        seenModel = params.modelId
        seenEffort = params.effort
        seenSignal = params.signal
        return {
          runs: [
            {
              id: 'run_3',
              agentId: 'owly',
              agentName: 'Owly',
              modelId: 'openai/gpt-5',
              status: 'ok',
              output: '好的。',
              finishedAt: iso(),
            },
          ],
          skipped: [],
        }
      },
      taskId: 'task_1',
      text: '用这个大模型回答',
      modelId: 'openai/gpt-5',
      effort: 'high',
    })

    expect(seenModel).toBe('openai/gpt-5')
    expect(seenEffort).toBe('high')
    expect(seenSignal).toBeInstanceOf(AbortSignal)
  })

  // P1-3 — 同一线程正在跑时不重复启动第二条。
  it('rejects a second request while the same conversation is running', async () => {
    const library = normalizeLibrary({
      tasks: [{ id: 'task_1', title: 'Ship it', status: 'open', stage: 'todo' }],
    })
    const store = {
      read: async () => library,
      write: async (mutate: (value: typeof library) => typeof library) => mutate(library),
    }
    const handle = beginChatRun('task:task_1')
    expect(handle).not.toBeNull()

    await expect(
      sendChatToAgents({
        store,
        dispatch: async () => ({ runs: [], skipped: [] }),
        taskId: 'task_1',
        text: '再来一条',
      }),
    ).rejects.toThrow(/ALREADY_RUNNING/)

    if (handle) finishChatRun(handle)
  })

  // P1-3 — 被停止的那一轮落成一条「已停止」，不会伪装成成功。
  it('stores a canceled run as a stopped reply', async () => {
    let library = normalizeLibrary({
      tasks: [{ id: 'task_1', title: 'Ship it', status: 'open', stage: 'todo' }],
    })
    const store = {
      read: async () => library,
      write: async (mutate: (value: typeof library) => typeof library) => {
        library = normalizeLibrary(mutate(library))
        return library
      },
    }

    const result = await sendChatToAgents({
      store,
      dispatch: async () => ({
        runs: [
          {
            id: 'run_4',
            agentId: 'owly',
            agentName: 'Owly',
            status: 'canceled',
            errorCode: 'CANCELED',
            error: 'Canceled by user',
            output: '',
            finishedAt: iso(),
          },
        ],
        skipped: [],
      }),
      taskId: 'task_1',
      text: '停下',
    })

    expect(result.replies[0]).toMatchObject({
      content: '（已停止）',
      meta: { runId: 'run_4', errorCode: 'CANCELED' },
    })
  })
})
