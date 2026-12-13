import { CalendarDays, CircleCheck, FolderX, Inbox, Layers, Tag as TagIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import {
  selectFilterDate,
  selectFilterOptions,
  selectFilterScope,
  selectFilterStatus,
  selectFilterTagId,
  selectTagFilterOptions,
  selectView,
} from '@/store/selectors'
import type { FilterScope, TaskDateFilter, TaskStatusFilter } from '@/shared/filters'
import { useT } from '@/i18n'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

/** Select values: the unions are collapsed to strings here, nothing else knows about them. */
const ALL = 'all'
const UNASSIGNED = 'unassigned'
const NO_TAG = 'none'

const DATE_OPTIONS: TaskDateFilter[] = ['any', 'today', 'week', 'overdue']
const STATUS_OPTIONS: TaskStatusFilter[] = ['any', 'open', 'done']

/** Views that hold both open and completed rows, so “status” is a real question. */
const STATUS_VIEWS = new Set(['kanban', 'logbook'])

function valueOf(scope: FilterScope): string {
  if (scope.kind === 'project') return scope.id
  return scope.kind === 'unassigned' ? UNASSIGNED : ALL
}

function scopeOf(value: string): FilterScope {
  if (value === ALL) return { kind: 'all' }
  if (value === UNASSIGNED) return { kind: 'unassigned' }
  return { kind: 'project', id: value }
}

/** Compact trigger shared by the three quick narrowings, so they read as one bar. */
const TRIGGER =
  'h-7.5 w-auto gap-1 rounded-lg border-transparent bg-hover/45 px-2 text-[12px] shadow-none hover:bg-hover'

/**
 * Filter for the cross-project pages (Stage 9 follow-up, P1-5).
 *
 * The workspace is project-centric, so “which project?” is the first question a
 * board or a list has to answer. On top of that this bar offers the three
 * quick narrowings: when it is due, which tag, and whether it is still open.
 * The filtering itself lives in `shared/filters.ts` and the selectors, which is
 * why adding the bar to another page is one line.
 */
export function FilterBar({ className }: { className?: string }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const view = useAppSelector(selectView)
  const options = useAppSelector(selectFilterOptions)
  const scope = useAppSelector(selectFilterScope)
  const date = useAppSelector(selectFilterDate)
  const status = useAppSelector(selectFilterStatus)
  const tagId = useAppSelector(selectFilterTagId)
  const tags = useAppSelector(selectTagFilterOptions)
  const value = valueOf(scope)

  // Nothing to narrow by: no projects with open tasks and an empty Inbox.
  if (options.length === 0) return null

  const projectActive = value !== ALL
  const active = projectActive || date !== 'any' || status !== 'any' || tagId !== null
  const current = options.find((option) =>
    option.kind === 'project' ? option.id === value : option.kind === value,
  )

  const label =
    current?.kind === 'project'
      ? current.title
      : current?.kind === 'unassigned'
        ? t('filter.unassigned')
        : t('filter.all')

  // Keep the selected tag listed even when no open to-do carries it any more,
  // otherwise the bar would show a label it no longer offers.
  const tagOptions = tags.filter((option) => option.count > 0 || option.id === tagId)
  const tagLabel = tagOptions.find((option) => option.id === tagId)?.title ?? t('filter.anyTag')

  return (
    <div className={cn('mb-2 flex flex-wrap items-center gap-1.5', className)}>
      <Select
        value={value}
        onValueChange={(next) => dispatch(uiActions.setFilterScope(scopeOf(next)))}
      >
        <SelectTrigger className="h-7.5 w-auto min-w-[132px] max-w-[240px] gap-1.5 rounded-lg border-transparent bg-hover/55 px-2.5 text-[12px] shadow-none hover:bg-hover">
          <span className="flex min-w-0 items-center gap-1.5">
            {current?.kind === 'project' ? (
              <span className="size-[7px] shrink-0 rounded-full" style={{ backgroundColor: current.color }} />
            ) : current?.kind === 'unassigned' ? (
              <Inbox className="size-3 shrink-0 text-muted" />
            ) : (
              <Layers className="size-3 shrink-0 text-muted" />
            )}
            <SelectValue placeholder={t('filter.all')}>{label}</SelectValue>
          </span>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>
            <span className="flex items-center gap-1.5">
              <Layers className="size-3 shrink-0 text-muted" />
              {t('filter.all')}
            </span>
          </SelectItem>
          {options.map((option) =>
            option.kind === 'project' ? (
              <SelectItem key={option.id} value={option.id}>
                <span className="flex items-center gap-1.5">
                  <span className="size-[7px] shrink-0 rounded-full" style={{ backgroundColor: option.color }} />
                  <span className="min-w-0 truncate">{option.title}</span>
                  <span className="ml-auto shrink-0 pl-2 tabular-nums text-[11px] text-muted/70">
                    {option.count}
                  </span>
                </span>
              </SelectItem>
            ) : option.kind === 'unassigned' ? (
              <SelectItem key={UNASSIGNED} value={UNASSIGNED}>
                <span className="flex items-center gap-1.5">
                  <Inbox className="size-3 shrink-0 text-muted" />
                  <span className="min-w-0 truncate">{t('filter.unassigned')}</span>
                  <span className="ml-auto shrink-0 pl-2 tabular-nums text-[11px] text-muted/70">
                    {option.count}
                  </span>
                </span>
              </SelectItem>
            ) : null,
          )}
        </SelectContent>
      </Select>

      {tagOptions.length > 0 ? (
        <Select
          value={tagId ?? NO_TAG}
          onValueChange={(next) =>
            dispatch(uiActions.setFilter({ tagId: next === NO_TAG ? null : next }))
          }
        >
          <SelectTrigger className={cn(TRIGGER, tagId ? 'text-fg' : 'text-muted')}>
            <span className="flex min-w-0 items-center gap-1">
              <TagIcon className="size-3 shrink-0" />
              <SelectValue placeholder={t('filter.anyTag')}>{tagLabel}</SelectValue>
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_TAG}>{t('filter.anyTag')}</SelectItem>
            {tagOptions.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                <span className="flex items-center gap-1.5">
                  <span className="size-[7px] shrink-0 rounded-full" style={{ backgroundColor: option.color }} />
                  <span className="min-w-0 truncate">{option.title}</span>
                  <span className="ml-auto shrink-0 pl-2 tabular-nums text-[11px] text-muted/70">
                    {option.count}
                  </span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      <Select
        value={date}
        onValueChange={(next) =>
          dispatch(uiActions.setFilter({ date: next as TaskDateFilter }))
        }
      >
        <SelectTrigger className={cn(TRIGGER, date !== 'any' ? 'text-fg' : 'text-muted')}>
          <span className="flex min-w-0 items-center gap-1">
            <CalendarDays className="size-3 shrink-0" />
            <SelectValue placeholder={t('filter.date.any')}>
              {t(`filter.date.${date}` as const)}
            </SelectValue>
          </span>
        </SelectTrigger>
        <SelectContent>
          {DATE_OPTIONS.map((option) => (
            <SelectItem key={option} value={option}>
              {t(`filter.date.${option}` as const)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* A list that only holds open rows has nothing to divide by status. */}
      {STATUS_VIEWS.has(view.kind) ? (
        <Select
          value={status}
          onValueChange={(next) =>
            dispatch(uiActions.setFilter({ status: next as TaskStatusFilter }))
          }
        >
          <SelectTrigger className={cn(TRIGGER, status !== 'any' ? 'text-fg' : 'text-muted')}>
            <span className="flex min-w-0 items-center gap-1">
              <CircleCheck className="size-3 shrink-0" />
              <SelectValue placeholder={t('filter.status.any')}>
                {t(`filter.status.${status}` as const)}
              </SelectValue>
            </span>
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`filter.status.${option}` as const)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      {active ? (
        <button
          type="button"
          onClick={() => dispatch(uiActions.clearFilter())}
          title={t('filter.clear')}
          className="flex h-7 items-center gap-1 rounded-md px-1.5 text-[11.5px] text-muted transition-colors hover:bg-hover hover:text-fg"
        >
          <FolderX className="size-3.5" />
          {t('filter.clear')}
        </button>
      ) : null}
    </div>
  )
}
