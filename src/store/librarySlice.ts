import { createEntityAdapter, createSlice, type EntityState, type PayloadAction } from '@reduxjs/toolkit'
import {
  createId,
  type AgentRun,
  type Area,
  type Consultation,
  type KanbanStage,
  type InterventionRecord,
  type Library,
  type LinkCategory,
  type Memo,
  type Project,
  type Proposal,
  type ReviewComment,
  type ResolutionRecord,
  type SkillLink,
  type Tag,
  type Task,
  type WebLink,
} from '@/shared/types'
import { addDays, addMonths, addYears, dayKey } from '@/shared/dates'
import { gradeTask, latestRunForTask } from '@/shared/rubric'
import { canTransitionProposalStatus, proposalProgressFromTasks } from '@/shared/proposals'
import { answerConsultation } from '@/shared/consultations'
import { createResolutionRecord, snapshotForTask } from '@/shared/resolutions'
import {
  byLinkOrder,
  byResolutionThenCreated,
  byReviewCommentThenCreated,
  byConsultationThenCreated,
  byRunThenCreated,
  byMemoOrder,
  byOrderThenCreated,
  byOrderThenTitle,
  normalizeLibrary,
} from '@/shared/library'
import { nowIso } from '@/lib/utils'

export const tasksAdapter = createEntityAdapter<Task, string>({
  selectId: (task) => task.id,
  sortComparer: byOrderThenCreated,
})

export const projectsAdapter = createEntityAdapter<Project, string>({
  selectId: (project) => project.id,
  sortComparer: byOrderThenCreated,
})

export const areasAdapter = createEntityAdapter<Area, string>({
  selectId: (area) => area.id,
  sortComparer: byOrderThenCreated,
})

export const tagsAdapter = createEntityAdapter<Tag, string>({
  selectId: (tag) => tag.id,
  sortComparer: (a, b) =>
    Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
    a.order - b.order ||
    a.title.localeCompare(b.title),
})

export const memosAdapter = createEntityAdapter<Memo, string>({
  selectId: (memo) => memo.id,
  sortComparer: byMemoOrder,
})

/** P0-6 — same-origin aggregation nodes, ordered like projects. */
export const proposalsAdapter = createEntityAdapter<Proposal, string>({
  selectId: (proposal) => proposal.id,
  sortComparer: byOrderThenCreated,
})

export const skillLinksAdapter = createEntityAdapter<SkillLink, string>({
  selectId: (link) => link.id,
  sortComparer: byOrderThenCreated,
})

export const linkCategoriesAdapter = createEntityAdapter<LinkCategory, string>({
  selectId: (category) => category.id,
  sortComparer: byOrderThenTitle,
})

export const linksAdapter = createEntityAdapter<WebLink, string>({
  selectId: (link) => link.id,
  sortComparer: byLinkOrder,
})

export const agentRunsAdapter = createEntityAdapter<AgentRun, string>({
  selectId: (run) => run.id,
  sortComparer: byRunThenCreated,
})

export const resolutionsAdapter = createEntityAdapter<ResolutionRecord, string>({
  selectId: (resolution) => resolution.id,
  sortComparer: byResolutionThenCreated,
})

export const reviewCommentsAdapter = createEntityAdapter<ReviewComment, string>({
  selectId: (comment) => comment.id,
  sortComparer: byReviewCommentThenCreated,
})

export const consultationsAdapter = createEntityAdapter<Consultation, string>({
  selectId: (consultation) => consultation.id,
  sortComparer: byConsultationThenCreated,
})

export interface EntitiesState {
  tasks: EntityState<Task, string>
  memos: EntityState<Memo, string>
  projects: EntityState<Project, string>
  areas: EntityState<Area, string>
  tags: EntityState<Tag, string>
  proposals: EntityState<Proposal, string>
  skillLinks: EntityState<SkillLink, string>
  linkCategories: EntityState<LinkCategory, string>
  links: EntityState<WebLink, string>
  agentRuns: EntityState<AgentRun, string>
  resolutions: EntityState<ResolutionRecord, string>
  reviewComments: EntityState<ReviewComment, string>
  consultations: EntityState<Consultation, string>
  linksSeededAt: string | null
  tagsSeededAt: string | null
  loaded: boolean
  updatedAt: string
}

const initialState: EntitiesState = {
  tasks: tasksAdapter.getInitialState(),
  memos: memosAdapter.getInitialState(),
  projects: projectsAdapter.getInitialState(),
  areas: areasAdapter.getInitialState(),
  tags: tagsAdapter.getInitialState(),
  proposals: proposalsAdapter.getInitialState(),
  skillLinks: skillLinksAdapter.getInitialState(),
  linkCategories: linkCategoriesAdapter.getInitialState(),
  links: linksAdapter.getInitialState(),
  agentRuns: agentRunsAdapter.getInitialState(),
  resolutions: resolutionsAdapter.getInitialState(),
  reviewComments: reviewCommentsAdapter.getInitialState(),
  consultations: consultationsAdapter.getInitialState(),
  linksSeededAt: null,
  tagsSeededAt: null,
  loaded: false,
  updatedAt: new Date(0).toISOString(),
}

function applyLibrary(state: EntitiesState, raw: Library) {
  const library = normalizeLibrary(raw)
  state.tasks = tasksAdapter.setAll(state.tasks, library.tasks)
  state.memos = memosAdapter.setAll(state.memos, library.memos)
  state.projects = projectsAdapter.setAll(state.projects, library.projects)
  state.areas = areasAdapter.setAll(state.areas, library.areas)
  state.tags = tagsAdapter.setAll(state.tags, library.tags)
  state.proposals = proposalsAdapter.setAll(state.proposals, library.proposals)
  state.skillLinks = skillLinksAdapter.setAll(state.skillLinks, library.skillLinks)
  state.linkCategories = linkCategoriesAdapter.setAll(state.linkCategories, library.linkCategories)
  state.links = linksAdapter.setAll(state.links, library.links)
  state.agentRuns = agentRunsAdapter.setAll(state.agentRuns, library.agentRuns)
  state.resolutions = resolutionsAdapter.setAll(state.resolutions, library.resolutions)
  state.reviewComments = reviewCommentsAdapter.setAll(
    state.reviewComments,
    library.reviewComments,
  )
  state.consultations = consultationsAdapter.setAll(
    state.consultations,
    library.consultations,
  )
  state.linksSeededAt = library.linksSeededAt
  state.tagsSeededAt = library.tagsSeededAt
  state.updatedAt = library.updatedAt
  state.loaded = true
}

function touch(state: EntitiesState) {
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
  name: 'entities',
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
          changes: {
            status: 'completed',
            stage: 'done',
            completedAt: stamp,
            // Stage 53 — 完成就是验收结束：待验收状态与退回原因不再挂在卡上。
            reviewAt: null,
            reviewNote: '',
            updatedAt: stamp,
          },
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
    /** Stage 38 — an agent (or a person) hands the work in: stays in Doing, 待验收. */
    taskReviewRequested(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      tasksAdapter.updateOne(state.tasks, {
        id: action.payload,
        changes: { reviewAt: stamp, updatedAt: stamp },
      })
      touch(state)
    },
    /**
     * Accept (→ done) or send back (→ in progress, still in Doing).
     *
     * Stage 56 — Done 门禁：先按最新一次运行与验收标准定档（gradeTask），
     * 只有 canAccept 的档位才能进 Done；无证据的 run 默认停在待验收。
     * `requireEvidence: false` 只在项目策略把 verification 设为 optional 时由
     * 验收面板显式传入，表示人工签字放行。
     */
    taskReviewResolved(
      state,
      action: PayloadAction<{ id: string; accept: boolean; reason?: string; requireEvidence?: boolean }>,
    ) {
      const stamp = nowIso()
      const task = state.tasks.entities[action.payload.id]
      if (!task) return
      const run = latestRunForTask(
        Object.values(state.agentRuns.entities).filter((item): item is AgentRun => Boolean(item)),
        task.id,
      )
      const verdict = gradeTask(task, run, { requireEvidence: action.payload.requireEvidence })
      if (action.payload.accept) {
        if (!verdict.canAccept) return
        tasksAdapter.updateOne(state.tasks, {
          id: action.payload.id,
          changes: {
            reviewAt: null,
            // 验收通过后，上一次退回原因不再需要回灌给 agent。
            reviewNote: '',
            stage: 'done',
            status: 'completed',
            completedAt: stamp,
            updatedAt: stamp,
          },
        })
        resolutionsAdapter.addOne(
          state.resolutions,
          createResolutionRecord({
            kind: 'review-accept',
            projectId: task.projectId,
            taskId: task.id,
            proposalId: task.proposalId,
            runId: run?.id ?? null,
            grade: verdict.grade,
            evidence: run?.verification ?? null,
            note: '',
            at: stamp,
            snapshot: snapshotForTask(task, run),
          }),
        )
      } else {
        const reason = (action.payload.reason ?? '').trim()
        tasksAdapter.updateOne(state.tasks, {
          id: action.payload.id,
          changes: {
            reviewAt: null,
            // Stage 53 — 退回必须带原因；空原因由调用方拦住，这里再兜一层。
            reviewNote: reason,
            stage: 'doing',
            status: 'open',
            updatedAt: stamp,
          },
        })
        resolutionsAdapter.addOne(
          state.resolutions,
          createResolutionRecord({
            kind: 'review-return',
            projectId: task.projectId,
            taskId: task.id,
            proposalId: task.proposalId,
            runId: run?.id ?? null,
            grade: verdict.grade,
            evidence: run?.verification ?? null,
            note: reason,
            at: stamp,
            snapshot: snapshotForTask(task, run),
          }),
        )
      }
      touch(state)
    },

    /** Stage 81 — M5: accept a plan divergence as a durable resolution record. */
    divergenceAccepted(
      state,
      action: PayloadAction<{
        taskId: string
        divergenceId: string
        projectId?: string | null
        proposalId?: string | null
      }>,
    ) {
      const stamp = nowIso()
      resolutionsAdapter.addOne(
        state.resolutions,
        createResolutionRecord({
          kind: 'divergence-accepted',
          projectId: action.payload.projectId ?? null,
          taskId: action.payload.taskId,
          proposalId: action.payload.proposalId ?? null,
          note: action.payload.divergenceId,
          at: stamp,
        }),
      )
      touch(state)
    },
    /** Stage 81 — M7: record a direct human intervention (hashes + intent). */
    humanInterventionRecorded(
      state,
      action: PayloadAction<{
        taskId?: string | null
        projectId?: string | null
        proposalId?: string | null
        intervention: InterventionRecord
      }>,
    ) {
      const stamp = nowIso()
      resolutionsAdapter.addOne(
        state.resolutions,
        createResolutionRecord({
          kind: 'human-intervention',
          projectId: action.payload.projectId ?? null,
          taskId: action.payload.taskId ?? null,
          proposalId: action.payload.proposalId ?? null,
          note: action.payload.intervention.intent,
          at: stamp,
          intervention: action.payload.intervention,
        }),
      )
      touch(state)
    },
    /** Stage 81 — M6: anchored review comment created from the UI. */
    reviewCommentCreated(state, action: PayloadAction<ReviewComment>) {
      reviewCommentsAdapter.addOne(state.reviewComments, action.payload)
      touch(state)
    },
    consultationCreated(state, action: PayloadAction<Consultation>) {
      consultationsAdapter.addOne(state.consultations, action.payload)
      touch(state)
    },
    /** Stage 82 — answer a consultation: status → answered + write consult-answered resolution. */
    consultationAnswered(
      state,
      action: PayloadAction<{ id: string; optionId: string; note?: string }>,
    ) {
      const current = state.consultations.entities[action.payload.id]
      if (!current) return
      const stamp = nowIso()
      const option = current.options.find((item) => item.id === action.payload.optionId)
      if (!option) return
      const note = (action.payload.note ?? '').trim()
      const resolution = createResolutionRecord({
        kind: 'consult-answered',
        projectId: current.projectId,
        taskId: current.taskId,
        proposalId: current.proposalId,
        note: note ? `${option.label} — ${note}` : option.label,
        at: stamp,
      })
      const answered = answerConsultation(current, {
        optionId: option.id,
        note,
        at: stamp,
        resolutionId: resolution.id,
      })
      if (!answered) return
      consultationsAdapter.updateOne(state.consultations, {
        id: current.id,
        changes: answered,
      })
      resolutionsAdapter.addOne(state.resolutions, resolution)
      touch(state)
    },
    reviewCommentUpdated(
      state,
      action: PayloadAction<{ id: string; patch: Partial<ReviewComment> }>,
    ) {
      reviewCommentsAdapter.updateOne(state.reviewComments, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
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
        changes.reviewAt = null
        changes.reviewNote = ''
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
    /**
     * Stage 50 — markdown arrived from `memo:get`.
     *
     * Not an edit: `updatedAt` stays put so reading a memo never wins a merge
     * against the device that actually changed it.
     */
    memoBodyLoaded(state, action: PayloadAction<{ id: string; body: string; excerpt: string }>) {
      memosAdapter.updateOne(state.memos, {
        id: action.payload.id,
        changes: {
          body: action.payload.body,
          bodyLoaded: true,
          excerpt: action.payload.excerpt,
        },
      })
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
    /** P0-6 — 手动切换提案状态（含归档恢复 / 补记完成）；非法流转直接忽略。 */
    proposalUpdated(state, action: PayloadAction<{ id: string; patch: Partial<Proposal> }>) {
      const current = state.proposals.entities[action.payload.id]
      if (!current) return
      const previousStatus = current.status
      const projectId = current.projectId
      const proposalId = current.id
      const nextStatus = action.payload.patch.status
      if (nextStatus && nextStatus !== previousStatus) {
        const tasks = Object.values(state.tasks.entities).filter(
          (task): task is Task =>
            Boolean(task && !task.deletedAt && task.proposalId === proposalId),
        )
        if (!canTransitionProposalStatus(previousStatus, nextStatus, proposalProgressFromTasks(tasks))) {
          return
        }
      }
      const stamp = nowIso()
      proposalsAdapter.updateOne(state.proposals, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: stamp },
      })
      if (
        nextStatus &&
        nextStatus !== previousStatus &&
        (nextStatus === 'done' || nextStatus === 'archived')
      ) {
        resolutionsAdapter.addOne(
          state.resolutions,
          createResolutionRecord({
            kind: 'proposal-close',
            projectId,
            proposalId,
            note: nextStatus,
            at: stamp,
          }),
        )
      }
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

    /** Stage 6: the starter catalog, laid down once per library. */
    linksSeeded(
      state,
      action: PayloadAction<{ categories: LinkCategory[]; links: WebLink[] }>,
    ) {
      if (state.linksSeededAt) return
      linkCategoriesAdapter.upsertMany(state.linkCategories, action.payload.categories)
      linksAdapter.upsertMany(state.links, action.payload.links)
      state.linksSeededAt = nowIso()
      touch(state)
    },


    /* ── Stage 10: agent configuration ─────────────────────────────────── */

    /** Stage 29 — lay down the starter tags exactly once. */
    tagsSeeded(state, action: PayloadAction<Tag[]>) {
      if (state.tagsSeededAt) return
      tagsAdapter.upsertMany(state.tags, action.payload)
      state.tagsSeededAt = nowIso()
      touch(state)
    },

    /** Stage 11 — a run opens; finishing it updates the same row. */
    runStarted(state, action: PayloadAction<AgentRun>) {
      agentRunsAdapter.upsertOne(state.agentRuns, action.payload)
      touch(state)
    },
    runFinished(
      state,
      action: PayloadAction<{ id: string; patch: Partial<AgentRun> }>,
    ) {
      agentRunsAdapter.updateOne(state.agentRuns, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    runDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      agentRunsAdapter.updateOne(state.agentRuns, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      touch(state)
    },

    linkCreated(state, action: PayloadAction<WebLink>) {
      linksAdapter.addOne(state.links, action.payload)
      touch(state)
    },
    linkUpdated(state, action: PayloadAction<{ id: string; patch: Partial<WebLink> }>) {
      linksAdapter.updateOne(state.links, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    linkDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      linksAdapter.updateOne(state.links, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      touch(state)
    },
    linkRestored(state, action: PayloadAction<string>) {
      linksAdapter.updateOne(state.links, {
        id: action.payload,
        changes: { deletedAt: null, updatedAt: nowIso() },
      })
      touch(state)
    },

    linkCategoryCreated(state, action: PayloadAction<LinkCategory>) {
      linkCategoriesAdapter.addOne(state.linkCategories, action.payload)
      touch(state)
    },
    linkCategoryUpdated(
      state,
      action: PayloadAction<{ id: string; patch: Partial<LinkCategory> }>,
    ) {
      linkCategoriesAdapter.updateOne(state.linkCategories, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    /** Deleting a category keeps its links: they fall back to 未分类. */
    linkCategoryDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      const id = action.payload
      linkCategoriesAdapter.updateOne(state.linkCategories, {
        id,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      for (const link of Object.values(state.links.entities)) {
        if (link && link.categoryId === id && !link.deletedAt) {
          linksAdapter.updateOne(state.links, {
            id: link.id,
            changes: { categoryId: null, updatedAt: stamp },
          })
        }
      }
      touch(state)
    },
  },
})

export const entitiesActions = librarySlice.actions
export const entitiesReducer = librarySlice.reducer
export type { EntitiesState as LibraryStoreState }
