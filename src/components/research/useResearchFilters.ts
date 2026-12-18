import { useMemo, useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectWorkspaceIndex } from '@/store/selectors'
import type { ResearchItem } from '@/shared/research'
import { byTagOrder } from '@/shared/tags'
import { ensureMemoBody } from '@/lib/memoBodies'
import { downloadMarkdown, markdownFileName, memosToMarkdown } from '@/lib/export'
import { useT } from '@/i18n'

export type MemoRange = 'any' | 'week' | 'month'
export type MemoStatus = 'any' | 'open' | 'done'

const RANGE_DAYS: Record<Exclude<MemoRange, 'any'>, number> = { week: 7, month: 30 }

/**
 * Memo filtering for the Research page (P1-5).
 *
 * The panel lists findings, so the questions are *when was the note written*
 * and *is its research still open*. A date range hides memos older than the
 * window; it never hides a research to-do that has no memo at all — that row is
 * still the prompt to go write one.
 *
 * State and export live here so the panel stays a shell; the bar is purely
 * presentational (`ResearchFilterBar`).
 */
export function useResearchFilters(
  groups: { open: ResearchItem[]; done: ResearchItem[] },
  renderedAt: string,
  title: string,
) {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const index = useAppSelector(selectWorkspaceIndex)
  const [range, setRange] = useState<MemoRange>('any')
  const [status, setStatus] = useState<MemoStatus>('any')
  const [tagId, setTagId] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const allItems = useMemo(() => [...groups.open, ...groups.done], [groups])

  /** Tags actually carried by this project's research, so no dead options. */
  const tagOptions = useMemo(() => {
    const ids = new Set(allItems.flatMap((item) => item.task.tagIds))
    return [...ids]
      .map((id) => index.tagById.get(id))
      .filter((tag): tag is NonNullable<typeof tag> => Boolean(tag))
      .sort(byTagOrder)
  }, [allItems, index])

  const filtered = useMemo(() => {
    // The cut-off is anchored to when the panel opened, not to the clock at
    // render time, so the visible set does not shift mid-interaction.
    const days = range === 'any' ? null : RANGE_DAYS[range]
    const min = days ? Date.parse(renderedAt) - days * 86_400_000 : null
    const narrow = (items: ResearchItem[]) =>
      items
        .filter((item) => !tagId || item.task.tagIds.includes(tagId))
        .map((item) => ({
          ...item,
          memos: min ? item.memos.filter((memo) => Date.parse(memo.createdAt) >= min) : item.memos,
        }))
        .filter((item) => !min || item.memos.length > 0)
    return {
      open: status === 'done' ? [] : narrow(groups.open),
      done: status === 'open' ? [] : narrow(groups.done),
    }
  }, [groups, range, status, tagId, renderedAt])

  const memoCount = [...filtered.open, ...filtered.done].reduce(
    (sum, item) => sum + item.memos.length,
    0,
  )

  /** Findings export: bodies are fetched first, so nothing leaves half-empty. */
  const exportFindings = async () => {
    const entries = [...filtered.open, ...filtered.done].flatMap((item) =>
      item.memos.map((memo) => ({ memo, taskTitle: item.task.title })),
    )
    if (entries.length === 0 || exporting) return
    setExporting(true)
    try {
      const bodies = await Promise.all(entries.map((entry) => ensureMemoBody(entry.memo.id)))
      const fileTitle = `${title} · ${t('research.findings')}`
      const markdown = memosToMarkdown(
        entries.map((entry, i) => ({ ...entry, memo: { ...entry.memo, body: bodies[i] } })),
        { title: fileTitle, lang },
      )
      downloadMarkdown(markdownFileName(fileTitle), markdown)
      dispatch(uiActions.showToast({ message: t('research.filter.exported', { n: entries.length }) }))
    } finally {
      setExporting(false)
    }
  }

  return {
    allItems,
    filtered,
    memoCount,
    tagOptions,
    range,
    setRange,
    status,
    setStatus,
    tagId,
    setTagId,
    exporting,
    exportFindings,
  }
}
