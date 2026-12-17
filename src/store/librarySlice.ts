import { mergeModelManifest } from '@/lib/modelManifest'
import { createEntityAdapter, createSlice, type EntityState, type PayloadAction } from '@reduxjs/toolkit'
import {
  createId,
  type AgentModel,
  type AgentProfile,
  type AgentProvider,
  type AgentRun,
  type Area,
  type BillingPolicy,
  type ChatMessage,
  type KanbanStage,
  type Library,
  type LinkCategory,
  type McpServer,
  type Memo,
  type Project,
  type Proposal,
  type RoomAgentCard,
  type RoomBoard,
  type RoomPost,
  type RoomTopic,
  type SkillLink,
  type Tag,
  type Task,
  type WebLink,
} from '@/shared/types'
import { addDays, addMonths, addYears, dayKey } from '@/shared/dates'
import { gradeTask, latestRunForTask } from '@/shared/rubric'
import { canTransitionProposalStatus, proposalProgressFromTasks } from '@/shared/proposals'
import {
  byLinkOrder,
  byRoomCreated,
  byRoomPostCreated,
  byRunThenCreated,
  byOrderThenLabel,
  byOrderThenName,
  byChatCreated,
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
  sortComparer: byOrderThenTitle,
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

export const chatMessagesAdapter = createEntityAdapter<ChatMessage, string>({
  selectId: (message) => message.id,
  sortComparer: byChatCreated,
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

export const agentProvidersAdapter = createEntityAdapter<AgentProvider, string>({
  selectId: (provider) => provider.id,
  sortComparer: byOrderThenName,
})

export const agentModelsAdapter = createEntityAdapter<AgentModel, string>({
  selectId: (model) => model.id,
  sortComparer: byOrderThenLabel,
})

export const agentsAdapter = createEntityAdapter<AgentProfile, string>({
  selectId: (agent) => agent.id,
  sortComparer: byOrderThenCreated,
})

export const agentRunsAdapter = createEntityAdapter<AgentRun, string>({
  selectId: (run) => run.id,
  sortComparer: byRunThenCreated,
})

export const mcpServersAdapter = createEntityAdapter<McpServer, string>({
  selectId: (server) => server.id,
  sortComparer: byOrderThenName,
})

export const roomsAdapter = createEntityAdapter<RoomBoard, string>({
  selectId: (room) => room.id,
  sortComparer: byRoomCreated,
})

export const roomTopicsAdapter = createEntityAdapter<RoomTopic, string>({
  selectId: (topic) => topic.id,
  sortComparer: byRoomCreated,
})

export const roomPostsAdapter = createEntityAdapter<RoomPost, string>({
  selectId: (post) => post.id,
  sortComparer: byRoomPostCreated,
})

export const roomAgentCardsAdapter = createEntityAdapter<RoomAgentCard, string>({
  selectId: (card) => card.id,
  sortComparer: byRoomCreated,
})

export interface EntitiesState {
  tasks: EntityState<Task, string>
  memos: EntityState<Memo, string>
  chatMessages: EntityState<ChatMessage, string>
  projects: EntityState<Project, string>
  areas: EntityState<Area, string>
  tags: EntityState<Tag, string>
  proposals: EntityState<Proposal, string>
  skillLinks: EntityState<SkillLink, string>
  linkCategories: EntityState<LinkCategory, string>
  links: EntityState<WebLink, string>
  agentProviders: EntityState<AgentProvider, string>
  agentModels: EntityState<AgentModel, string>
  agents: EntityState<AgentProfile, string>
  mcpServers: EntityState<McpServer, string>
  agentRuns: EntityState<AgentRun, string>
  rooms: EntityState<RoomBoard, string>
  roomTopics: EntityState<RoomTopic, string>
  roomPosts: EntityState<RoomPost, string>
  roomAgentCards: EntityState<RoomAgentCard, string>
  billingPolicy: BillingPolicy
  linksSeededAt: string | null
  agentsSeededAt: string | null
  tagsSeededAt: string | null
  loaded: boolean
  updatedAt: string
}

const initialState: EntitiesState = {
  tasks: tasksAdapter.getInitialState(),
  memos: memosAdapter.getInitialState(),
  chatMessages: chatMessagesAdapter.getInitialState(),
  projects: projectsAdapter.getInitialState(),
  areas: areasAdapter.getInitialState(),
  tags: tagsAdapter.getInitialState(),
  proposals: proposalsAdapter.getInitialState(),
  skillLinks: skillLinksAdapter.getInitialState(),
  linkCategories: linkCategoriesAdapter.getInitialState(),
  links: linksAdapter.getInitialState(),
  agentProviders: agentProvidersAdapter.getInitialState(),
  agentModels: agentModelsAdapter.getInitialState(),
  agents: agentsAdapter.getInitialState(),
  mcpServers: mcpServersAdapter.getInitialState(),
  agentRuns: agentRunsAdapter.getInitialState(),
  rooms: roomsAdapter.getInitialState(),
  roomTopics: roomTopicsAdapter.getInitialState(),
  roomPosts: roomPostsAdapter.getInitialState(),
  roomAgentCards: roomAgentCardsAdapter.getInitialState(),
  billingPolicy: 'any',
  linksSeededAt: null,
  agentsSeededAt: null,
  tagsSeededAt: null,
  loaded: false,
  updatedAt: new Date(0).toISOString(),
}

function applyLibrary(state: EntitiesState, raw: Library) {
  const library = normalizeLibrary(raw)
  state.tasks = tasksAdapter.setAll(state.tasks, library.tasks)
  state.memos = memosAdapter.setAll(state.memos, library.memos)
  state.chatMessages = chatMessagesAdapter.setAll(state.chatMessages, library.chatMessages)
  state.projects = projectsAdapter.setAll(state.projects, library.projects)
  state.areas = areasAdapter.setAll(state.areas, library.areas)
  state.tags = tagsAdapter.setAll(state.tags, library.tags)
  state.proposals = proposalsAdapter.setAll(state.proposals, library.proposals)
  state.skillLinks = skillLinksAdapter.setAll(state.skillLinks, library.skillLinks)
  state.linkCategories = linkCategoriesAdapter.setAll(state.linkCategories, library.linkCategories)
  state.links = linksAdapter.setAll(state.links, library.links)
  state.agentProviders = agentProvidersAdapter.setAll(state.agentProviders, library.agentProviders)
  state.agentModels = agentModelsAdapter.setAll(state.agentModels, library.agentModels)
  state.agents = agentsAdapter.setAll(state.agents, library.agents)
  state.mcpServers = mcpServersAdapter.setAll(state.mcpServers, library.mcpServers)
  state.agentRuns = agentRunsAdapter.setAll(state.agentRuns, library.agentRuns)
  state.rooms = roomsAdapter.setAll(state.rooms, library.rooms)
  state.roomTopics = roomTopicsAdapter.setAll(state.roomTopics, library.roomTopics)
  state.roomPosts = roomPostsAdapter.setAll(state.roomPosts, library.roomPosts)
  state.roomAgentCards = roomAgentCardsAdapter.setAll(state.roomAgentCards, library.roomAgentCards)
  state.billingPolicy = library.billingPolicy
  state.linksSeededAt = library.linksSeededAt
  state.agentsSeededAt = library.agentsSeededAt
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
      if (action.payload.accept) {
        const task = state.tasks.entities[action.payload.id]
        if (!task) return
        const run = latestRunForTask(
          Object.values(state.agentRuns.entities).filter((item): item is AgentRun => Boolean(item)),
          task.id,
        )
        const verdict = gradeTask(task, run, { requireEvidence: action.payload.requireEvidence })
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
      } else {
        tasksAdapter.updateOne(state.tasks, {
          id: action.payload.id,
          changes: {
            reviewAt: null,
            // Stage 53 — 退回必须带原因；空原因由调用方拦住，这里再兜一层。
            reviewNote: (action.payload.reason ?? '').trim(),
            stage: 'doing',
            status: 'open',
            updatedAt: stamp,
          },
        })
      }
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

    chatMessageCreated(state, action: PayloadAction<ChatMessage>) {
      chatMessagesAdapter.addOne(state.chatMessages, action.payload)
      touch(state)
    },
    chatMessageDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      chatMessagesAdapter.updateOne(state.chatMessages, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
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
      const nextStatus = action.payload.patch.status
      if (nextStatus && nextStatus !== current.status) {
        const tasks = Object.values(state.tasks.entities).filter(
          (task): task is Task =>
            Boolean(task && !task.deletedAt && task.proposalId === current.id),
        )
        if (!canTransitionProposalStatus(current.status, nextStatus, proposalProgressFromTasks(tasks))) {
          return
        }
      }
      proposalsAdapter.updateOne(state.proposals, {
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

    /** The starter providers / models / MCP servers, laid down once per library. */
    /** Stage 29 — lay down the starter tags exactly once. */
    tagsSeeded(state, action: PayloadAction<Tag[]>) {
      if (state.tagsSeededAt) return
      tagsAdapter.upsertMany(state.tags, action.payload)
      state.tagsSeededAt = nowIso()
      touch(state)
    },

    agentsSeeded(
      state,
      action: PayloadAction<{
        providers: AgentProvider[]
        models: AgentModel[]
        agents: AgentProfile[]
        mcpServers: McpServer[]
      }>,
    ) {
      if (state.agentsSeededAt) return
      agentProvidersAdapter.upsertMany(state.agentProviders, action.payload.providers)
      agentModelsAdapter.upsertMany(state.agentModels, action.payload.models)
      agentsAdapter.upsertMany(state.agents, action.payload.agents)
      mcpServersAdapter.upsertMany(state.mcpServers, action.payload.mcpServers)
      state.agentsSeededAt = nowIso()
      touch(state)
    },

    providerCreated(state, action: PayloadAction<AgentProvider>) {
      agentProvidersAdapter.addOne(state.agentProviders, action.payload)
      touch(state)
    },
    providerUpdated(state, action: PayloadAction<{ id: string; patch: Partial<AgentProvider> }>) {
      agentProvidersAdapter.updateOne(state.agentProviders, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    /**
     * Deleting a provider takes its models with it, and unbinds any agent left
     * pointing at one — a dangling modelId would fail every dispatch later.
     */
    providerDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      agentProvidersAdapter.updateOne(state.agentProviders, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      const doomed: string[] = []
      for (const model of Object.values(state.agentModels.entities)) {
        if (model && model.providerId === action.payload && !model.deletedAt) doomed.push(model.id)
      }
      for (const id of doomed) {
        agentModelsAdapter.updateOne(state.agentModels, {
          id,
          changes: { deletedAt: stamp, updatedAt: stamp },
        })
        for (const agent of Object.values(state.agents.entities)) {
          if (agent && agent.modelId === id) {
            agentsAdapter.updateOne(state.agents, {
              id: agent.id,
              changes: { modelId: null, updatedAt: stamp },
            })
          }
        }
      }
      touch(state)
    },

    modelCreated(state, action: PayloadAction<AgentModel>) {
      agentModelsAdapter.upsertOne(state.agentModels, action.payload)
      touch(state)
    },
    /** Stage 61 — merge the offline model manifest without touching user edits. */
    modelsManifestMerged(state, action: PayloadAction<AgentModel[]>) {
      const current = Object.values(state.agentModels.entities).filter(
        (model): model is AgentModel => Boolean(model),
      )
      const merged = mergeModelManifest(current, action.payload)
      if (merged.added === 0 && merged.patched === 0) return
      agentModelsAdapter.setAll(state.agentModels, merged.models)
      touch(state)
    },
    modelUpdated(state, action: PayloadAction<{ id: string; patch: Partial<AgentModel> }>) {
      agentModelsAdapter.updateOne(state.agentModels, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    modelDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      agentModelsAdapter.updateOne(state.agentModels, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      for (const agent of Object.values(state.agents.entities)) {
        if (agent && agent.modelId === action.payload) {
          agentsAdapter.updateOne(state.agents, {
            id: agent.id,
            changes: { modelId: null, updatedAt: stamp },
          })
        }
      }
      touch(state)
    },

    agentCreated(state, action: PayloadAction<AgentProfile>) {
      agentsAdapter.addOne(state.agents, action.payload)
      touch(state)
    },
    agentUpdated(state, action: PayloadAction<{ id: string; patch: Partial<AgentProfile> }>) {
      agentsAdapter.updateOne(state.agents, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    agentDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      agentsAdapter.updateOne(state.agents, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      touch(state)
    },

    /** Stage 11 — how strictly to guard paid models (see `BillingPolicy`). */
    billingPolicySet(state, action: PayloadAction<BillingPolicy>) {
      state.billingPolicy = action.payload
      touch(state)
    },

    /** Stage 11 — a dispatch opens a run; finishing it updates the same row. */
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

    mcpServerCreated(state, action: PayloadAction<McpServer>) {
      mcpServersAdapter.addOne(state.mcpServers, action.payload)
      touch(state)
    },
    mcpServerUpdated(state, action: PayloadAction<{ id: string; patch: Partial<McpServer> }>) {
      mcpServersAdapter.updateOne(state.mcpServers, {
        id: action.payload.id,
        changes: { ...action.payload.patch, updatedAt: nowIso() },
      })
      touch(state)
    },
    /** Deleting an MCP server also detaches it from every agent. */
    mcpServerDeleted(state, action: PayloadAction<string>) {
      const stamp = nowIso()
      mcpServersAdapter.updateOne(state.mcpServers, {
        id: action.payload,
        changes: { deletedAt: stamp, updatedAt: stamp },
      })
      for (const agent of Object.values(state.agents.entities)) {
        if (!agent || !agent.mcpServerIds.includes(action.payload)) continue
        agentsAdapter.updateOne(state.agents, {
          id: agent.id,
          changes: {
            mcpServerIds: agent.mcpServerIds.filter((id) => id !== action.payload),
            updatedAt: stamp,
          },
        })
      }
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
