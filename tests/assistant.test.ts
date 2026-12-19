import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { dayKey } from '../src/shared/dates'
import { parseQuickAdd } from '../src/lib/tasks'
import { askAssistant } from '../src/lib/assistant'
import { store } from '../src/store'
import { entitiesActions } from '../src/store/librarySlice'
import {
  applyAssistantActions,
  applyAssistantUndo,
  ASSISTANT_VISIBLE_TASK_LIMIT,
  buildAssistantContext,
  buildAssistantPrompt,
  parseAssistantAnswer,
  parseAssistantContext,
  parseAssistantLocalCommand,
  validateAssistantAction,
  appendAssistantHistory,
  normalizeAssistantHistory,
  visibleAssistantReply,
  type AssistantAction,
} from '../src/shared/assistant'
import {
  applyAssistantSettingsPatch,
  normalizeAssistantSettings,
} from '../src/shared/assistantSettings'

const T1 = '2026-12-10T01:00:00.000Z'
const T2 = '2026-12-11T02:00:00.000Z'
const NOW = new Date('2026-12-17T03:00:00.000Z')

const makeLibrary = () =>
  normalizeLibrary({
    version: 15,
    projects: [
      {
        id: 'proj_todo',
        key: 'tinytodo',
        title: 'TinyTodo',
        notes: 'Project notes that stay short',
        repo: { kind: 'local', target: '/work/tinytodo' },
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'proj_other',
        key: 'other',
        title: 'Other',
        repo: { kind: 'local', target: '/work/other' },
        order: 2,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    tags: [
      {
        id: 'tag_bug',
        title: 'Bug',
        color: '#ff453a',
        preset: null,
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    tasks: [
      {
        id: 'task_today',
        title: '今天要做的事',
        notes: 'task notes for prompt',
        status: 'open',
        stage: 'doing',
        projectId: 'proj_todo',
        tagIds: ['tag_bug'],
        when: '2026-12-17',
        priority: 2,
        order: 1,
        createdAt: T1,
        updatedAt: T2,
      },
      {
        id: 'task_overdue',
        title: 'Already overdue',
        status: 'open',
        stage: 'todo',
        projectId: 'proj_todo',
        deadline: '2026-12-15',
        order: 2,
        createdAt: T1,
        updatedAt: T2,
      },
      {
        id: 'task_done',
        title: 'Finished yesterday',
        status: 'completed',
        stage: 'done',
        projectId: 'proj_todo',
        completedAt: T2,
        order: 3,
        createdAt: T1,
        updatedAt: T2,
      },
      {
        id: 'task_other',
        title: 'Other project card',
        status: 'open',
        stage: 'todo',
        projectId: 'proj_other',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    memos: [
      {
        id: 'memo_1',
        taskId: 'task_today',
        title: 'A memo',
        body: '# Secret memo body that should not leak into context',
        excerpt: 'A memo excerpt only',
        updatedAt: T2,
      },
    ],
    proposals: [
      {
        id: 'proposal_1',
        projectId: 'proj_todo',
        title: 'A proposal',
        goal: 'A goal for the proposal',
        status: 'active',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    chatMessages: [
      {
        id: 'chat_1',
        taskId: 'task_today',
        projectId: 'proj_todo',
        sender: 'user',
        content: 'private chat message should never be in context',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    agentRuns: [
      {
        id: 'run_1',
        agentId: 'agent_1',
        agentName: 'A',
        modelId: 'model_1',
        role: 'worker',
        taskType: 'coding',
        taskId: 'task_today',
        projectId: 'proj_todo',
        prompt: 'secret run prompt',
        status: 'ok',
        startedAt: T1,
        updatedAt: T1,
      },
    ],
  })

const contextFor = (library = makeLibrary(), overrides: Partial<Parameters<typeof buildAssistantContext>[0]> = {}) =>
  buildAssistantContext({
    now: NOW,
    lang: 'zh',
    view: { kind: 'project', id: 'proj_todo' },
    selectedTaskId: 'task_today',
    projects: library.projects,
    tasks: library.tasks,
    memos: library.memos,
    proposals: library.proposals,
    ...overrides,
  })

describe('buildAssistantContext / prompt', () => {
  it('collects view, project and selected task without bodies or chats', () => {
    const context = contextFor()
    expect(context.today).toBe('2026-12-17')
    expect(context.projectId).toBe('proj_todo')
    expect(context.selection).toMatchObject({ kind: 'task', id: 'task_today', label: '今天要做的事' })
    expect(JSON.stringify(context)).not.toContain('private chat')
    expect(JSON.stringify(context)).not.toContain('secret run prompt')
    expect(JSON.stringify(context)).not.toContain('task notes for prompt')
  })

  it('caps explicit refs at 8 and parses a sanitized context', () => {
    const refs = Array.from({ length: 12 }, (_, index) => ({
      kind: 'task' as const,
      id: `task_${index}`,
      label: `T${index}`,
    }))
    const context = contextFor(makeLibrary(), { refs })
    expect(context.refs).toHaveLength(8)
    expect(parseAssistantContext({ ...context, at: 'bad', today: 'nope', view: { kind: '' } }))
      .toMatchObject({ view: { kind: 'today', id: null }, locale: 'zh' })
  })

  it('builds a bounded prompt with task ids and no sensitive data', () => {
    const library = makeLibrary()
    const prompt = buildAssistantPrompt({ context: contextFor(library), library })
    expect(prompt).toContain('Local date: 2026-12-17')
    expect(prompt).toContain('Current project: TinyTodo [proj_todo]')
    expect(prompt).toContain('Selected task details: id=task_today')
    expect(prompt).toContain('task notes for prompt')
    expect(prompt).toContain('[task_today]')
    expect(prompt).toContain('[task_overdue]')
    expect(prompt).not.toContain('task_other')
    expect(prompt).not.toContain('Finished yesterday')
    expect(prompt).not.toContain('private chat message')
    expect(prompt).not.toContain('secret run prompt')
    expect(prompt).not.toContain('Secret memo body')
    expect(prompt).toContain('assistant-actions')
  })

  it('caps the visible task list at 30', () => {
    const many = normalizeLibrary({
      ...makeLibrary(),
      tasks: Array.from({ length: 80 }, (_, index) => ({
        id: `task_${index}`,
        title: `card ${index}`,
        status: 'open',
        stage: 'todo',
        projectId: 'proj_todo',
        order: index,
        createdAt: T1,
        updatedAt: T1,
      })),
    })
    const prompt = buildAssistantPrompt({
      context: contextFor(many, { selectedTaskId: null }),
      library: many,
    })
    expect(prompt).toContain('max 30')
    expect(prompt).toContain('card 0')
    expect(prompt).not.toContain(`[task_${ASSISTANT_VISIBLE_TASK_LIMIT}]`)
  })
})

describe('parseAssistantAnswer / validateAssistantAction', () => {
  it('parses a fenced JSON answer, validates actions and derives needsConfirm', () => {
    const library = makeLibrary()
    const raw = `\`\`\`json
    {
      "reply": "好的，帮你建一条。",
      "actions": [
        { "kind": "create_task", "title": "交周报", "projectId": "proj_todo", "when": "tomorrow", "priority": 2, "tagIds": ["tag_bug"] },
        { "kind": "update_task", "id": "task_today", "patch": { "deadline": "2026-12-18" } }
      ],
      "needsConfirm": true
    }
    \`\`\``
    const answer = parseAssistantAnswer(raw, library, { today: '2026-12-17' })
    expect(answer.reply).toBe('好的，帮你建一条。')
    expect(answer.needsConfirm).toBe(true)
    expect(answer.rejected).toEqual([])
    expect(answer.actions).toHaveLength(2)
    expect(answer.actions[0]).toMatchObject({
      kind: 'create_task',
      projectId: 'proj_todo',
      when: '2026-12-18',
      priority: 2,
      tagIds: ['tag_bug'],
    })
  })

  it('drops invalid actions without throwing and falls back to text', () => {
    const library = makeLibrary()
    const answer = parseAssistantAnswer(
      JSON.stringify({
        reply: '试一下',
        actions: [
          { kind: 'delete_task', id: 'task_today' },
          { kind: 'update_task', id: 'task_missing', patch: { title: 'x' } },
          { kind: 'create_task', title: 'bad', projectId: 'proj_missing' },
          { kind: 'create_task', title: 'bad priority', priority: 9 },
          { kind: 'open_uri', uri: 'https://not-todo.example' },
        ],
      }),
      library,
    )
    expect(answer.actions).toEqual([])
    expect(answer.needsConfirm).toBe(false)
    expect(answer.rejected).toHaveLength(5)
    expect(parseAssistantAnswer('just plain text', library)).toMatchObject({
      reply: 'just plain text',
      actions: [],
      needsConfirm: false,
    })
  })

  it('validates every whitelisted action kind against the library', () => {
    const library = makeLibrary()
    expect(
      validateAssistantAction(
        { kind: 'update_task', id: 'task_today', patch: { stage: 'done' } },
        library,
      ),
    ).toMatchObject({ ok: true, action: { kind: 'update_task', id: 'task_today' } })
    expect(
      validateAssistantAction({ kind: 'complete_task', id: 'task_today' }, library),
    ).toMatchObject({ ok: true, action: { kind: 'complete_task', completed: true } })
    expect(
      validateAssistantAction(
        { kind: 'create_memo', taskId: 'task_today', title: '结论', body: '正文' },
        library,
      ),
    ).toMatchObject({ ok: true, action: { kind: 'create_memo', taskId: 'task_today' } })
    expect(
      validateAssistantAction({ kind: 'open_uri', uri: 'tiny-todo://today' }, library),
    ).toMatchObject({ ok: true })
    expect(validateAssistantAction({ kind: 'create_task', title: '' }, library).ok).toBe(false)
    expect(
      validateAssistantAction(
        { kind: 'update_task', id: 'task_today', patch: { stage: 'nope' } },
        library,
      ).ok,
    ).toBe(false)
    expect(
      validateAssistantAction(
        { kind: 'create_task', title: 'x', tagIds: ['tag_missing'] },
        library,
      ).ok,
    ).toBe(false)
  })
})

describe('applyAssistantActions / undo', () => {
  it('applies creates, updates, completion and memos, then restores via undo', () => {
    const library = makeLibrary()
    let sequence = 0
    const idFor = (prefix: string) => `${prefix}_new_${++sequence}`
    const actions: AssistantAction[] = [
      {
        kind: 'create_task',
        title: '新任务',
        notes: '',
        projectId: 'proj_todo',
        when: '2026-12-17',
        deadline: null,
        priority: 1,
        tagIds: ['tag_bug'],
      },
      { kind: 'update_task', id: 'task_today', patch: { priority: 3, deadline: '2026-12-20' } },
      { kind: 'complete_task', id: 'task_overdue', completed: true },
      { kind: 'create_memo', taskId: 'task_today', title: 'Note', body: '# A memo' },
    ]
    const outcome = applyAssistantActions(library, actions, {
      now: '2026-12-17T03:00:00.000Z',
      idFor,
    })
    expect(outcome.results.map((result) => result.kind)).toEqual([
      'create_task',
      'update_task',
      'complete_task',
      'create_memo',
    ])
    expect(outcome.library.tasks.find((task) => task.id === 'task_new_1')).toMatchObject({
      title: '新任务',
      projectId: 'proj_todo',
      when: '2026-12-17',
      priority: 1,
      tagIds: ['tag_bug'],
    })
    expect(outcome.library.tasks.find((task) => task.id === 'task_today')).toMatchObject({
      priority: 3,
      deadline: '2026-12-20',
    })
    expect(outcome.library.tasks.find((task) => task.id === 'task_overdue')).toMatchObject({
      status: 'completed',
      stage: 'done',
    })
    const memo = outcome.library.memos.find((item) => item.id === 'memo_new_2')
    expect(memo).toMatchObject({ taskId: 'task_today', body: '# A memo', bodyLoaded: true })

    const restored = applyAssistantUndo(outcome.library, outcome.undo, {
      now: '2026-12-17T04:00:00.000Z',
    })
    expect(restored.tasks.find((task) => task.id === 'task_new_1')).toBeUndefined()
    expect(restored.tasks.find((task) => task.id === 'task_today')?.priority).toBe(2)
    expect(restored.tasks.find((task) => task.id === 'task_overdue')?.status).toBe('open')
    expect(restored.memos.find((item) => item.id === 'memo_new_2')).toBeUndefined()
  })

  it('handles open_uri without touching the library', () => {
    const library = makeLibrary()
    const outcome = applyAssistantActions(library, [{ kind: 'open_uri', uri: 'tiny-todo://today' }])
    expect(outcome.results).toEqual([{ kind: 'open_uri', ok: true, uri: 'tiny-todo://today' }])
    expect(outcome.undo).toEqual([])
    expect(outcome.library.tasks).toHaveLength(library.tasks.length)
  })
})

describe('local deterministic commands', () => {
  const projects = [{ id: 'proj_todo', key: 'tinytodo', title: 'TinyTodo' }]

  it('recognizes quick prompts and navigation', () => {
    expect(parseAssistantLocalCommand('总结过期任务', projects)).toEqual({
      kind: 'quick_prompt',
      id: 'overdue',
    })
    expect(parseAssistantLocalCommand('plan tomorrow', projects)).toEqual({
      kind: 'quick_prompt',
      id: 'tomorrow',
    })
    expect(parseAssistantLocalCommand('打开今天', projects)).toMatchObject({
      kind: 'navigate',
      uri: 'tiny-todo://today',
    })
    expect(parseAssistantLocalCommand('open tinytodo', projects)).toMatchObject({
      kind: 'navigate',
      uri: 'tiny-todo://projects/tinytodo',
    })
    expect(parseAssistantLocalCommand('go to inbox', projects)).toMatchObject({
      kind: 'navigate',
      uri: 'tiny-todo://inbox',
    })
  })

  it('recognizes capture phrases and quick-add tokens without stealing questions', () => {
    expect(parseAssistantLocalCommand('记一下 明天 交周报', projects)).toEqual({
      kind: 'capture',
      text: '明天 交周报',
    })
    expect(parseAssistantLocalCommand('明天提醒我交周报', projects)).toEqual({
      kind: 'capture',
      text: '明天 交周报',
    })
    expect(parseAssistantLocalCommand('明天下午 给 Acme 交报价单 #Acme @planning !!', projects)).toEqual({
      kind: 'capture',
      text: '明天下午 给 Acme 交报价单 #Acme @planning !!',
    })
    expect(parseAssistantLocalCommand('今天有什么？', projects)).toBeNull()
    expect(parseAssistantLocalCommand('what is overdue?', projects)).toEqual({
      kind: 'quick_prompt',
      id: 'overdue',
    })
  })

  it('preserves line breaks in multi-line capture input', () => {
    expect(
      parseAssistantLocalCommand('记一下 明天 交周报\n第二行 细节\n- 列表项', projects),
    ).toEqual({
      kind: 'capture',
      text: '明天 交周报\n第二行 细节\n- 列表项',
    })
    expect(parseAssistantLocalCommand('add task First line\n   Second line', projects)).toEqual({
      kind: 'capture',
      text: 'First line\nSecond line',
    })
    expect(parseAssistantLocalCommand('明天提醒我交周报\n提醒我 别忘带伞', projects)).toEqual({
      kind: 'capture',
      text: '明天 交周报\n别忘带伞',
    })
  })

  it('parses the Chinese time-of-day capture with project, tag and priority', () => {
    const parsed = parseQuickAdd('明天下午 给 Acme 交报价单 #Acme @planning !!', {
      projects: [
        { id: 'proj_acme', key: 'acme', title: 'Acme' } as never,
      ],
      tags: [],
    })
    expect(parsed.title).toBe('给 Acme 交报价单')
    expect(parsed.projectId).toBe('proj_acme')
    expect(parsed.when).toBe(dayKey(new Date(Date.now() + 86_400_000)))
    expect(parsed.priority).toBe(2)
    expect(parsed.newTags).toEqual(['planning'])
  })
})

describe('global assistant local capture', () => {
  it('creates a task with a short title and full multi-line notes without a model call', async () => {
    store.dispatch(entitiesActions.hydrate(normalizeLibrary({ version: 17, tasks: [] })))
    try {
      await askAssistant('记一下 明天 交周报\n第二行 细节\n- 列表项')
      const tasks = Object.values(store.getState().entities.tasks.entities).filter(
        (task): task is NonNullable<typeof task> => Boolean(task),
      )
      expect(tasks).toHaveLength(1)
      expect(tasks[0]?.title).toBe('交周报')
      expect(tasks[0]?.notes).toBe('明天 交周报\n第二行 细节\n- 列表项')
      expect(tasks[0]?.when).toBe(dayKey(new Date(Date.now() + 86_400_000)))
      expect(store.getState().ui.assistant.status).toBe('ok')
      expect(store.getState().ui.assistant.reply).toContain('交周报')
    } finally {
      store.dispatch(entitiesActions.hydrate(normalizeLibrary({ version: 17, tasks: [] })))
    }
  })

  it('captures a multi-line reminder whose first line is metadata only', async () => {
    store.dispatch(entitiesActions.hydrate(normalizeLibrary({ version: 17, tasks: [] })))
    try {
      await askAssistant('提醒我 明天\n买牛奶')
      const tasks = Object.values(store.getState().entities.tasks.entities).filter(
        (task): task is NonNullable<typeof task> => Boolean(task),
      )
      expect(tasks).toHaveLength(1)
      expect(tasks[0]?.title).toBe('买牛奶')
      expect(tasks[0]?.notes).toBe('明天\n买牛奶')
      expect(tasks[0]?.when).toBe(dayKey(new Date(Date.now() + 86_400_000)))
      expect(store.getState().ui.assistant.status).toBe('ok')
      expect(store.getState().ui.assistant.reply).toContain('买牛奶')
    } finally {
      store.dispatch(entitiesActions.hydrate(normalizeLibrary({ version: 17, tasks: [] })))
    }
  })
})

describe('P1 streaming answer / history / settings helpers', () => {
  it('parses a natural reply with an assistant-actions fence and hides the fence while streaming', () => {
    const library = makeLibrary()
    const raw = `今天有 2 条未完成，其中 1 条过期。\n\n\`\`\`assistant-actions\n[{"kind":"update_task","id":"task_today","patch":{"priority":3}}]\n\`\`\``
    expect(visibleAssistantReply(raw)).toBe('今天有 2 条未完成，其中 1 条过期。')
    const answer = parseAssistantAnswer(raw, library)
    expect(answer.reply).toBe('今天有 2 条未完成，其中 1 条过期。')
    expect(answer.actions).toEqual([
      { kind: 'update_task', id: 'task_today', patch: { priority: 3 } },
    ])
    expect(answer.needsConfirm).toBe(true)
    expect(answer.rejected).toEqual([])
  })

  it('keeps recent history bounded and appends exchanges', () => {
    const history = Array.from({ length: 8 }, (_, index) => ({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      text: `turn ${index}`,
    }))
    expect(normalizeAssistantHistory(history).map((turn) => turn.text)).toEqual([
      'turn 2',
      'turn 3',
      'turn 4',
      'turn 5',
      'turn 6',
      'turn 7',
    ])
    const next = appendAssistantHistory([], ' 你好 ', ' 嗨 ')
    expect(next).toEqual([
      { role: 'user', text: '你好' },
      { role: 'assistant', text: '嗨' },
    ])
  })

  it('normalizes assistant settings', () => {
    expect(normalizeAssistantSettings({ enabled: false, allowWrites: false })).toEqual({
      enabled: false,
      allowWrites: false,
      readAloud: false,
      hotkeyEnabled: true,
      hotkey: 'alt+space',
      proactive: false,
    })
    const patched = applyAssistantSettingsPatch(normalizeAssistantSettings(null), {
      allowWrites: false,
      readAloud: true,
    })
    expect(patched).toMatchObject({
      allowWrites: false,
      readAloud: true,
      hotkey: 'alt+space',
      proactive: false,
    })
  })
})
