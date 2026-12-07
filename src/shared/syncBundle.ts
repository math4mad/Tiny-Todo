/**
 * Stage 20 — 同步到公开仓库的「项目展示包」。
 *
 * 网页端没有文件系统与 .git，所以后端在同步时把每个项目预生成成小文件：
 *   projects/<key>/docs.json   README / AGENTS / Stage 文本
 *   projects/<key>/git.json    提交图（复用 git:graph 的结果）
 *   projects/<key>/snapshots/  快照图片
 * 网页端只读这些 JSON/图片，不再依赖桌面 bridge。
 */
import type { ProjectDocs } from './docs'
import type { GitGraph } from './git'

export const SYNC_BUNDLE_DIR = 'projects'

export interface ProjectBundle {
  key: string
  name: string
  generatedAt: string
  docs: ProjectDocs
  graph: GitGraph | null
}

export interface SyncProjectsManifest {
  generatedAt: string
  projects: { key: string; name: string; path: string }[]
}
