import { createEntityAdapter, createSlice, type EntityState, type PayloadAction } from '@reduxjs/toolkit'
import {
  createId,
  type Area,
  type KanbanStage,
  type Library,
  type Memo,
  type Project,
  type SkillLink,
  type Tag,
  type Task,
} from '@/shared/types'
import { addDays, addMonths, addYears, dayKey } from '@/shared/dates'
import { normalizeLibrary } from '@/shared/library'
import { nowIso } from '@/lib/utils'

export const tasksAdapter = createEntityAdapter<Task, string>({
  selectId: (task) => task.id,
  sortComparer: (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt),
})

export const projectsAdapter = createEntityAdapter<Project, string>({
  selectId: (project) => project.id,
  sortComparer: (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt),
})

export const areasAdapter = createEntityAdapter<Area, string>({
  selectId: (area) => area.id,
  sortComparer: (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt),
})

export const tagsAdapter = createEntityAdapter<Tag, string>({
  selectId: (tag) => tag.id,
  sortComparer: (a, b) => a.order - b.order || a.title.localeCompare(b.title),
})

export const memosAdapter = createEntityAdapter<Memo, string>({
  selectId: (memo) => memo.id,
  sortComparer: (a, b) =>
    Number(b.pinned) - Number(a.pinned) || a.order - b.order || a.createdAt.localeCompare(b.createdAt),
})

export const skillLinksAdapter = createEntityAdapter<SkillLink, string>({
  selectId: (link) => link.id,
  sortComparer: (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt),
})

export interface LibraryState {
  tasks: EntityState<Task, string>
  memos: EntityState<Memo, string>
  projects: EntityState<Project, string>
  areas: EntityState<Area, string>
  tags: EntityState<Tag, string>
  skillLinks: EntityState<SkillLink, string>
  loaded: boolean
  updatedAt: string
}

const initialState: LibraryState = {
  tasks: tasksAdapter.getInitialState(),
  memos: memosAdapter.getInitialState(),
  projects: projectsAdapter.getInitialState(),
  areas: areasAdapter.getInitialState(),
  tags: tagsAdapter.getInitialState(),
  skillLinks: skillLinksAdapter.getInitialState(),
  loaded: false,
  updatedAt: new Date(0).toISOString(),
}

function applyLibrary(state: LibraryState, raw: Library) {
  const library = normalizeLibrary(raw)
  state.tasks = tasksAdapter.setAll(state.tasks, library.tasks)
  state.memos = memosAdapter.setAll(state.memos, library.memos)
  state.projects = projectsAdapter.setAll(state.projects, library.projects)
  state.areas = areasAdapter.setAll(state.areas, library.areas)
  state.tags = tagsAdapter.setAll(state.tags, library.tags)
  state.skillLinks = skillLinksAdapter.setAll(state.skillLinks, library.skillLinks)
  state.updatedAt = library.updatedAt
  state.loaded = true
}

function touch(state: LibraryState) {
  state.updatedAt = nowIso()
}

function nextOccurrence(task: Task): Task | null {
  if (!task.repeat) return null
  const interval = Math.max(1, task.repeat.interval)
  const base = task.when && task.when !== 'someday' ? task.when : dayKey()
  let nextWhen: string
  switch (task.repeat.freq) {
    case 'daily':
      nextWhen = addDays(base, interval)
      break
    case 'weekly':
      nextWhen = addDays(base, 7 * interval)
      break
    case 'monthly':
      nextWhen = addMonths(base, interval)
      break
    case 'yearly':
      nextWhen = addYears(base, interval)
      break
  }
  const nextDeadline = task.deadline
    ? task.repeat.freq === 'daily'
      ? addDays(task.deadline, interval)
      : task.repeat.freq === 'weekly'
        ? addDays(task.deadline, 7 * interval)
        : task.repeat.freq === 'monthly'
          ? addMonths(task.deadline, interval)
          : addYears(task.deadline, interval)
    : null

  const stamp = nowIso()
  return {
    ...task,
    id: createId('task'),
    when: nextWhen,
    deadline: nextDeadline,
    status: 'open',
    stage: 'todo',
    completedAt: null,
    checklist: task.checklist.map((item) => ({ ...item, done: false })),
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
  }
}

const librarySlice = createSlice({
  name: 'library',
  initialState,
  reducers: {
    hydrate(state, action: PayloadAction<Library>) {
      applyLibrary(state, action.payload)
    },
    remoteMerged(state, action: PayloadAction<Library>) {
      applyLibrary(state, action.payload)
    },

    taskCreated(state, action: PayloadAction<Task>) {
      tasksAdapter.addOne(state.tasks, action.payload)
      touch(state)
    },
    taskUpdated(state, action: PayloadAction<{ id: string; patch: Partial<Task> }>) {
      const { id, patch } = action.payload
      const current = state.tasks.entities[id]
      const changes: Partial<Task> = { ...patch, updatedAt: nowIso() }
      // Scheduling or filing a card means it has left the Inbox column.
      if (
        current?.stage === 'inbox' &&
        ((patch.when !== undefined && patch.when !== null) || patch.projectId)
      ) {
        changes.stage = 'todo'
      }
      tasksAdapter.updateOne(state.tasks, { id, changes })
      touch(state)
    },
    taskCompletionToggled(state, action: PayloadAction<string>) {
      const task = state.tasks.entities[action.payload]
      if (!task) return
      if (task.status === 'open') {
        const stamp = nowIso()
        tasksAdapter.updateOne(state.tasks, {
          id: task.id,
          changes: { status: 'completed', stage: 'done', completedAt: stamp, updatedAt: stamp },
        })
        const next = nextOccurrence(task)
        if (next) tasksAdapter.addOne(state.tasks, next)
      } else {
        tasksAdapter.updateOne(state.tasks, {
          id: task.id,
          changes: { status: 'open', stage: 'todo', completedAt: null, updatedAt: nowIso() },
        })
      }
      touch(state)
    },
    taskDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      tasksAdapter.updateOne(state.tasks, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      touch(state)
    },
    taskRestored(state, action: PayloadAction<string>) {
      tasksAdapter.updateOne(state.tasks, {
        id: action.payload,
        changes: { deletedAt: null, updatedAt: nowIso() },
      })
      touch(state)
    },
    taskMoved(state, action: PayloadAction<{ id: string; order: number; projectId?: string | null }>) {
      const { id, order, projectId } = action.payload
      tasksAdapter.updateOne(state.tasks, {
        id,
        changes: { order, updatedAt: nowIso(), ...(projectId !== undefined ? { projectId } : {}) },
      })
      touch(state)
    },
    taskStageChanged(state, action: PayloadAction<{ id: string; stage: KanbanStage }>) {
      const task = state.tasks.entities[action.payload.id]
      if (!task) return
      const { stage } = action.payload
      const stamp = nowIso()
      const changes: Partial<Task> = { stage, updatedAt: stamp }
      if (stage === 'done') {
        changes.status = 'completed'
        changes.completedAt = task.completedAt ?? stamp
      } else {
        changes.status = 'open'
        changes.completedAt = null
        if (stage === 'inbox') {
          changes.projectId = null
          changes.when = null
        }
      }
      tasksAdapter.updateOne(state.tasks, { id: task.id, changes })
      touch(state)
    },

    memoCreated(state, action: PayloadAction<Memo>) {
      memosAdapter.addOne(state.memos, action.payload)
      touch(state)
    },
    memoUpdated(state, action: PayloadAction<{ id: string; patch: Partial<Memo> }>) {
      memosAdapter.updateOne(state.memos, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    memoDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      memosAdapter.updateOne(state.memos, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      touch(state)
    },
    memoRestored(state, action: PayloadAction<string>) {
      memosAdapter.updateOne(state.memos, {
        id: action.payload,
        changes: { deletedAt: null, updatedAt: nowIso() },
      })
      touch(state)
    },

    projectCreated(state, action: PayloadAction<Project>) {
      projectsAdapter.addOne(state.projects, action.payload)
      touch(state)
    },
    projectUpdated(state, action: PayloadAction<{ id: string; patch: Partial<Project> }>) {
      projectsAdapter.updateOne(state.projects, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    projectDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      projectsAdapter.updateOne(state.projects, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      // Skill links only exist inside a project; tombstone them with it.
      for (const link of Object.values(state.skillLinks.entities)) {
        if (link && link.projectId === action.payload && !link.deletedAt) {
          skillLinksAdapter.updateOne(state.skillLinks, {
            id: link.id,
            changes: { deletedAt: stamp, updatedAt: stamp },
          })
        }
      }
      for (const task of Object.values(state.tasks.entities)) {
        if (task && task.projectId === action.payload && !task.deletedAt) {
          tasksAdapter.updateOne(state.tasks, {
            id: task.id,
            changes: { projectId: null, updatedAt: stamp },
          })
        }
      }
      touch(state)
    },

    areaCreated(state, action: PayloadAction<Area>) {
      areasAdapter.addOne(state.areas, action.payload)
      touch(state)
    },
    areaUpdated(state, action: PayloadAction<{ id: string; patch: Partial<Area> }>) {
      areasAdapter.updateOne(state.areas, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    areaDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      areasAdapter.updateOne(state.areas, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      for (const project of Object.values(state.projects.entities)) {
        if (project && project.areaId === action.payload && !project.deletedAt) {
          projectsAdapter.updateOne(state.projects, {
            id: project.id,
            changes: { areaId: null, updatedAt: stamp },
          })
        }
      }
      touch(state)
    },

    tagCreated(state, action: PayloadAction<Tag>) {
      tagsAdapter.addOne(state.tags, action.payload)
      touch(state)
    },
    tagUpdated(state, action: PayloadAction<{ id: string; patch: Partial<Tag> }>) {
      tagsAdapter.updateOne(state.tags, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    tagDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      tagsAdapter.updateOne(state.tags, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      for (const task of Object.values(state.tasks.entities)) {
        if (task && task.tagIds.includes(action.payload)) {
          tasksAdapter.updateOne(state.tasks, {
            id: task.id,
            changes: { tagIds: task.tagIds.filter((id) => id !== action.payload), updatedAt: stamp },
          })
        }
      }
      touch(state)
    },

    /** Attach a catalog skill to a project (idempotent per project+skill). */
    skillLinked(state, action: PayloadAction<{ id: string; skillId: string; projectId: string; note?: string }>) {
      const { id, skillId, projectId, note } = action.payload
      const stamp = nowIso()
      const existing = Object.values(state.skillLinks.entities).find(
        (link) => link && link.skillId === skillId && link.projectId === projectId,
      )
      if (existing) {
        if (note !== undefined) {
          skillLinksAdapter.updateOne(state.skillLinks, {
            id: existing.id,
            changes: { deletedAt: null, note, updatedAt: stamp },
          })
        } else if (existing.deletedAt) {
          skillLinksAdapter.updateOne(state.skillLinks, {
            id: existing.id,
            changes: { deletedAt: null, updatedAt: stamp },
          })
        }
        touch(state)
        return
      }
      skillLinksAdapter.addOne(state.skillLinks, {
        id,
        skillId,
        projectId,
        note: note ?? '',
        order: Date.now(),
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
      })
      touch(state)
    },
    skillLinkUpdated(state, action: PayloadAction<{ id: string; patch: Partial<SkillLink> }>) {
      skillLinksAdapter.updateOne(state.skillLinks, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    skillUnlinked(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      skillLinksAdapter.updateOne(state.skillLinks, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      touch(state)
    },
  },
})

export const libraryActions = librarySlice.actions
export const libraryReducer = librarySlice.reducer
export type { LibraryState as LibraryStoreState }
