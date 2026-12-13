/**
 * P0-2 — todo.db 的每日快照、保留清理与文件级恢复。
 *
 * 数据库只是 todo.json 的可重建缓存，但缓存也会坏：迁移写坏、两个 Agent
 * 并发写、误删项目……快照与数据库放在同一个 data 目录：
 *
 *   todo-YYYYMMDD.db                    每天一份（同一天只留一份）
 *   todo-YYYYMMDD-HHMMSS-before-restore.db  恢复前对当前库的保险副本
 *   todo-YYYYMMDD-HHMMSS-before-rebuild.db  schema 不匹配、重建前留档
 *
 * 只保留最近 N 天（设置里可调）；最新一份永远保留，避免把唯一的回退点删掉。
 */
import { exists } from './fsutil'

export const DEFAULT_RETENTION_DAYS = 7
export const MIN_RETENTION_DAYS = 1
export const MAX_RETENTION_DAYS = 90

/** 快照文件名：日期 + 可选时间 + 可选用途后缀。 */
const SNAPSHOT_NAME = /^todo-(\d{8})(?:-(\d{6}))?(?:-([a-z][a-z-]*))?\.db$/

export interface SnapshotInfo {
  name: string
  path: string
  /** 文件名里的本地日期，YYYY-MM-DD */
  date: string
  /** 文件名里的本地时间，HH:MM:SS；日常快照为 null */
  time: string | null
  /** 自动快照的用途（before-restore / before-rebuild）；日常快照为 null */
  label: string | null
  sizeBytes: number
}

export interface SnapshotOptions {
  /** 覆盖当天的同名快照（手动“立即备份”用） */
  force?: boolean
  /** 用途后缀；带上它就不再是一天一份，而是每次一份带时间戳的副本 */
  label?: string
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 本地日期的紧凑写法：20261213 */
export function dayKey(date = new Date()): string {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}

function timeKey(date: Date): string {
  return `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

function dateFromDay(day: string): Date {
  return new Date(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8)))
}

function parseName(name: string): { day: string; time: string | null; label: string | null } | null {
  const match = SNAPSHOT_NAME.exec(name)
  if (!match) return null
  return { day: match[1], time: match[2] ?? null, label: match[3] ?? null }
}

/** 保留天数来自设置（app.store），脏数据按默认值 + 夹取处理。 */
export function normalizeRetention(value: unknown): number {
  // 没存过时 app.store 返回 null，不能当成 0（那会被夹到 1 天）
  if (value === null || value === undefined || value === '') return DEFAULT_RETENTION_DAYS
  const days = Math.round(Number(value))
  if (!Number.isFinite(days)) return DEFAULT_RETENTION_DAYS
  return Math.min(MAX_RETENTION_DAYS, Math.max(MIN_RETENTION_DAYS, days))
}

async function describe(dir: string, name: string): Promise<SnapshotInfo | null> {
  const parsed = parseName(name)
  if (!parsed) return null
  const path = `${dir}/${name}`
  let sizeBytes = 0
  try {
    sizeBytes = (await tjs.stat(path)).size
  } catch {
    return null
  }
  return {
    name,
    path,
    date: `${parsed.day.slice(0, 4)}-${parsed.day.slice(4, 6)}-${parsed.day.slice(6, 8)}`,
    time: parsed.time ? `${parsed.time.slice(0, 2)}:${parsed.time.slice(2, 4)}:${parsed.time.slice(4, 6)}` : null,
    label: parsed.label,
    sizeBytes,
  }
}

/** 目录里的快照，最新的在前。读不到目录时返回空列表。 */
export async function listSnapshots(dir: string): Promise<SnapshotInfo[]> {
  let handle: Awaited<ReturnType<typeof tjs.readDir>>
  try {
    handle = await tjs.readDir(dir)
  } catch {
    return []
  }
  const snapshots: SnapshotInfo[] = []
  try {
    for await (const entry of handle) {
      if (!entry.isFile) continue
      const info = await describe(dir, entry.name)
      if (info) snapshots.push(info)
    }
  } finally {
    try {
      await handle.close()
    } catch {
      // 目录句柄已经关了
    }
  }
  // 文件名里的日期 + 时间就是排序键（ISO 风格字符串可直接比较）
  return snapshots.sort((a, b) => (b.date + (b.time ?? '')).localeCompare(a.date + (a.time ?? '')))
}

/**
 * 把当前数据库复制成一份快照。
 *
 * `dbFile` 不存在（首次启动、纯 JSON 模式）时返回 null；日常快照当天已存在时
 * 直接返回那一份，`force` 才会覆盖。复制走临时文件名再 rename，避免半截文件
 * 被当成可恢复的快照。
 */
export async function snapshotDatabase(
  dir: string,
  dbFile: string,
  options: SnapshotOptions = {},
): Promise<SnapshotInfo | null> {
  if (!(await exists(dbFile))) return null
  const now = new Date()
  const name = options.label
    ? `todo-${dayKey(now)}-${timeKey(now)}-${options.label}.db`
    : `todo-${dayKey(now)}.db`
  const target = `${dir}/${name}`

  if (!options.label && !options.force && (await exists(target))) {
    const existing = await describe(dir, name)
    if (existing) return existing
  }

  const temp = `${target}.${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.tmp`
  await tjs.copyFile(dbFile, temp)
  try {
    await tjs.rename(temp, target)
  } catch (error) {
    await tjs.remove(temp).catch(() => undefined)
    throw error
  }
  return describe(dir, name)
}

/** 删除早于“最近 keepDays 天”的快照；最新一份无条件保留。 */
export async function pruneSnapshots(dir: string, keepDays: number): Promise<number> {
  const days = normalizeRetention(keepDays)
  const snapshots = await listSnapshots(dir)
  if (snapshots.length <= 1) return 0
  const cutoff = new Date()
  cutoff.setHours(0, 0, 0, 0)
  cutoff.setDate(cutoff.getDate() - (days - 1))

  let removed = 0
  for (const snapshot of snapshots.slice(1)) {
    const taken = dateFromDay(snapshot.date.replace(/-/g, ''))
    if (taken >= cutoff) continue
    const ok = await tjs
      .remove(snapshot.path)
      .then(() => true)
      .catch(() => false)
    if (ok) removed += 1
  }
  return removed
}

/**
 * 用快照覆盖数据库文件（调用方必须先关闭数据库句柄）。
 *
 * 先复制到临时文件再 rename，失败时原库还在；名字必须来自 listSnapshots，
 * 不允许路径分隔符，避免设置页传进来的字符串写到别处去。
 */
export async function restoreSnapshotFile(dir: string, name: string, dbFile: string): Promise<void> {
  if (!SNAPSHOT_NAME.test(name)) throw new Error('Unknown snapshot')
  const source = `${dir}/${name}`
  if (!(await exists(source))) throw new Error('Snapshot not found')
  const temp = `${dbFile}.restore-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.tmp`
  await tjs.copyFile(source, temp)
  try {
    await tjs.rename(temp, dbFile)
  } catch (error) {
    await tjs.remove(temp).catch(() => undefined)
    throw error
  }
}
