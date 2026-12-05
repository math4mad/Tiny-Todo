import { FolderX, Inbox, Layers } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectFilterOptions, selectFilterScope } from '@/store/selectors'
import type { FilterScope } from '@/shared/filters'
import { useT } from '@/i18n'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

/** Select values: the union is collapsed to strings here, nothing else knows about it. */
const ALL = 'all'
const UNASSIGNED = 'unassigned'

function valueOf(scope: FilterScope): string {
  if (scope.kind === 'project') return scope.id
  return scope.kind === 'unassigned' ? UNASSIGNED : ALL
}

function scopeOf(value: string): FilterScope {
  if (value === ALL) return { kind: 'all' }
  if (value === UNASSIGNED) return { kind: 'unassigned' }
  return { kind: 'project', id: value }
}

/**
 * Project filter for the cross-project pages (Stage 9 follow-up).
 *
 * The workspace is project-centric, so “which project?” is the first question a
 * board or a list has to answer. This bar is the only UI the mechanism needs:
 * the filtering itself lives in the selectors (`selectKanbanColumns`,
 * `selectViewGroups`, `selectFilteredTasks`), which is why adding it to another
 * page is one line — render `<FilterBar />` there.
 */
export function FilterBar({ className }: { className?: string }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const options = useAppSelector(selectFilterOptions)
  const scope = useAppSelector(selectFilterScope)
  const value = valueOf(scope)

  // Nothing to narrow by: no projects with open tasks and an empty Inbox.
  if (options.length === 0) return null

  const active = value !== ALL
  const current = options.find((option) =>
    option.kind === 'project' ? option.id === value : option.kind === value,
  )

  const label =
    current?.kind === 'project'
      ? current.title
      : current?.kind === 'unassigned'
        ? t('filter.unassigned')
        : t('filter.all')

  return (
    <div className={cn('mb-2 flex items-center gap-1.5', className)}>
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
