import { describe, expect, it } from 'vitest'
import { matchStageDoc, type ProjectDoc } from '../src/shared/docs'
import {
  STAGE_VISIBLE_LIMIT,
  sortStagesByTime,
  stageOrdinal,
  visibleStages,
} from '../src/lib/stageList'

function doc(name: string, mtime: number): ProjectDoc {
  return {
    name,
    rel: `Stage/${name}`,
    heading: name.replace(/\.md$/, ''),
    text: '',
    truncated: false,
    bytes: 10,
    mtime,
  }
}

describe('stage list sorting & folding', () => {
  it('matches a stage note by bare name or project-relative path', () => {
    const stages = [doc('Stage84.md', 100), doc('Stage6-feedback.md', 200)]
    expect(matchStageDoc(stages, 'Stage84.md')?.rel).toBe('Stage/Stage84.md')
    expect(matchStageDoc(stages, 'Stage/Stage84.md')?.name).toBe('Stage84.md')
    expect(matchStageDoc(stages, 'stage/stage6-feedback.md')?.name).toBe('Stage6-feedback.md')
    expect(matchStageDoc(stages, 'Stage85.md')).toBeNull()
    expect(matchStageDoc(stages, '')).toBeNull()
  })

  it('parses stage ordinals from file names', () => {
    expect(stageOrdinal('Stage65.md')).toBe(65)
    expect(stageOrdinal('Stage10-add-agent-academy.md')).toBe(10)
    expect(stageOrdinal('notes.md')).toBeNull()
  })

  it('sorts stages by mtime ascending and descending', () => {
    const stages = [doc('Stage2.md', 200), doc('Stage10.md', 100), doc('Stage3.md', 300)]
    expect(sortStagesByTime(stages, 'newest').map((d) => d.name)).toEqual([
      'Stage3.md',
      'Stage2.md',
      'Stage10.md',
    ])
    expect(sortStagesByTime(stages, 'oldest').map((d) => d.name)).toEqual([
      'Stage10.md',
      'Stage2.md',
      'Stage3.md',
    ])
  })

  it('uses numeric stage order as a stable tie-breaker for equal mtimes', () => {
    const stages = [doc('Stage10.md', 100), doc('Stage2.md', 100), doc('notes.md', 100)]
    expect(sortStagesByTime(stages, 'newest').map((d) => d.name)).toEqual([
      'notes.md',
      'Stage10.md',
      'Stage2.md',
    ])
    expect(sortStagesByTime(stages, 'oldest').map((d) => d.name)).toEqual([
      'Stage2.md',
      'Stage10.md',
      'notes.md',
    ])
  })

  it('shows the latest 10 by default, folds the rest and expands all on demand', () => {
    const stages = Array.from({ length: 15 }, (_, index) =>
      doc(`Stage${index + 1}.md`, index * 100),
    )
    const collapsedNewest = visibleStages(stages, { sort: 'newest', expanded: false })
    expect(collapsedNewest.visible).toHaveLength(STAGE_VISIBLE_LIMIT)
    expect(collapsedNewest.visible[0].name).toBe('Stage15.md')
    expect(collapsedNewest.visible.at(-1)?.name).toBe('Stage6.md')
    expect(collapsedNewest.hidden).toBe(5)

    // Ascending reorders the expanded window instead of selecting the oldest 10.
    const collapsedOldest = visibleStages(stages, { sort: 'oldest', expanded: false })
    expect(collapsedOldest.visible.map((d) => d.name)[0]).toBe('Stage6.md')
    expect(collapsedOldest.hidden).toBe(5)

    const expanded = visibleStages(stages, { sort: 'oldest', expanded: true })
    expect(expanded.visible).toHaveLength(15)
    expect(expanded.visible[0].name).toBe('Stage1.md')
    expect(expanded.visible.at(-1)?.name).toBe('Stage15.md')
    expect(expanded.hidden).toBe(0)
  })
})
