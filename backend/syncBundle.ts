/**
 * Stage 20 — 把项目文档 / Git 图 / 快照写进同步仓库的 `projects/` 目录。
 *
 * 所有 IO 与业务函数都从参数注入，便于单测；main.ts 用 tjs 的 fs 与现有的
 * `projectDocs` / `gitGraph` 组装。
 */
import type { ProjectDocs } from '../src/shared/docs'
import type { GitGraph } from '../src/shared/git'
import { SYNC_BUNDLE_DIR, type SyncProjectsManifest } from '../src/shared/syncBundle'

export interface BundleProject {
  key: string
  name: string
  repo: { kind: 'local' | 'remote'; target: string }
}

export interface BundleDeps {
  dir: string
  home: string
  cache: string
  listProjects: () => BundleProject[]
  docs: (repo: BundleProject['repo'], home: string) => Promise<ProjectDocs>
  graph: (repo: BundleProject['repo'], cache: string, home: string) => Promise<GitGraph>
  mkdir: (path: string) => Promise<void>
  writeFile: (path: string, data: string | Uint8Array) => Promise<void>
  readFile: (path: string) => Promise<Uint8Array>
  now: () => string
}

const safeKey = (key: string) => key.replace(/[^a-zA-Z0-9._-]/g, '_')

export async function writeProjectBundles(deps: BundleDeps): Promise<SyncProjectsManifest> {
  const root = `${deps.dir}/${SYNC_BUNDLE_DIR}`
  await deps.mkdir(root)
  const projects = deps.listProjects().filter((project) => project.repo?.target?.trim())
  const manifest: SyncProjectsManifest = { generatedAt: deps.now(), projects: [] }

  for (const project of projects) {
    const key = safeKey(project.key)
    try {
      const [docs, graph] = await Promise.all([
        deps.docs(project.repo, deps.home),
        deps.graph(project.repo, deps.cache, deps.home),
      ])
      const target = `${root}/${key}`
      await deps.mkdir(target)
      // 公开仓库不应暴露本机绝对路径；图片在同步前先按本地路径读取。
      const { path: localPath, ...publicDocs } = docs
      await deps.writeFile(`${target}/docs.json`, JSON.stringify(publicDocs))
      await deps.writeFile(`${target}/git.json`, JSON.stringify(graph))
      if (localPath && docs.snapshots.length) {
        await deps.mkdir(`${target}/snapshots`)
        for (const shot of docs.snapshots) {
          try {
            const bytes = await deps.readFile(`${localPath}/${shot.rel}`)
            await deps.writeFile(`${target}/snapshots/${shot.name}`, bytes)
          } catch {
            // 单张图读不到不影响其它文件
          }
        }
      }
      manifest.projects.push({ key, name: project.name, path: `${SYNC_BUNDLE_DIR}/${key}` })
    } catch {
      // 单个项目失败不阻断整体同步
    }
  }

  await deps.writeFile(`${root}/index.json`, JSON.stringify(manifest))
  return manifest
}
