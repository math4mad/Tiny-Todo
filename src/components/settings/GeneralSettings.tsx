import { useMemo } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectProjects, selectTasks } from '@/store/selectors'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import { PriorityFlag } from '../bits'
import { SettingsSection } from './shared'

function CreateTaskSetting() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const openDetail = useAppSelector((state) => state.ui.createOpenDetail)

  return (
    <SettingsSection
      titleKey="settings.createTask"
      hintKey="settings.createTaskHint"
      scope="device"
    >
      <div className="flex gap-1">
        {[
          { value: true, label: t('settings.createOpenDetail') },
          { value: false, label: t('settings.createInline') },
        ].map((option) => (
          <button
            key={String(option.value)}
            type="button"
            onClick={() => dispatch(uiActions.setCreateOpenDetail(option.value))}
            aria-pressed={openDetail === option.value}
            className={cn(
              'h-7 rounded-md border px-2.5 text-[11.5px] transition-colors',
              openDetail === option.value
                ? 'border-accent/40 bg-accent-soft font-medium text-accent'
                : 'border-line text-soft hover:bg-hover',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </SettingsSection>
  )
}

function TopTasksPreview() {
  const { t } = useT()
  const tasks = useAppSelector(selectTasks)
  const projects = useAppSelector(selectProjects)
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  const top = useMemo(() => {
    return tasks
      .filter((task) => task.status === 'open')
      .slice()
      .sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority
        if (a.order !== b.order) return a.order - b.order
        return a.createdAt.localeCompare(b.createdAt)
      })
      .slice(0, 5)
  }, [tasks])

  return (
    <SettingsSection titleKey="settings.topTasks" scope="sync">
      {top.length === 0 ? (
        <p className="rounded-xl border border-line bg-hover/40 p-3 text-[11px] text-muted">
          {t('settings.topTasksEmpty')}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {top.map((task, idx) => {
            const project = task.projectId ? projectById.get(task.projectId) : undefined
            return (
              <li
                key={task.id}
                className="flex items-center gap-2 rounded-lg border border-line bg-hover/40 px-2.5 py-1.5 transition-colors hover:bg-hover"
              >
                <span className="w-4 text-center text-[10px] font-medium text-muted tabular-nums">
                  {idx + 1}
                </span>
                <PriorityFlag value={task.priority} size={13} />
                <span className="min-w-0 flex-1 truncate text-[12px]">{task.title}</span>
                {project ? (
                  <span className="shrink-0 text-[10px] text-muted">{project.title}</span>
                ) : (
                  <span className="shrink-0 text-[10px] text-muted/70">{t('settings.noProject')}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </SettingsSection>
  )
}

export function GeneralSettings() {
  return (
    <div className="space-y-5">
      <CreateTaskSetting />
      <TopTasksPreview />
    </div>
  )
}
