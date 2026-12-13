/**
 * Entity selectors — the flat pool, one per adapter.
 *
 * The store keeps entities normalised and *flat* (`entities.tasks`,
 * `entities.projects`, …) on purpose: the library file in iCloud is merged
 * item-by-item, last write wins, so every row has to be independently
 * mergeable. A project aggregate that owned its tasks would make two devices
 * adding a task to the same project conflict on one row.
 *
 * Project-shaped reads therefore belong to `workspace.ts`, which indexes this
 * pool once per change instead of duplicating it into the state tree.
 */
import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from '../index'
import {
  agentModelsAdapter,
  agentProvidersAdapter,
  agentRunsAdapter,
  agentsAdapter,
  areasAdapter,
  chatMessagesAdapter,
  linkCategoriesAdapter,
  linksAdapter,
  mcpServersAdapter,
  memosAdapter,
  projectsAdapter,
  proposalsAdapter,
  roomAgentCardsAdapter,
  roomPostsAdapter,
  roomTopicsAdapter,
  roomsAdapter,
  skillLinksAdapter,
  tagsAdapter,
  tasksAdapter,
} from '../librarySlice'
import type {
  AgentModel,
  AgentProfile,
  AgentProvider,
  AgentRun,
  Area,
  BillingPolicy,
  ChatMessage,
  Library,
  LinkCategory,
  McpServer,
  Memo,
  Project,
  Proposal,
  RoomAgentCard,
  RoomBoard,
  RoomPost,
  RoomTopic,
  SkillLink,
  Tag,
  Task,
  WebLink,
} from '@/shared/types'
import { LIBRARY_VERSION } from '@/shared/types'

const taskSelectors = tasksAdapter.getSelectors()
const projectSelectors = projectsAdapter.getSelectors()
const areaSelectors = areasAdapter.getSelectors()
const tagSelectors = tagsAdapter.getSelectors()
const memoSelectors = memosAdapter.getSelectors()
const proposalSelectors = proposalsAdapter.getSelectors()
const chatMessageSelectors = chatMessagesAdapter.getSelectors()
const skillLinkSelectors = skillLinksAdapter.getSelectors()
const linkCategorySelectors = linkCategoriesAdapter.getSelectors()
const linkSelectors = linksAdapter.getSelectors()
const agentProviderSelectors = agentProvidersAdapter.getSelectors()
const agentModelSelectors = agentModelsAdapter.getSelectors()
const agentSelectors = agentsAdapter.getSelectors()
const mcpServerSelectors = mcpServersAdapter.getSelectors()
const agentRunSelectors = agentRunsAdapter.getSelectors()
const roomSelectors = roomsAdapter.getSelectors()
const roomTopicSelectors = roomTopicsAdapter.getSelectors()
const roomPostSelectors = roomPostsAdapter.getSelectors()
const roomAgentCardSelectors = roomAgentCardsAdapter.getSelectors()

/* ── raw adapter lists (tombstones included) ─────────────────────────────── */

export const selectAllTasks = (state: RootState): Task[] =>
  taskSelectors.selectAll(state.entities.tasks)
export const selectAllProjects = (state: RootState): Project[] =>
  projectSelectors.selectAll(state.entities.projects)
export const selectAllAreas = (state: RootState): Area[] =>
  areaSelectors.selectAll(state.entities.areas)
export const selectAllTags = (state: RootState): Tag[] =>
  tagSelectors.selectAll(state.entities.tags)
export const selectAllProposals = (state: RootState): Proposal[] =>
  proposalSelectors.selectAll(state.entities.proposals)
export const selectAllMemos = (state: RootState): Memo[] =>
  memoSelectors.selectAll(state.entities.memos)
export const selectAllChatMessages = (state: RootState): ChatMessage[] =>
  chatMessageSelectors.selectAll(state.entities.chatMessages)
export const selectAllSkillLinks = (state: RootState): SkillLink[] =>
  skillLinkSelectors.selectAll(state.entities.skillLinks)
export const selectAllLinkCategories = (state: RootState): LinkCategory[] =>
  linkCategorySelectors.selectAll(state.entities.linkCategories)
export const selectAllLinks = (state: RootState): WebLink[] =>
  linkSelectors.selectAll(state.entities.links)
export const selectAllAgentProviders = (state: RootState): AgentProvider[] =>
  agentProviderSelectors.selectAll(state.entities.agentProviders)
export const selectAllAgentModels = (state: RootState): AgentModel[] =>
  agentModelSelectors.selectAll(state.entities.agentModels)
export const selectAllAgents = (state: RootState): AgentProfile[] =>
  agentSelectors.selectAll(state.entities.agents)
export const selectAllMcpServers = (state: RootState): McpServer[] =>
  mcpServerSelectors.selectAll(state.entities.mcpServers)
export const selectAllAgentRuns = (state: RootState): AgentRun[] =>
  agentRunSelectors.selectAll(state.entities.agentRuns)
export const selectAllRooms = (state: RootState): RoomBoard[] =>
  roomSelectors.selectAll(state.entities.rooms)
export const selectAllRoomTopics = (state: RootState): RoomTopic[] =>
  roomTopicSelectors.selectAll(state.entities.roomTopics)
export const selectAllRoomPosts = (state: RootState): RoomPost[] =>
  roomPostSelectors.selectAll(state.entities.roomPosts)
export const selectAllRoomAgentCards = (state: RootState): RoomAgentCard[] =>
  roomAgentCardSelectors.selectAll(state.entities.roomAgentCards)

/* ── live rows (no tombstones), in adapter order ─────────────────────────── */

export const selectTasks = createSelector([selectAllTasks], (tasks) =>
  tasks.filter((task) => !task.deletedAt),
)
export const selectProjects = createSelector([selectAllProjects], (projects) =>
  projects.filter((project) => !project.deletedAt),
)
export const selectAreas = createSelector([selectAllAreas], (areas) =>
  areas.filter((area) => !area.deletedAt),
)
export const selectTags = createSelector([selectAllTags], (tags) =>
  tags.filter((tag) => !tag.deletedAt),
)
export const selectProposals = createSelector([selectAllProposals], (proposals) =>
  proposals.filter((proposal) => !proposal.deletedAt),
)
export const selectMemos = createSelector([selectAllMemos], (memos) =>
  memos.filter((memo) => !memo.deletedAt),
)
export const selectChatMessages = createSelector([selectAllChatMessages], (messages) =>
  messages.filter((message) => !message.deletedAt),
)
/** One to-do's conversation, oldest message first. */
export const selectChatMessagesForTask = createSelector(
  [selectChatMessages, (_state: RootState, taskId: string | null) => taskId],
  (messages, taskId): ChatMessage[] =>
    taskId ? messages.filter((message) => message.taskId === taskId) : [],
)
/** The project-level thread (taskId null), not every task conversation. */
export const selectChatMessagesForProject = createSelector(
  [selectChatMessages, (_state: RootState, projectId: string | null) => projectId],
  (messages, projectId): ChatMessage[] =>
    projectId
      ? messages.filter((message) => !message.taskId && message.projectId === projectId)
      : [],
)
export const selectSkillLinks = createSelector([selectAllSkillLinks], (links) =>
  links.filter((link) => !link.deletedAt),
)
export const selectLinks = createSelector([selectAllLinks], (links) =>
  links.filter((link) => !link.deletedAt),
)
export const selectLinkCategories = createSelector([selectAllLinkCategories], (categories) =>
  categories.filter((category) => !category.deletedAt),
)
export const selectAgentProviders = createSelector([selectAllAgentProviders], (providers) =>
  providers.filter((provider) => !provider.deletedAt),
)
export const selectAgentModels = createSelector([selectAllAgentModels], (models) =>
  models.filter((model) => !model.deletedAt),
)
export const selectAgents = createSelector([selectAllAgents], (agents) =>
  agents.filter((agent) => !agent.deletedAt),
)
export const selectMcpServers = createSelector([selectAllMcpServers], (servers) =>
  servers.filter((server) => !server.deletedAt),
)
export const selectAgentRuns = createSelector([selectAllAgentRuns], (runs) =>
  runs.filter((run) => !run.deletedAt),
)
export const selectRooms = createSelector([selectAllRooms], (rooms) =>
  rooms.filter((room) => !room.deletedAt),
)
/** 一个 room 下的 topics，按创建时间排序。 */
export const selectRoomTopics = createSelector(
  [selectAllRoomTopics, (_state: RootState, roomId: string | null) => roomId],
  (topics, roomId): RoomTopic[] =>
    roomId ? topics.filter((topic) => !topic.deletedAt && topic.roomId === roomId) : [],
)
/** 一个 topic 下的帖子，按时间排序（adapter 已保证顺序）。 */
export const selectRoomPosts = createSelector(
  [selectAllRoomPosts, (_state: RootState, topicId: string | null) => topicId],
  (posts, topicId): RoomPost[] =>
    topicId ? posts.filter((post) => !post.deletedAt && post.topicId === topicId) : [],
)
/** 一个 room 下的代理卡（墓碑已过滤），按创建时间排序。 */
export const selectRoomAgentCards = createSelector(
  [selectAllRoomAgentCards, (_state: RootState, roomId: string | null) => roomId],
  (cards, roomId): RoomAgentCard[] =>
    roomId ? cards.filter((card) => !card.deletedAt && card.roomId === roomId) : [],
)

/* ── single rows: O(1) map lookups, tombstone-aware ──────────────────────── */

function liveRow<T extends { deletedAt: string | null }>(row: T | undefined): T | null {
  return row && !row.deletedAt ? row : null
}

export const selectTaskById = (state: RootState, id: string | null): Task | null =>
  id ? liveRow(state.entities.tasks.entities[id]) : null

export const selectProjectById = (state: RootState, id: string | null): Project | null =>
  id ? liveRow(state.entities.projects.entities[id]) : null

export const selectAreaById = (state: RootState, id: string | null): Area | null =>
  id ? liveRow(state.entities.areas.entities[id]) : null

export const selectTagById = (state: RootState, id: string | null): Tag | null =>
  id ? liveRow(state.entities.tags.entities[id]) : null

export const selectProposalById = (state: RootState, id: string | null): Proposal | null =>
  id ? liveRow(state.entities.proposals.entities[id]) : null

export const selectMemoById = (state: RootState, id: string | null): Memo | null =>
  id ? liveRow(state.entities.memos.entities[id]) : null

export const selectRoomById = (state: RootState, id: string | null): RoomBoard | null =>
  id ? liveRow(state.entities.rooms.entities[id]) : null

export const selectRoomTopicById = (state: RootState, id: string | null): RoomTopic | null =>
  id ? liveRow(state.entities.roomTopics.entities[id]) : null

export const selectRoomAgentCardById = (state: RootState, id: string | null): RoomAgentCard | null =>
  id ? liveRow(state.entities.roomAgentCards.entities[id]) : null

/* ── sync / persistence ──────────────────────────────────────────────────── */

export const selectLinksSeededAt = (state: RootState): string | null => state.entities.linksSeededAt
export const selectAgentsSeededAt = (state: RootState): string | null => state.entities.agentsSeededAt
export const selectTagsSeededAt = (state: RootState): string | null => state.entities.tagsSeededAt
export const selectBillingPolicy = (state: RootState): BillingPolicy =>
  state.entities.billingPolicy ?? 'any'
export const selectLibraryLoaded = (state: RootState): boolean => state.entities.loaded
export const selectLibraryUpdatedAt = (state: RootState): string => state.entities.updatedAt

/** The persisted shape, rebuilt from the adapters on every save. */
export const selectLibrary = createSelector(
  [
    selectAllTasks,
    selectAllMemos,
    selectAllChatMessages,
    selectAllProjects,
    selectAllAreas,
    selectAllTags,
    selectAllProposals,
    selectAllSkillLinks,
    selectAllLinkCategories,
    selectAllLinks,
    selectAllAgentProviders,
    selectAllAgentModels,
    selectAllAgents,
    selectAllMcpServers,
    selectAllAgentRuns,
    selectAllRooms,
    selectAllRoomTopics,
    selectAllRoomPosts,
    selectAllRoomAgentCards,
    selectLinksSeededAt,
    selectAgentsSeededAt,
    selectTagsSeededAt,
    selectBillingPolicy,
    selectLibraryUpdatedAt,
  ],
  (
    tasks,
    memos,
    chatMessages,
    projects,
    areas,
    tags,
    proposals,
    skillLinks,
    linkCategories,
    links,
    agentProviders,
    agentModels,
    agents,
    mcpServers,
    agentRuns,
    rooms,
    roomTopics,
    roomPosts,
    roomAgentCards,
    linksSeededAt,
    agentsSeededAt,
    tagsSeededAt,
    billingPolicy,
    updatedAt,
  ): Library => ({
    version: LIBRARY_VERSION,
    tasks,
    memos,
    chatMessages,
    projects,
    areas,
    tags,
    proposals,
    skillLinks,
    linkCategories,
    links,
    agentProviders,
    agentModels,
    agents,
    mcpServers,
    agentRuns,
    rooms,
    roomTopics,
    roomPosts,
    roomAgentCards,
    linksSeededAt,
    agentsSeededAt,
    tagsSeededAt,
    billingPolicy,
    updatedAt,
  }),
)
