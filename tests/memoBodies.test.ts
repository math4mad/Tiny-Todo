import { describe, expect, it } from 'vitest'
import {
  memoExcerpt,
  memoSummary,
  mergeLibraries,
  normalizeLibrary,
  withMemoSummaries,
} from '../src/shared/library'
import type { Library, Memo } from '../src/shared/types'

const library = (raw: Record<string, unknown> = {}): Library =>
  normalizeLibrary({ version: 13, ...raw })

const memo = (overrides: Partial<Memo> = {}): Memo =>
  library({
    memos: [
      {
        id: 'memo_1',
        taskId: 'task_1',
        title: '结论',
        body: '# 可行\n先做只读',
        updatedAt: '2026-01-01T00:00:00.000Z',
        ...overrides,
      },
    ],
  }).memos[0]

describe('memoExcerpt', () => {
  it('strips heading and list markers and folds the lines', () => {
    expect(memoExcerpt('# 标题\n\n- **要点** 一\n- 要点二')).toBe('标题 要点 一 要点二')
  })

  it('drops fenced code and image targets, keeps link text', () => {
    expect(memoExcerpt('看 [文档](https://x.dev) 和 ![图](a.png)\n```js\ncode\n```')).toBe(
      '看 文档 和',
    )
  })

  it('cuts a long body at the limit', () => {
    expect(memoExcerpt('x'.repeat(300), 10)).toBe(`${'x'.repeat(10)}…`)
  })

  it('is empty for an empty body', () => {
    expect(memoExcerpt('')).toBe('')
  })
})

describe('memo summaries', () => {
  it('normalize keeps the body and derives the preview', () => {
    const row = memo()
    expect(row.bodyLoaded).toBe(true)
    expect(row.body).toBe('# 可行\n先做只读')
    expect(row.excerpt).toBe('可行 先做只读')
  })

  it('memoSummary drops the body but keeps the preview', () => {
    const summary = memoSummary(memo())
    expect(summary.body).toBe('')
    expect(summary.bodyLoaded).toBe(false)
    expect(summary.excerpt).toBe('可行 先做只读')
  })

  it('a summary survives normalize without inventing a body', () => {
    const summary = library({ memos: [{ ...memoSummary(memo()) }] }).memos[0]
    expect(summary.body).toBe('')
    expect(summary.bodyLoaded).toBe(false)
    expect(summary.excerpt).toBe('可行 先做只读')
  })

  it('withMemoSummaries trims every memo except the ones the caller holds', () => {
    const full = library({
      memos: [memo(), { ...memo({ id: 'memo_2', body: '二' }), body: '二' }],
    })
    const trimmed = withMemoSummaries(full)
    expect(trimmed.memos.every((row) => !row.bodyLoaded && row.body === '')).toBe(true)

    const kept = withMemoSummaries(full, library({ memos: [memo()] }))
    expect(kept.memos[0].bodyLoaded).toBe(true)
    expect(kept.memos[0].body).toBe('# 可行\n先做只读')
    expect(kept.memos[1].bodyLoaded).toBe(false)
  })
})

describe('mergeLibraries keeps memo bodies', () => {
  it('a newer summary does not blank the body it left behind', () => {
    const disk = library({ memos: [memo()] })
    const page = library({
      memos: [{ ...memoSummary(memo()), pinned: true, updatedAt: '2026-02-02T00:00:00.000Z' }],
    })
    const merged = mergeLibraries(disk, page).memos[0]
    expect(merged.pinned).toBe(true)
    expect(merged.updatedAt).toBe('2026-02-02T00:00:00.000Z')
    expect(merged.bodyLoaded).toBe(true)
    expect(merged.body).toBe('# 可行\n先做只读')
  })

  it('an equal stamp takes the row that still has the body', () => {
    const merged = mergeLibraries(
      library({ memos: [memo()] }),
      library({ memos: [memoSummary(memo())] }),
    ).memos[0]
    expect(merged.bodyLoaded).toBe(true)
    expect(merged.body).toBe('# 可行\n先做只读')
  })

  it('two summaries merge without inventing a body', () => {
    const merged = mergeLibraries(
      library({ memos: [memoSummary(memo())] }),
      library({ memos: [{ ...memoSummary(memo()), pinned: true, updatedAt: '2026-02-02T00:00:00.000Z' }] }),
    ).memos[0]
    expect(merged.pinned).toBe(true)
    expect(merged.bodyLoaded).toBe(false)
    expect(merged.excerpt).toBe('可行 先做只读')
  })
})
