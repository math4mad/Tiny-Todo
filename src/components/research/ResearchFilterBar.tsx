import { Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Tag } from '@/shared/types'
import { useT } from '@/i18n'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import type { MemoRange, MemoStatus } from './useResearchFilters'

const RANGES: MemoRange[] = ['any', 'week', 'month']
const STATUSES: MemoStatus[] = ['any', 'open', 'done']
const ALL_TAGS = 'all'

/** Same compact trigger as the task filter bar, so the two bars read alike. */
const TRIGGER =
  'h-7.5 w-auto gap-1 rounded-lg border-transparent bg-hover/45 px-2 text-[12px] shadow-none hover:bg-hover'

export interface ResearchFilterBarProps {
  range: MemoRange
  status: MemoStatus
  tagId: string | null
  tags: Tag[]
  memoCount: number
  exporting: boolean
  onRangeChange: (range: MemoRange) => void
  onStatusChange: (status: MemoStatus) => void
  onTagChange: (tagId: string | null) => void
  onExport: () => void
}

/** The Research page's memo filters: time window, research status, tag. */
export function ResearchFilterBar({
  range,
  status,
  tagId,
  tags,
  memoCount,
  exporting,
  onRangeChange,
  onStatusChange,
  onTagChange,
  onExport,
}: ResearchFilterBarProps) {
  const { t } = useT()

  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      <Select value={range} onValueChange={(next) => onRangeChange(next as MemoRange)}>
        <SelectTrigger className={cn(TRIGGER, range !== 'any' ? 'text-fg' : 'text-muted')}>
          <SelectValue placeholder={t('research.filter.anyDate')}>
            {t(`research.filter.${range}Date` as const)}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {RANGES.map((option) => (
            <SelectItem key={option} value={option}>
              {t(`research.filter.${option}Date` as const)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={status} onValueChange={(next) => onStatusChange(next as MemoStatus)}>
        <SelectTrigger className={cn(TRIGGER, status !== 'any' ? 'text-fg' : 'text-muted')}>
          <SelectValue placeholder={t('research.filter.anyStatus')}>
            {t(`research.filter.status.${status}` as const)}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {STATUSES.map((option) => (
            <SelectItem key={option} value={option}>
              {t(`research.filter.status.${option}` as const)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {tags.length > 0 ? (
        <Select
          value={tagId ?? ALL_TAGS}
          onValueChange={(next) => onTagChange(next === ALL_TAGS ? null : next)}
        >
          <SelectTrigger className={cn(TRIGGER, tagId ? 'text-fg' : 'text-muted')}>
            <SelectValue placeholder={t('research.filter.anyTag')}>
              {tags.find((tag) => tag.id === tagId)?.title ?? t('research.filter.anyTag')}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_TAGS}>{t('research.filter.anyTag')}</SelectItem>
            {tags.map((tag) => (
              <SelectItem key={tag.id} value={tag.id}>
                <span className="flex items-center gap-1.5">
                  <span
                    className="size-[7px] shrink-0 rounded-full"
                    style={{ backgroundColor: tag.color }}
                  />
                  {tag.title}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      <button
        type="button"
        onClick={onExport}
        disabled={memoCount === 0 || exporting}
        title={t('research.filter.export')}
        className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
      >
        <Download className="size-3.5" />
        {t('research.filter.export')}
      </button>
    </div>
  )
}
