import { describe, expect, it } from 'vitest'
import {
  CHAT_CONTEXT_DRAG_MIME,
  MAX_CHAT_CONTEXT_PROMPT_CHARS,
  MAX_CHAT_CONTEXT_REFS,
  buildChatContextPromptBlock,
  chatContextLabel,
  chatContextRefFromUri,
  chatContextUri,
  consumeChatContextLinks,
  memoChatContextRef,
  mergeChatContextRefs,
  normalizeChatContextRef,
  normalizeChatContextRefs,
  projectChatContextRef,
  proposalChatContextRef,
  taskChatContextRef,
} from '../src/shared/chatContext'
import { makeMemo, makeProject, makeTask } from '../src/lib/tasks'
import { areaUri, buildTodoRouteUri, memoUri, proposalUri, taskUri, viewUri } from '../src/shared/uri'
import type { Memo, Project, Proposal, Task } from '../src/shared/types'
import { uiActions, uiReducer } from '../src/store/uiSlice'

const project = makeProject({ id: 'proj_1', key: 'alpha', title: 'Alpha', notes: 'Project notes' }) as Project
const otherProject = makeProject({ id: 'proj_2', key: 'beta', title: 'Beta' }) as Project
const task = makeTask({
  id: 'task_1',
  title: 'Fix chat',
  projectId: project.id,
  notes: 'Task notes',
  when: '2026-12-16',
  stage: 'doing',
}) as Task
const approvalTask = makeTask({
  id: 'task_2',
  title: 'Ship proposal',
  projectId: project.id,
  proposalId: 'proposal_1',
  status: 'completed',
}) as Task
const memo = makeMemo({
  id: 'memo_1',
  taskId: task.id,
  title: 'Chat notes',
  body: '# Notes\n\nRemember the context chips.',
}) as Memo
const proposal = {
  id: 'proposal_1',
  projectId: project.id,
  title: 'Chat proposal',
  goal: 'Bring task context into chat',
  status: 'active',
  sourceLinks: [],
  parentProposalId: null,
  order: 0,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
} as Proposal
const sources = {
  projects: [project, otherProject],
  tasks: [task, approvalTask],
  memos: [memo],
  proposals: [proposal],
}

describe('chatContext: URI → ref', () => {
  it('converts task / proposal / memo / project links with snapshot labels', () => {
    const taskLink = taskUri(project, task.id)
    expect(chatContextRefFromUri(taskLink, sources)).toEqual({
      kind: 'task',
      id: task.id,
      label: 'Fix chat',
      uri: taskLink,
    })
    const proposalLink = proposalUri(project, proposal.id)
    expect(chatContextRefFromUri(proposalLink, sources)).toEqual({
      kind: 'proposal',
      id: proposal.id,
      label: 'Chat proposal',
      uri: proposalLink,
    })
    const memoLink = memoUri(memo.id)
    expect(chatContextRefFromUri(memoLink, sources)).toEqual({
      kind: 'memo',
      id: memo.id,
      label: 'Chat notes',
      uri: memoLink,
    })
    const projectLink = buildTodoRouteUri({ kind: 'project', project: 'alpha' })
    expect(chatContextRefFromUri(projectLink, sources)).toEqual({
      kind: 'project',
      id: project.id,
      label: 'Alpha',
      uri: projectLink,
    })
  })

  it('ignores non-context todo routes and non-todo strings', () => {
    expect(chatContextRefFromUri(viewUri('today'), sources)).toBeNull()
    expect(chatContextRefFromUri(areaUri('area_1'), sources)).toBeNull()
    expect(chatContextRefFromUri('https://example.com', sources)).toBeNull()
    expect(chatContextRefFromUri('tiny-todo://nonsense', sources)).toBeNull()
  })

  it('builds refs directly from entities and resolves labels/uris', () => {
    expect(taskChatContextRef(task, project)).toEqual({
      kind: 'task',
      id: task.id,
      label: task.title,
      uri: taskUri(project, task.id),
    })
    expect(proposalChatContextRef(proposal, project).uri).toBe(proposalUri(project, proposal.id))
    expect(memoChatContextRef(memo).label).toBe('Chat notes')
    expect(projectChatContextRef(project).uri).toBe('tiny-todo://projects/alpha')

    expect(chatContextLabel({ kind: 'task', id: task.id }, sources)).toBe('Fix chat')
    expect(chatContextLabel({ kind: 'proposal', id: proposal.id }, sources)).toBe('Chat proposal')
    expect(chatContextLabel({ kind: 'memo', id: memo.id }, sources)).toBe('Chat notes')
    expect(chatContextLabel({ kind: 'project', id: project.id }, sources)).toBe('Alpha')
    expect(chatContextLabel({ kind: 'memo', id: 'memo_missing' }, sources)).toBe('memo_missing')
    expect(chatContextUri({ kind: 'project', id: project.id }, sources)).toBe('tiny-todo://projects/alpha')
    expect(chatContextUri({ kind: 'task', id: 'task_gone' }, sources)).toBe('tiny-todo://tasks/task_gone')
  })
})

describe('chatContext: paste / merge', () => {
  it('pulls context links out of pasted text and leaves other todo links as text', () => {
    const text = `看下 [Fix chat](${taskUri(project, task.id)}) 和 ${memoUri(memo.id)}\n还有 ${viewUri('today')}`
    const consumed = consumeChatContextLinks(text, sources)
    expect(consumed.refs.map((ref) => `${ref.kind}:${ref.id}`)).toEqual([
      'task:task_1',
      'memo:memo_1',
    ])
    expect(consumed.text).toBe('看下 和\n还有 tiny-todo://today')
  })

  it('leaves text untouched when there is no context link', () => {
    expect(consumeChatContextLinks('plain text', sources)).toEqual({ refs: [], text: 'plain text' })
    expect(consumeChatContextLinks(viewUri('today'), sources)).toEqual({
      refs: [],
      text: 'tiny-todo://today',
    })
  })

  it('dedupes and caps at MAX_CHAT_CONTEXT_REFS', () => {
    const refs = Array.from({ length: MAX_CHAT_CONTEXT_REFS + 3 }, (_, index) =>
      normalizeChatContextRef({ kind: 'task', id: `task_${index}`, label: `T${index}` })!,
    )
    expect(mergeChatContextRefs(refs, refs)).toHaveLength(MAX_CHAT_CONTEXT_REFS)
    expect(
      mergeChatContextRefs(
        [{ kind: 'task', id: 'task_1', label: 'first' }],
        [{ kind: 'task', id: 'task_1', label: 'second' }, { kind: 'memo', id: 'memo_1' }],
      ),
    ).toEqual([
      { kind: 'task', id: 'task_1', label: 'first' },
      { kind: 'memo', id: 'memo_1' },
    ])
  })

  it('normalizes dirty payloads: invalid kinds, long labels, bad URIs, duplicates', () => {
    expect(normalizeChatContextRef({ kind: 'view', id: 'today' })).toBeNull()
    expect(normalizeChatContextRef({ kind: 'task', id: '   ' })).toBeNull()
    expect(
      normalizeChatContextRef({
        kind: 'task',
        id: ' task_1 ',
        label: `  ${'x'.repeat(200)}  `,
        uri: 'javascript:alert(1)',
      }),
    ).toEqual({ kind: 'task', id: 'task_1', label: 'x'.repeat(120) })
    expect(
      normalizeChatContextRefs([
        { kind: 'task', id: 'task_1' },
        { kind: 'task', id: 'task_1', label: 'dupe' },
        { kind: 'bogus', id: 'x' },
      ]),
    ).toEqual([{ kind: 'task', id: 'task_1' }])
    expect(normalizeChatContextRefs([])).toBeUndefined()
    expect(normalizeChatContextRefs('nope')).toBeUndefined()
    expect(CHAT_CONTEXT_DRAG_MIME).toContain('tiny-todo-context')
  })
})

describe('chatContext: prompt block', () => {
  it('renders task, proposal, memo and project sections', () => {
    const block = buildChatContextPromptBlock(
      [
        taskChatContextRef(task, project),
        proposalChatContextRef(proposal, project),
        memoChatContextRef(memo),
        projectChatContextRef(project),
      ],
      sources,
    )
    expect(block).toContain('### 待办：Fix chat')
    expect(block).toContain('Task notes')
    expect(block).toContain('### 提案：Chat proposal')
    expect(block).toContain('Bring task context into chat')
    expect(block).toContain('1/1 完成（100%）')
    expect(block).toContain('Ship proposal')
    expect(block).toContain('### 备忘录：Chat notes')
    expect(block).toContain('Remember the context chips')
    expect(block).toContain('### 项目：Alpha')
    expect(block).toContain('Project notes')
    expect(block).toContain('Fix chat')
  })

  it('skips deleted / missing refs and returns empty when nothing resolves', () => {
    expect(
      buildChatContextPromptBlock(
        [{ kind: 'task', id: 'task_gone' }, { kind: 'proposal', id: 'proposal_gone' }],
        sources,
      ),
    ).toBe('')
    expect(buildChatContextPromptBlock([], sources)).toBe('')
    expect(
      buildChatContextPromptBlock(
        [{ kind: 'task', id: task.id }],
        { ...sources, tasks: [{ ...task, deletedAt: '2026-12-16T00:00:00.000Z' }] },
      ),
    ).toBe('')
  })

  it('caps the total prompt block size', () => {
    const bigMemo = makeMemo({
      id: 'memo_big',
      taskId: task.id,
      title: 'Big',
      body: 'a'.repeat(MAX_CHAT_CONTEXT_PROMPT_CHARS * 2),
    }) as Memo
    const block = buildChatContextPromptBlock([{ kind: 'memo', id: bigMemo.id }], {
      ...sources,
      memos: [bigMemo],
    })
    expect(block.length).toBeLessThanOrEqual(MAX_CHAT_CONTEXT_PROMPT_CHARS + 1)
    expect(block.endsWith('…')).toBe(true)
  })
})

describe('chat context prelude state', () => {
  const initial = uiReducer(undefined, { type: '@@init' })

  it('openProjectChat carries context refs to the project chat', () => {
    const state = uiReducer(
      initial,
      uiActions.openProjectChat({
        projectId: project.id,
        text: '',
        contextRefs: [{ kind: 'task', id: task.id, label: task.title }],
      }),
    )
    expect(state.view).toEqual({ kind: 'project', id: project.id })
    expect(state.projectTabs[project.id]).toBe('chat')
    expect(state.chatPrelude).toEqual({
      key: `project:${project.id}`,
      text: '',
      contextRefs: [{ kind: 'task', id: task.id, label: task.title }],
    })
  })

  it('queueChatPrelude normalizes refs and can target a task thread', () => {
    const state = uiReducer(
      initial,
      uiActions.queueChatPrelude({
        key: `task:${task.id}`,
        text: '',
        contextRefs: [
          { kind: 'proposal', id: proposal.id, label: proposal.title },
          { kind: 'bogus' as never, id: 'x' },
        ],
      }),
    )
    expect(state.chatPrelude).toEqual({
      key: `task:${task.id}`,
      text: '',
      contextRefs: [{ kind: 'proposal', id: proposal.id, label: proposal.title }],
    })
  })
})
