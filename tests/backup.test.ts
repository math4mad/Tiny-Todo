import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * P0-2 — 快照与恢复的文件层测试。
 *
 * `backend/backup.ts` 只碰 tjs 的文件 API，所以用一个内存文件系统驱动它：
 * 每日快照幂等、强制覆盖、保留天数清理、删除 todo.db 后从快照恢复。
 */
interface Entry {
  dir: boolean
  content: string
}

const files = new Map<string, Entry>()

function seed(path: string, content: string) {
  files.set(path, { dir: false, content })
}
function seedDir(path: string) {
  files.set(path, { dir: true, content: '' })
}
function content(path: string): string | undefined {
  return files.get(path)?.content
}

const tjsStub = {
  async stat(path: string) {
    const entry = files.get(path)
    if (!entry) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    return { isDirectory: entry.dir, isFile: !entry.dir, size: entry.content.length }
  },
  async readDir(path: string) {
    const prefix = path.endsWith('/') ? path : `${path}/`
    const children = [...files.entries()]
      .filter(([key]) => key.startsWith(prefix) && !key.slice(prefix.length).includes('/'))
      .map(([key, entry]) => ({
        name: key.slice(prefix.length),
        isDirectory: entry.dir,
        isFile: !entry.dir,
        isSymbolicLink: false,
      }))
    const handle = (async function* () {
      for (const child of children) yield child
    })() as AsyncIterableIterator<unknown> & { close: () => Promise<void> }
    handle.close = async () => undefined
    return handle
  },
  async copyFile(from: string, to: string) {
    const entry = files.get(from)
    if (!entry) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    seed(to, entry.content)
  },
  async rename(from: string, to: string) {
    const entry = files.get(from)
    if (!entry) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    files.delete(from)
    files.set(to, entry)
  },
  async remove(path: string) {
    if (!files.delete(path)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  },
}

const DIR = '/data'
const DB = `${DIR}/todo.db`

async function loadBackup() {
  vi.stubGlobal('tjs', tjsStub)
  return await import('../backend/backup')
}

beforeEach(() => {
  files.clear()
  seedDir('/')
  seedDir(DIR)
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 13, 10, 30, 0))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('snapshotDatabase', () => {
  it('keeps one snapshot per day and does not overwrite it', async () => {
    const { snapshotDatabase } = await loadBackup()
    seed(DB, 'first')

    const created = await snapshotDatabase(DIR, DB)
    expect(created?.name).toBe('todo-20261213.db')
    expect(content(`${DIR}/todo-20261213.db`)).toBe('first')

    seed(DB, 'second')
    const again = await snapshotDatabase(DIR, DB)
    expect(again?.name).toBe('todo-20261213.db')
    expect(content(`${DIR}/todo-20261213.db`)).toBe('first')
  })

  it('force overwrites the daily snapshot with the current database', async () => {
    const { snapshotDatabase } = await loadBackup()
    seed(DB, 'first')
    await snapshotDatabase(DIR, DB)

    seed(DB, 'second')
    const created = await snapshotDatabase(DIR, DB, { force: true })
    expect(created?.name).toBe('todo-20261213.db')
    expect(content(`${DIR}/todo-20261213.db`)).toBe('second')
  })

  it('returns null when there is no database yet', async () => {
    const { snapshotDatabase } = await loadBackup()
    expect(await snapshotDatabase(DIR, DB)).toBeNull()
  })

  it('labels automatic copies with a timestamp', async () => {
    const { snapshotDatabase } = await loadBackup()
    seed(DB, 'x')
    const safety = await snapshotDatabase(DIR, DB, { label: 'before-restore' })
    expect(safety?.name).toBe('todo-20261213-103000-before-restore.db')
    expect(safety?.label).toBe('before-restore')
    expect(safety?.time).toBe('10:30:00')
  })
})

describe('pruneSnapshots', () => {
  it('keeps the last N days and removes older snapshots', async () => {
    const { pruneSnapshots, listSnapshots } = await loadBackup()
    seed(`${DIR}/todo-20261201.db`, 'a')
    seed(`${DIR}/todo-20261210.db`, 'b')
    seed(`${DIR}/todo-20261211.db`, 'c')
    seed(`${DIR}/todo-20261212.db`, 'd')
    seed(`${DIR}/todo-20261213.db`, 'e')
    // 恢复前的副本也按它的日期一起清理
    seed(`${DIR}/todo-20261213-103000-before-restore.db`, 'f')

    const removed = await pruneSnapshots(DIR, 3)
    expect(removed).toBe(2)
    expect((await listSnapshots(DIR)).map((snapshot) => snapshot.name)).toEqual([
      'todo-20261213-103000-before-restore.db',
      'todo-20261213.db',
      'todo-20261212.db',
      'todo-20261211.db',
    ])
  })

  it('always keeps the newest snapshot even when it is old', async () => {
    const { pruneSnapshots, listSnapshots } = await loadBackup()
    seed(`${DIR}/todo-20260101.db`, 'only')
    expect(await pruneSnapshots(DIR, 1)).toBe(0)
    expect((await listSnapshots(DIR)).map((snapshot) => snapshot.name)).toEqual(['todo-20260101.db'])
  })

  it('ignores files that are not snapshots', async () => {
    const { listSnapshots } = await loadBackup()
    seed(DB, 'live')
    seed(`${DIR}/todo.json`, '{}')
    seed(`${DIR}/todo-20260101.db.unusable-1`, 'broken')
    expect(await listSnapshots(DIR)).toEqual([])
  })
})

describe('normalizeRetention', () => {
  it('clamps junk values into the supported range', async () => {
    const { normalizeRetention } = await loadBackup()
    expect(normalizeRetention(0)).toBe(1)
    expect(normalizeRetention(3)).toBe(3)
    expect(normalizeRetention(500)).toBe(90)
    expect(normalizeRetention('abc')).toBe(7)
    expect(normalizeRetention(undefined)).toBe(7)
    // app.store 没存过时给的是 null，不能当成 0 天
    expect(normalizeRetention(null)).toBe(7)
    expect(normalizeRetention('')).toBe(7)
    expect(normalizeRetention(7.6)).toBe(8)
  })
})

describe('restoreSnapshotFile', () => {
  it('brings the database back after it was deleted', async () => {
    const { snapshotDatabase, restoreSnapshotFile, pruneSnapshots } = await loadBackup()
    seed(DB, 'before the mistake')
    const snapshot = await snapshotDatabase(DIR, DB)
    expect(snapshot).not.toBeNull()

    await tjsStub.remove(DB)
    expect(content(DB)).toBeUndefined()

    await restoreSnapshotFile(DIR, snapshot!.name, DB)
    expect(content(DB)).toBe('before the mistake')
    // 临时文件名不会留在目录里
    await pruneSnapshots(DIR, 7)
    expect([...files.keys()].some((key) => key.endsWith('.tmp'))).toBe(false)
  })

  it('replaces the live database and leaves no temp file', async () => {
    const { restoreSnapshotFile } = await loadBackup()
    seed(`${DIR}/todo-20261212.db`, 'yesterday')
    seed(DB, 'today')

    await restoreSnapshotFile(DIR, 'todo-20261212.db', DB)
    expect(content(DB)).toBe('yesterday')
    expect([...files.keys()].some((key) => key.includes('.restore-'))).toBe(false)
  })

  it('refuses names that are not snapshots', async () => {
    const { restoreSnapshotFile } = await loadBackup()
    seed(DB, 'live')
    await expect(restoreSnapshotFile(DIR, '../todo.db', DB)).rejects.toThrow('Unknown snapshot')
    await expect(restoreSnapshotFile(DIR, 'todo-20261212.db', DB)).rejects.toThrow('Snapshot not found')
    expect(content(DB)).toBe('live')
  })
})
