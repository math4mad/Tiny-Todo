import { describe, expect, it } from 'vitest'
import { mergeLibraries, normalizeLibrary } from '../src/shared/library'
import {
  commentsForTask,
  createReviewComment,
  hasCommentDelta,
  normalizeCommentDelta,
  normalizeReviewComment,
  openCommentCount,
  resolveReviewComment,
} from '../src/shared/reviewComments'
import { applyProjectBoard, parseProjectBoard, projectBoardFrom, serializeProjectBoard } from '../src/shared/projectBoard'
import { handleComments } from '../backend/mcp/tools/comments'
import { ASSISTANT_READ_ONLY_TOOLS } from '../backend/mcp/dispatch'
import { RpcToolError } from '../backend/mcp/types'
import type { Json, McpOptions, McpStore, ToolCallContext } from '../backend/mcp/types'
import type { Library, ReviewComment } from '../src/shared/types'

const T1 = '2026-12-19T08:00:00.000Z'
const T2 = '2026-12-19T09:00:00.000Z'

function library(raw: Record<string, unknown> = {}): Library {
  return normalizeLibrary({
    projects: [{ id: 'p1', key: 'p1', title: 'P1', color: '#6d5efc' }],
    tasks: [
      {
        id: 't1',
        title: 'Task 1',
        projectId: 'p1',
        status: 'open',
        stage: 'doing',
        updatedAt: T1,
      },
    ],
    ...raw,
  })
}

const comment = (extra: Record<string, unknown> = {}): ReviewComment => ({
  id: 'comment_1',
  projectId: 'p1',
  taskId: 't1',
  proposalId: null,
  parentId: null,
  anchor: { kind: 'checklist-item', id: 'c1', label: 'tests pass' },
  body: 'Please add the missing test',
  status: 'open',
  author: 'human',
  resolution: null,
  createdAt: T1,
  updatedAt: T1,
  deletedAt: null,
  ...extra,
})

const textOf = (result: Json | null) => {
  const content = (result as { content: { text: string }[] }).content
  return JSON.parse(content[0].text) as Record<string, unknown>
}

function makeContext(lib: Library, name: string, args: Json) {
  let current = lib
  const store: McpStore = {
    read: async () => current,
    write: async (mutate) => {
      current = mutate(current)
      return current
    },
  }
  const options: McpOptions = { store, token: 't', apiToken: 'a', port: 0, version: 'test' }
  const ctx: ToolCallContext = {
    name,
    args,
    library: current,
    stamp: T2,
    store,
    options,
    log: () => {},
  }
  return { ctx, read: () => current }
}

describe('review comment helpers', () => {
  it('creates and normalizes anchored comments with limits', () => {
    const created = createReviewComment({
      id: 'c1',
      projectId: 'p1',
      taskId: 't1',
      anchor: { kind: 'diff-file', id: 'src/a.ts', label: 'src/a.ts' },
      body: '  look here  ',
      author: 'agent',
      at: T1,
    })
    expect(created).toMatchObject({
      id: 'c1',
      status: 'open',
      author: 'agent',
      body: 'look here',
      resolution: null,
      deletedAt: null,
    })
    expect(created.anchor).toEqual({ kind: 'diff-file', id: 'src/a.ts', label: 'src/a.ts' })

    const normalized = normalizeReviewComment({
      id: 'c2',
      taskId: 't1',
      body: 'x'.repeat(5000),
      anchor: { kind: 'bogus', label: 'y' },
      status: 'resolved', // no resolution → falls back to open
      author: 'weird',
      createdAt: T1,
    })
    expect(normalized.anchor.kind).toBe('task-notes')
    expect(normalized.body.length).toBe(4000)
    expect(normalized.author).toBe('human')
    expect(normalized.status).toBe('open')
  })

  it('resolves with a delta, requires at least one delta field, and lists/ counts open comments', () => {
    expect(hasCommentDelta(normalizeCommentDelta({}))).toBe(false)
    expect(hasCommentDelta(normalizeCommentDelta({ evidenceAdded: true }))).toBe(true)
    expect(hasCommentDelta(normalizeCommentDelta({ commit: 'abc' }))).toBe(true)

    const resolved = resolveReviewComment(comment(), {
      resolvedBy: 'agent',
      note: 'added test',
      delta: normalizeCommentDelta({ commit: 'abc1234', checklistChanged: true }),
      at: T2,
    })
    expect(resolved.status).toBe('resolved')
    expect(resolved.resolution).toMatchObject({
      resolvedBy: 'agent',
      note: 'added test',
      delta: { commit: 'abc1234', checklistChanged: true },
      resolvedAt: T2,
    })
    const records = [
      comment({ id: 'c1', status: 'open', createdAt: T1 }),
      comment({ id: 'c2', status: 'resolved', resolution: resolved.resolution, createdAt: T2 }),
      comment({ id: 'c3', status: 'open', taskId: 't2', createdAt: T2 }),
      comment({ id: 'c4', status: 'open', deletedAt: T2, createdAt: T2 }),
    ]
    expect(commentsForTask(records, 't1').map((item) => item.id)).toEqual(['c1', 'c2'])
    expect(openCommentCount(records, 't1')).toBe(1)
  })

  it('merges by id LWW and travels through board.json with projectId remap', () => {
    const base = library({
      version: 18,
      reviewComments: [comment({ id: 'c1', body: 'old', updatedAt: T1 })],
      resolutions: [],
    })
    const incoming = library({
      version: 18,
      reviewComments: [
        comment({ id: 'c1', body: 'new', updatedAt: T2 }),
        comment({ id: 'c2', body: 'second', updatedAt: T2 }),
      ],
      resolutions: [],
    })
    const merged = mergeLibraries(base, incoming)
    expect(merged.reviewComments.map((item) => `${item.id}:${item.body}`)).toEqual([
      'c1:new',
      'c2:second',
    ])

    const source = library({
      version: 18,
      reviewComments: [
        comment({ id: 'c1', updatedAt: T2 }),
        comment({ id: 'c2', projectId: 'p_other', taskId: null, updatedAt: T2 }),
      ],
      resolutions: [],
    })
    const board = projectBoardFrom(source, 'p1')!
    expect(board.reviewComments).toHaveLength(1)
    expect(board.reviewComments[0].projectId).toBe('p1')
    const roundTrip = parseProjectBoard(JSON.parse(serializeProjectBoard(board)))
    expect(roundTrip?.reviewComments[0].id).toBe('c1')

    const fresh = normalizeLibrary({
      projects: [{ id: 'p_new', key: 'p1', title: 'P1', color: '#6d5efc' }],
      version: 18,
    })
    const result = applyProjectBoard(fresh, board, 'p_new', { now: T2 })
    expect(result.imported.reviewComments).toBe(1)
    expect(result.library.reviewComments[0]).toMatchObject({
      id: 'c1',
      projectId: 'p_new',
    })
    const again = applyProjectBoard(result.library, board, 'p_new', { now: T2 })
    expect(again.library.reviewComments).toHaveLength(1)
  })
})

describe('review comment MCP tools', () => {
  it('adds, lists and resolves a comment with a delta', async () => {
    const lib = library()
    const added = makeContext(lib, 'add_review_comment', {
      taskId: 't1',
      anchor: { kind: 'checklist-item', id: 'c1', label: 'tests pass' },
      body: 'Please add the missing test',
    })
    const addPayload = textOf(await handleComments(added.ctx))
    expect(addPayload.ok).toBe(true)
    const created = addPayload.comment as ReviewComment
    expect(created).toMatchObject({
      projectId: 'p1',
      taskId: 't1',
      author: 'agent',
      status: 'open',
      anchor: { kind: 'checklist-item', id: 'c1' },
    })

    const listed = textOf(
      await handleComments({
        ...makeContext(added.read(), 'list_review_comments', {
          taskId: 't1',
          status: 'open',
        }).ctx,
      }),
    ) as { count: number; comments: ReviewComment[] }
    expect(listed.count).toBe(1)
    expect(listed.comments[0].id).toBe(created.id)

    const emptyDelta = makeContext(added.read(), 'resolve_review_comment', {
      id: created.id,
      resolutionNote: 'fixed',
      delta: {},
    })
    await expect(handleComments(emptyDelta.ctx)).rejects.toBeInstanceOf(RpcToolError)

    const resolvedCtx = makeContext(added.read(), 'resolve_review_comment', {
      id: created.id,
      resolutionNote: 'added test in commit abc',
      delta: { commit: 'abc1234', checklistChanged: true },
    })
    const resolvedPayload = textOf(await handleComments(resolvedCtx.ctx))
    expect(resolvedPayload.comment).toMatchObject({
      status: 'resolved',
      resolution: {
        resolvedBy: 'agent',
        note: 'added test in commit abc',
        delta: { commit: 'abc1234', checklistChanged: true },
      },
    })
    const again = makeContext(resolvedCtx.read(), 'resolve_review_comment', {
      id: created.id,
      resolutionNote: 'again',
      delta: { evidenceAdded: true },
    })
    await expect(handleComments(again.ctx)).rejects.toBeInstanceOf(RpcToolError)
  })

  it('rejects invalid comments, unknown targets and filters by project', async () => {
    const lib = library()
    const badBody = makeContext(lib, 'add_review_comment', {
      taskId: 't1',
      anchor: { kind: 'checklist-item', id: 'c1' },
      body: '   ',
    })
    await expect(handleComments(badBody.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const badAnchor = makeContext(lib, 'add_review_comment', {
      taskId: 't1',
      anchor: { kind: 'bogus' },
      body: 'hi',
    })
    await expect(handleComments(badAnchor.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const noTarget = makeContext(lib, 'add_review_comment', {
      anchor: { kind: 'task-notes' },
      body: 'hi',
    })
    await expect(handleComments(noTarget.ctx)).rejects.toBeInstanceOf(RpcToolError)
    const unknownProject = makeContext(lib, 'list_review_comments', { project: 'nope' })
    await expect(handleComments(unknownProject.ctx)).rejects.toBeInstanceOf(RpcToolError)
    expect([...ASSISTANT_READ_ONLY_TOOLS]).toContain('list_review_comments')
  })
})
