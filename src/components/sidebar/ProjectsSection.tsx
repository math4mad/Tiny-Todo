import { Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import type { ViewKind } from '@/store/uiSlice'
import { useAppSelector } from '@/store/hooks'
import { selectCounts, selectProjects, selectView } from '@/store/selectors'
import { useT } from '@/i18n'
import { ProjectNavRow } from './parts'

/**
 * Projects that belong to no area (Things' top level), plus the Stage 33
 * "add project" button that initialises the folder.
 */
export function ProjectsSection({
  onDialog,
  onInit,
}: {
  onDialog: (kind: 'project' | 'area' | 'tag', id: string | null) => void
  onInit: () => void
}) {
  const { t } = useT()
  const view = useAppSelector(selectView)
  const counts = useAppSelector(selectCounts)
  const projects = useAppSelector(selectProjects)
  const active = (kind: ViewKind, id?: string) => view.kind === kind && view.id === id

  return (
    <div className="group/section mt-5">
      <div className="mb-1 flex h-6 items-center justify-between px-2.5">
        <span className={cn(SECTION_LABEL, 'text-muted/75')}>{t('sidebar.projects')}</span>
        {/* Stage 33 — a real button: adding a project now initialises its folder. */}
        <button
          type="button"
          onClick={() => onInit()}
          className="flex items-center gap-1 rounded-md bg-accent-soft px-1.5 py-[2px] text-[11px] font-medium text-accent transition-colors hover:bg-accent/15"
          title={t('init.title')}
        >
          <Plus className="size-3" />
          {t('sidebar.projectAdd')}
        </button>
      </div>
      <div className="space-y-px">
        {projects
          .filter((project) => !project.areaId && !project.suspendedAt)
          .map((project) => (
            <ProjectNavRow
              key={project.id}
              project={project}
              count={counts.projects[project.id]}
              active={active('project', project.id)}
              onEdit={() => onDialog('project', project.id)}
            />
          ))}
        {projects.filter((project) => !project.areaId).length === 0 ? (
          <button
            type="button"
            onClick={() => onDialog('project', null)}
            className="flex h-[26px] items-center gap-1 rounded-md px-2 text-[12px] text-muted/70 transition-colors hover:text-fg"
          >
            <Plus className="size-3" /> {t('sidebar.newProject')}
          </button>
        ) : null}
      </div>
    </div>

  )
}
