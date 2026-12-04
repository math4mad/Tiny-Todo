import { useCallback } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectFilterProject, selectProjects, selectTags, selectView } from '@/store/selectors'
import type { Task, When } from '@/shared/types'
import { dayKey } from '@/shared/dates'
import { makeTag, makeTask, parseQuickAdd } from '@/lib/tasks'
import { useT } from '@/i18n'

export function useCreateTask() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const projects = useAppSelector(selectProjects)
  const tags = useAppSelector(selectTags)
  const view = useAppSelector(selectView)
  const filterProject = useAppSelector(selectFilterProject)

  return useCallback(
    (input: string, overrides: Partial<Task> = {}) => {
      const defaults: { defaultProjectId: string | null; defaultWhen: When } = {
        defaultProjectId:
          view.kind === 'project'
            ? (view.id ?? null)
            : view.kind === 'area'
              ? (projects.find((project) => project.areaId === view.id)?.id ?? null)
              : // a filtered cross-project page adds into the project it is showing
                (filterProject?.id ?? null),
        defaultWhen:
          view.kind === 'today'
            ? dayKey()
            : view.kind === 'upcoming'
              ? dayKey(new Date(Date.now() + 86_400_000))
              : view.kind === 'someday'
                ? 'someday'
                : null,
      }

      const parsed = parseQuickAdd(input, { projects, tags, ...defaults })

      const newTagIds = parsed.newTags.map((title) => {
        const tag = makeTag({ title })
        dispatch(entitiesActions.tagCreated(tag))
        return tag.id
      })

      const viewTagIds = view.kind === 'tag' && view.id ? [view.id] : []
      const tagIds = [...new Set([...viewTagIds, ...parsed.tagIds, ...newTagIds])]

      const task = makeTask({
        title: parsed.title || t('task.newTitle'),
        projectId: parsed.projectId,
        when: parsed.when,
        priority: parsed.priority,
        ...overrides,
        tagIds: overrides.tagIds ?? tagIds,
      })
      dispatch(entitiesActions.taskCreated(task))
      return task
    },
    [dispatch, projects, tags, view, filterProject?.id, t],
  )
}
