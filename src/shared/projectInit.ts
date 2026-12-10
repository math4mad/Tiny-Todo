// Stage 33 — initialise a project folder from inside the app.
//
// The contract is `docs/for-agents.md`: a project is a folder with
// `.ProjectTask/project.json`, `README.md`, `AGENTS.MD`, `Stage/` and (optional)
// `Snapshot/`. This module turns that contract into
//
//   planProjectInit()  a dry run the dialog shows (files, conflicts, preview)
//   runProjectInit()   the writes
//   initPrompt()       the prompt the user hands to a seat afterwards
//
// Nothing here touches the library: a `.ProjectTask/project.json` is picked up
// by the existing scan (Stage 26), so the project appears on the board the same
// way any dropped-in folder does.
import {
  PROJECT_DIR,
  PROJECT_FILE_NAME,
  keyFromFolder,
  serializeProjectFile,
  type ProjectFile,
} from './projectFile'
import type { Library } from './types'
import { slugify } from './uri'

export interface InitInput {
  /** absolute folder, `~` expanded by the caller */
  path: string
  title: string
  /** defaults to a slug of the title, then the folder name */
  key?: string
  /** the README body; a short template is used when empty */
  readme: string
  /** language / architecture the user typed or pasted → `Stage/init.md` */
  stack: string
  /** run `git init` when the folder is not a repository yet */
  git?: boolean
}

export interface PlannedFile {
  /** path relative to the project folder */
  rel: string
  /** what it will contain, so the dialog can show a real preview */
  bytes: number
  exists: boolean
}

export interface InitConflict {
  kind:
    | 'folder-missing'
    | 'folder-not-empty'
    | 'already-initialised'
    | 'key-taken'
    | 'not-a-folder'
    | 'relative-path'
  message: string
  /** a warning lets the user continue, a blocker does not */
  severity: 'warn' | 'block'
}

export interface InitPlan {
  path: string
  key: string
  title: string
  files: PlannedFile[]
  conflicts: InitConflict[]
  canInit: boolean
  isGitRepo: boolean
}

export interface InitResult {
  ok: boolean
  path: string
  key: string
  created: string[]
  skipped: string[]
  gitInitialised: boolean
  error?: string
  /** the prompt to paste into a seat once the folder exists */
  prompt: string
}

const STAGE_INIT = `# Stage init — 项目初始化

> 由 Tiny-Todo 的「添加项目」生成。把这一节当作第 0 阶段：技术选型先写在下面，
> 之后每个 Stage 记录「需求 / 实现 / 验证」。

## 语言与架构

`;

function readmeTemplate(title: string, stack: string): string {
  const first = stack
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean)
  return [
    `# ${title}`,
    '',
    first ? `> ${first}` : '> 一句话说明它是做什么的。',
    '',
    '## 运行',
    '',
    '```sh',
    '# 待填写：安装、启动、测试',
    '```',
    '',
    '接手的 agent 先读 `AGENTS.MD`，再按 `Stage/init.md` 里的选型开始。',
    '',
  ].join('\n')
}

function agentsTemplate(title: string): string {
  return [
    `# ${title} — Agent 说明`,
    '',
    '## 这个项目是什么',
    '',
    '（一句话）',
    '',
    '## 必须遵守',
    '',
    '- 改动前先读 `Stage/init.md` 与最近的 Stage 文档',
    '- 每个阶段在 `Stage/Stage<N>.md` 里记录需求 / 实现 / 验证',
    '- 提交信息用 `type(scope): summary`，一次提交只做一件事',
    '',
    '## 怎么跑',
    '',
    '```sh',
    '# 安装 / 启动 / 测试',
    '```',
    '',
    '## 边界',
    '',
    '- 不要改动 `.ProjectTask/`',
    '',
  ].join('\n')
}

/** The prompt handed to a seat (or copied by hand) after a successful init. */
export function initPrompt(state: {
  path: string
  title: string
  key: string
  stack: string
  isGitRepo: boolean
}): string {
  const stack = state.stack.trim()
  return [
    `初始化项目「${state.title}」（key: ${state.key}，目录 ${state.path}）。`,
    '',
    state.isGitRepo
      ? '目录已是 git 仓库。'
      : '目录还不是 git 仓库，请先 `git init` 并补一个远端。',
    '',
    '已经生成的结构：`.ProjectTask/project.json`、`README.md`、`AGENTS.MD`、`Stage/init.md`、`Snapshot/`。',
    '',
    stack ? `技术选型（来自 Stage/init.md）：\n\n${stack}` : '技术选型还没写，请先和我确认语言与架构。',
    '',
    '请按 docs/for-agents.md 的约定继续：',
    '1. 补齐 `README.md`（是什么、怎么跑）；',
    '2. 补齐 `AGENTS.MD`（这里的规则、边界、常用命令）；',
    '3. 建 `Stage/Stage1.md` 记录第一阶段的需求 / 实现 / 验证；',
    '4. 需要的话初始化依赖与目录，并把命令写进 README。',
  ].join('\n')
}

export interface PlanContext {
  /** absolute folder after `~` expansion */
  dir: string
  /** entries already in the folder; empty array = empty/missing */
  existing: string[]
  folderExists: boolean
  isDir: boolean
  isGitRepo: boolean
  library: Library
}

/** Turn the inputs plus what is on disk into what the dialog shows. */
export function buildPlan(input: InitInput, context: PlanContext): InitPlan {
  const title = input.title.trim()
  const key = slugify(input.key || '', '') || slugify(title, '') || keyFromFolder(basename(input.path))
  const conflicts: InitConflict[] = []

  // A relative path would be created inside whatever the app's cwd happens to
  // be — always surprising, so require `/…` or `~/…`.
  if (input.path.trim() && !input.path.trim().startsWith('/') && !input.path.trim().startsWith('~/')) {
    conflicts.push({
      kind: 'relative-path',
      message: '请填绝对路径（/Users/… 或 ~/…）',
      severity: 'block',
    })
  }

  if (!context.folderExists) {
    conflicts.push({
      kind: 'folder-missing',
      message: '目录还不存在，会连同父目录一起创建',
      severity: 'warn',
    })
  } else if (!context.isDir) {
    conflicts.push({ kind: 'not-a-folder', message: '这个路径是一个文件，不是目录', severity: 'block' })
  } else {
    const meaningful = context.existing.filter((name) => name !== '.DS_Store')
    if (meaningful.includes(PROJECT_DIR)) {
      conflicts.push({
        kind: 'already-initialised',
        message: '目录里已经有 .ProjectTask/，它已经是一个项目',
        severity: 'block',
      })
    } else if (meaningful.length > 0) {
      conflicts.push({
        kind: 'folder-not-empty',
        message: `目录里已有 ${meaningful.length} 个条目（只补缺失的文件，不覆盖已有内容）`,
        severity: 'warn',
      })
    }
  }

  if (!key) {
    conflicts.push({ kind: 'key-taken', message: '需要项目 key（或名称）', severity: 'block' })
  } else if (
    context.library.projects.some((project) => !project.deletedAt && project.key === key)
  ) {
    conflicts.push({
      kind: 'key-taken',
      message: `项目 key「${key}」已被另一个项目占用`,
      severity: 'block',
    })
  }

  const files: PlannedFile[] = [
    { rel: `${PROJECT_DIR}/${PROJECT_FILE_NAME}`, bytes: 0, exists: false },
    { rel: 'README.md', bytes: (input.readme.trim() || readmeTemplate(title, input.stack)).length, exists: false },
    { rel: 'AGENTS.MD', bytes: agentsTemplate(title).length, exists: false },
    { rel: 'Stage/init.md', bytes: (STAGE_INIT + (input.stack.trim() || '（待填写）') + '\n').length, exists: false },
    { rel: 'Snapshot/.gitkeep', bytes: 0, exists: false },
  ].map((file) => ({ ...file, exists: false }))

  return {
    path: context.dir,
    key,
    title: title || basename(input.path),
    files,
    conflicts,
    canInit: !conflicts.some((conflict) => conflict.severity === 'block'),
    isGitRepo: context.isGitRepo,
  }
}

export function basename(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? path
}

/** The exact bytes each file gets — shared by the plan's preview and the run. */
export function initFiles(input: InitInput, plan: InitPlan): { rel: string; content: string }[] {
  const file: ProjectFile = {
    key: plan.key,
    title: plan.title,
    notes: input.stack.split('\n').map((line) => line.trim()).find(Boolean) ?? '',
  }
  const stack = input.stack.trim()
  return [
    { rel: `${PROJECT_DIR}/${PROJECT_FILE_NAME}`, content: serializeProjectFile(file) },
    {
      rel: 'README.md',
      content: input.readme.trim() ? `${input.readme.trim()}\n` : readmeTemplate(plan.title, stack),
    },
    { rel: 'AGENTS.MD', content: agentsTemplate(plan.title) },
    { rel: 'Stage/init.md', content: `${STAGE_INIT}${stack || '（待填写）'}\n` },
    { rel: 'Snapshot/.gitkeep', content: '' },
  ]
}
