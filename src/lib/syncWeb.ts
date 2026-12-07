/**
 * Stage 20 — 网页端读取同步仓库里的「项目展示包」。
 *
 * 桌面端走 bridge 读本地文件；网页端没有文件系统，改为从公开基址
 * （默认 raw.githubusercontent.com 的同步仓库）读取后端预生成的 JSON/图片。
 * 通过 `VITE_SYNC_WEB_BASE` 可指向 CDN、GitHub Pages 或自建静态服务。
 */
export const SYNC_WEB_BASE = (
  (import.meta.env.VITE_SYNC_WEB_BASE as string | undefined) ||
  'https://raw.githubusercontent.com/math4mad/tiny-todo-sync/main'
).replace(/\/+$/, '')

export async function fetchBundleFile<T>(
  projectKey: string,
  file: 'docs.json' | 'git.json' | 'index.json',
): Promise<T> {
  const url = `${SYNC_WEB_BASE}/projects/${encodeURIComponent(projectKey)}/${file}`
  const response = await fetch(url, { cache: 'no-cache' })
  if (!response.ok) {
    throw new Error(`同步数据不可用（HTTP ${response.status}）：${file}`)
  }
  return (await response.json()) as T
}

export function bundleAssetUrl(projectKey: string, name: string): string {
  return `${SYNC_WEB_BASE}/projects/${encodeURIComponent(projectKey)}/snapshots/${encodeURIComponent(name)}`
}
