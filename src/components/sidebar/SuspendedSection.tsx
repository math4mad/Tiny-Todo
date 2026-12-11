import { useAppSelector } from '@/store/hooks'
import { selectCounts, selectProjects, selectView } from '@/store/selectors'
import { useT } from '@/i18n'
import { ProjectNavRow, SectionHeader } from './parts'

/** Stage 28 — dormant projects: still openable, just not scanned. */
export function SuspendedSection({ onEdit }: { onEdit: (id: string) => void }) {
  const { t } = useT()
  const view = useAppSelector(selectView)
  const counts = useAppSelector(selectCounts)
  const projects = useAppSelector(selectProjects)
  const suspendedProjects = projects.filter((project) => Boolean(project.suspendedAt))
  const active = (kind: 'project', id?: string) => view.kind === kind && view.id === id

  if (suspendedProjects.length === 0) return null

  return (
    <div className="group/section mt-5">
      <SectionHeader title={t('sidebar.suspended')} />
      <div className="space-y-px">
        {suspendedProjects.map((project) => (
          <ProjectNavRow
            key={project.id}
            project={project}
            count={counts.projects[project.id]}
            active={active('project', project.id)}
            indent
            onEdit={() => onEdit(project.id)}
          />
        ))}
      </div>
    </div>
  )
}
