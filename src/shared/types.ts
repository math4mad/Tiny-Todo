/**
 * Data model shared by the page and the backend.
 *
 * Everything is plain JSON so the whole library can live in a single file in
 * iCloud Drive and merge item-by-item across devices (last write wins, per
 * entity, by `updatedAt`).
 */

export const LIBRARY_VERSION = 5

export type Id = string

export type TaskStatus = 'open' | 'completed' | 'canceled'

/** Kanban column a task lives in. `done` mirrors `status === 'completed'`. */
export type KanbanStage = 'inbox' | 'todo' | 'doing' | 'done'

export const KANBAN_STAGES: KanbanStage[] = ['inbox', 'todo', 'doing', 'done']

/** Reserved shortcut kinds for the Stage 2 dock (not persisted yet). */
export type ShortcutKind = 'url' | 'folder' | 'book'

export interface ShortcutSlot {
  kind: ShortcutKind
  /** Where the shortcut points: a URL, a folder path, or a book path. */
  target: string
}

/** `'someday'`, a local `YYYY-MM-DD` day, or null (= anytime / inbox). */
export type When = 'someday' | string | null

export type Priority = 0 | 1 | 2 | 3

export type RepeatFreq = 'daily' | 'weekly' | 'monthly' | 'yearly'

export interface RepeatRule {
  freq: RepeatFreq
  interval: number
}

export interface ChecklistItem {
  id: Id
  title: string
  done: boolean
}

export interface Task {
  id: Id
  title: string
  notes: string
  status: TaskStatus
  /** kanban column; derived from status/project/date for older libraries */
  stage: KanbanStage
  /** null = Inbox */
  projectId: Id | null
  tagIds: Id[]
  /** scheduled bucket: a day key, 'someday', or null */
  when: When
  /** hard due date, a day key */
  deadline: string | null
  priority: Priority
  checklist: ChecklistItem[]
  repeat: RepeatRule | null
  /** manual ordering inside a list */
  order: number
  createdAt: string
  updatedAt: string
  completedAt: string | null
  /** tombstones keep deletions in sync across devices */
  deletedAt: string | null
}

/**
 * A markdown memo attached to a to-do. One to-do can own any number of memos;
 * `taskId` is nullable so a memo survives (as a loose note) if its to-do is
 * deleted, and can be re-attached later.
 */
export interface Memo {
  id: Id
  taskId: Id | null
  title: string
  /** markdown source */
  body: string
  pinned: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/**
 * Where a project's source lives (Stage 7). `local` is an absolute folder path
 * on this machine; `remote` is a git URL the backend clones into the app cache
 * the first time the graph is opened.
 */
export type RepoKind = 'local' | 'remote'

export const REPO_KINDS: RepoKind[] = ['local', 'remote']

export interface RepoRef {
  kind: RepoKind
  /** absolute folder path (`local`) or a git URL such as https://…/repo.git (`remote`) */
  target: string
}

export interface Project {
  id: Id
  /** stable, human-typable handle used by `tiny-todo://projects/<key>` */
  key: string
  title: string
  notes: string
  areaId: Id | null
  color: string
  icon: string
  /** null = this project has no git repo, so no git tree is shown */
  repo: RepoRef | null
  order: number
  createdAt: string
  updatedAt: string
  completedAt: string | null
  deletedAt: string | null
}

export interface Area {
  id: Id
  title: string
  color: string
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export interface Tag {
  id: Id
  title: string
  color: string
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/**
 * A skill from the SKILL-ROUTE catalog attached to a project.
 *
 * The skill itself lives outside the library (it is a file on disk, see
 * `shared/skills.ts`); only the link is persisted, so attaching a skill costs
 * a few bytes and syncs through iCloud like everything else.
 */
export interface SkillLink {
  id: Id
  /** catalog id, e.g. `sk_repo-frontend-tinyjs` */
  skillId: string
  projectId: Id
  /** what this project uses the skill for */
  note: string
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/**
 * How a shelf link may be consumed. `human-only` keeps it out of agent reach
 * (a login wall, a site that forbids scraping); `mcp-proxy` lets the backend
 * fetch and clean the page; `api-endpoint` says the URL already returns data an
 * agent can read verbatim (JSON, plain text).
 */
export type LinkAccessMode = 'human-only' | 'mcp-proxy' | 'api-endpoint'

export const LINK_ACCESS_MODES: LinkAccessMode[] = ['human-only', 'mcp-proxy', 'api-endpoint']

/**
 * A dev web link kept in the dock's link shelf (Stage 6).
 *
 * Both the link and its category live in the library so they sync through
 * iCloud like everything else; nothing about a link is fetched at runtime, so
 * the page works offline and the catalog is yours to edit.
 */
export interface WebLink {
  id: Id
  /** null = 未分类 / no category */
  categoryId: Id | null
  title: string
  url: string
  notes: string
  /** how an agent may read it — see `LinkAccessMode` */
  accessMode: LinkAccessMode
  /** stuck to the top of its category */
  pinned: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** A user-edit group of links, e.g. “TS/JS”, “LLM”. */
export interface LinkCategory {
  id: Id
  title: string
  color: string
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export interface Library {
  version: number
  tasks: Task[]
  memos: Memo[]
  projects: Project[]
  areas: Area[]
  tags: Tag[]
  skillLinks: SkillLink[]
  linkCategories: LinkCategory[]
  links: WebLink[]
  /** set once the starter catalog has been laid down; null = never seeded */
  linksSeededAt: string | null
  updatedAt: string
}

export const PROJECT_COLORS = [
  '#6d5efc',
  '#0a84ff',
  '#30b0c7',
  '#30d158',
  '#ff9f0a',
  '#ff453a',
  '#ff375f',
  '#bf5af2',
] as const

export const PRIORITY_COLORS: Record<Priority, string> = {
  0: 'transparent',
  1: '#0a84ff',
  2: '#ff9f0a',
  3: '#ff453a',
}

export function createId(prefix = 'id'): Id {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replaceAll('-', '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14)
  return `${prefix}_${random}`
}

export function emptyLibrary(): Library {
  return {
    version: LIBRARY_VERSION,
    tasks: [],
    memos: [],
    projects: [],
    areas: [],
    tags: [],
    skillLinks: [],
    linkCategories: [],
    links: [],
    linksSeededAt: null,
    updatedAt: new Date().toISOString(),
  }
}
