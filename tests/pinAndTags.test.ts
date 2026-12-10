import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { sortByOrder } from '../src/store/selectors/views'
import {
  makeStarterTags,
  presetTagAdoptions,
  presetTagRelabels,
  TAG_PRESETS,
} from '../src/lib/tagPresets'
import { translate } from '../src/i18n/translations'
import type { Lang } from '../src/i18n/translations'
import type { Task } from '../src/shared/types'

const task = (overrides: Partial<Task> = {}): Task => ({
  id: 'task_1',
  title: 't',
  notes: '',
  status: 'open',
  stage: 'todo',
  projectId: null,
  tagIds: [],
  when: null,
  deadline: null,
  priority: 0,
  checklist: [],
  repeat: null,
  pinned: false,
  order: 1,
  commit: '',
  machine: '',
  model: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  completedAt: null,
  deletedAt: null,
  ...overrides,
})

describe('sortByOrder', () => {
  it('keeps the manual order when nothing is pinned', () => {
    const sorted = sortByOrder([task({ id: 'b', order: 2 }), task({ id: 'a', order: 1 })])
    expect(sorted.map((item) => item.id)).toEqual(['a', 'b'])
  })

  it('puts pinned tasks above the rest, whatever their order', () => {
    const sorted = sortByOrder([
      task({ id: 'a', order: 1 }),
      task({ id: 'p', order: 99, pinned: true }),
      task({ id: 'b', order: 2 }),
    ])
    expect(sorted.map((item) => item.id)).toEqual(['p', 'a', 'b'])
  })

  it('pinned tasks keep their own relative order', () => {
    const sorted = sortByOrder([
      task({ id: 'p2', order: 5, pinned: true }),
      task({ id: 'p1', order: 3, pinned: true }),
      task({ id: 'n', order: 1 }),
    ])
    expect(sorted.map((item) => item.id)).toEqual(['p1', 'p2', 'n'])
  })

  it('does not mutate the input', () => {
    const input = [task({ id: 'b', order: 2 }), task({ id: 'a', order: 1 })]
    sortByOrder(input)
    expect(input.map((item) => item.id)).toEqual(['b', 'a'])
  })
})

describe('starter tags', () => {
  const t = (key: Parameters<typeof translate>[1]) => translate('en', key)
  const tZh = (key: Parameters<typeof translate>[1]) => translate('zh', key)

  it('comes from the preset table, with emoji and a stable id', () => {
    const tags = makeStarterTags(t)
    expect(tags).toHaveLength(TAG_PRESETS.length)
    expect(tags[0]).toMatchObject({
      id: 'tag_preset_research',
      preset: 'research',
      title: '💻 Research',
    })
    expect(tags.map((tag) => tag.preset)).toEqual(TAG_PRESETS.map((item) => item.preset))
  })

  it('is localized', () => {
    const tags = makeStarterTags(tZh)
    expect(tags.find((tag) => tag.preset === 'fixbug')?.title).toBe('🔥 修复 Bug')
  })

  it('skips a preset the library already tagged by hand', () => {
    const tags = makeStarterTags(t, ['Research', 'FIX-BUG', 'unrelated'])
    expect(tags.map((tag) => tag.preset)).not.toContain('research')
    expect(tags.map((tag) => tag.preset)).not.toContain('fixbug')
    expect(tags.map((tag) => tag.preset)).toContain('feature')
  })

  it('adopts a hand-made tag instead of duplicating it', () => {
    const tags = [
      { id: 'tag_mine', title: 'Research', preset: null },
      { id: 'tag_bug', title: '♨️Fix-Bug', preset: null },
      { id: 'tag_docs', title: '📄 Docs', preset: 'docs' },
      { id: 'tag_other', title: 'ui', preset: null },
    ] as never[]
    expect(presetTagAdoptions(tags)).toEqual([
      { id: 'tag_mine', preset: 'research' },
      { id: 'tag_bug', preset: 'fixbug' },
    ])
  })

  it('does not adopt a preset that a real preset tag already holds', () => {
    const tags = [
      { id: 'tag_keep', title: '💻 Research', preset: 'research' },
      { id: 'tag_mine', title: 'Research', preset: null },
    ] as never[]
    expect(presetTagAdoptions(tags)).toEqual([])
  })

  it('adopts a Chinese label too', () => {
    const tags = [{ id: 'tag_zh', title: '调研', preset: null }] as never[]
    expect(presetTagAdoptions(tags)).toEqual([{ id: 'tag_zh', preset: 'research' }])
  })

  it('relabels only preset tags, and only when the label changed', () => {
    const en = makeStarterTags(t)
    expect(presetTagRelabels(en, t)).toEqual([])
    const relabels = presetTagRelabels(en, tZh)
    expect(relabels).toHaveLength(en.length)
    expect(relabels[0].id).toBe('tag_preset_research')
    expect(relabels[0].title).toBe('💻 调研')

    const mine = { ...en[0], id: 'tag_mine', preset: null, title: 'keep me' }
    expect(presetTagRelabels([mine], tZh)).toEqual([])
  })

  it('survives normalizeLibrary (preset and pinned are kept)', () => {
    const library = normalizeLibrary({
      version: 12,
      tasks: [{ id: 't', title: 't', pinned: true }],
      tags: [{ id: 'tag_preset_docs', title: '📄 Docs', preset: 'docs' }],
    })
    expect(library.tasks[0].pinned).toBe(true)
    expect(library.tags[0].preset).toBe('docs')
  })

  it('defaults old rows to unpinned / no preset', () => {
    const library = normalizeLibrary({ version: 12, tasks: [{ id: 't', title: 't' }], tags: [{ id: 'x', title: 'x' }] })
    expect(library.tasks[0].pinned).toBe(false)
    expect(library.tags[0].preset).toBeNull()
    expect(library.tagsSeededAt).toBeNull()
  })

  it('survives a language round trip', () => {
    const zh = makeStarterTags(tZh)
    const back = presetTagRelabels(zh, t)
    expect(back.every((item) => item.title.includes(' '))).toBe(true)
    expect(back.map((item) => item.id)).toEqual(zh.map((tag) => tag.id))
  })
})
