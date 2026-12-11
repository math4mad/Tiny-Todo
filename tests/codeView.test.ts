import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import fsp from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { languageOf, listRepoFiles, normalizeRel, readRepoFile } from '../backend/codeView'
import type { RepoRef } from '../src/shared/types'

/**
 * Stage 42 — the read-only code view, against a real folder.
 *
 * `backend/codeView.ts` talks to the tinyjs `tjs` global, so the test installs
 * the same shape over node's fs: what is being checked is the walking, the
 * bounds and the path rules, not the runtime.
 */

const root = mkdtempSync(path.join(tmpdir(), 'todo-code-'))
const outside = mkdtempSync(path.join(tmpdir(), 'todo-code-outside-'))

;(globalThis as { tjs?: unknown }).tjs = {
  async stat(target: string) {
    const stat = await fsp.stat(target)
    return {
      size: stat.size,
      isDirectory: stat.isDirectory(),
      isFile: stat.isFile(),
      mtim: stat.mtime,
    }
  },
  async readFile(target: string) {
    return new Uint8Array(await fsp.readFile(target))
  },
  realPath: (target: string) => fsp.realpath(target),
  async readDir(target: string) {
    const entries = await fsp.readdir(target, { withFileTypes: true })
    return entries.map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isFile: entry.isFile(),
    }))
  },
}

const local: RepoRef = { kind: 'local', target: root }

beforeAll(() => {
  mkdirSync(path.join(root, 'src'), { recursive: true })
  mkdirSync(path.join(root, 'src/deep'), { recursive: true })
  mkdirSync(path.join(root, 'node_modules/pkg'), { recursive: true })
  mkdirSync(path.join(root, '.git'), { recursive: true })
  mkdirSync(path.join(outside, 'secret'), { recursive: true })
  writeFileSync(path.join(root, 'README.md'), '# hi\n')
  writeFileSync(path.join(root, 'src/app.ts'), 'export const x = 1\n')
  writeFileSync(path.join(root, 'src/deep/util.ts'), 'export function y() {}\n')
  writeFileSync(path.join(root, 'node_modules/pkg/index.js'), 'ignored\n')
  writeFileSync(path.join(root, '.git/config'), 'ignored\n')
  writeFileSync(path.join(root, 'logo.bin'), new Uint8Array([0x89, 0x50, 0x4e, 0x00, 0x01]))
  writeFileSync(path.join(root, 'big.txt'), 'x'.repeat(500_000))
  writeFileSync(path.join(outside, 'secret/token.txt'), 'nope\n')
  // a symlink pointing out of the project folder
  symlinkSync(path.join(outside, 'secret'), path.join(root, 'escape'))
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(outside, { recursive: true, force: true })
})

describe('normalizeRel', () => {
  it('collapses the noise and keeps a plain relative path', () => {
    expect(normalizeRel('')).toBe('')
    expect(normalizeRel('./src//app.ts')).toBe('src/app.ts')
    expect(normalizeRel('src/app.ts')).toBe('src/app.ts')
    expect(normalizeRel('C:\\repo\\src\\app.ts')).toBeNull()
  })

  it('refuses anything that tries to leave the folder', () => {
    expect(normalizeRel('../etc/passwd')).toBeNull()
    expect(normalizeRel('src/../../x')).toBeNull()
    expect(normalizeRel('/etc/passwd')).toBeNull()
  })
})

describe('languageOf', () => {
  it('maps the extensions the viewer shows', () => {
    expect(languageOf('src/app.ts')).toBe('ts')
    expect(languageOf('src/App.tsx')).toBe('tsx')
    expect(languageOf('README.md')).toBe('md')
    expect(languageOf('Dockerfile')).toBe('text')
    expect(languageOf('notes.unknownext')).toBe('text')
    expect(languageOf('main.rs')).toBe('rust')
    // the same mapping the diff viewer uses, now shared
    expect(languageOf('config.yaml')).toBe('yaml')
    expect(languageOf('src/App.tsx')).toBe('tsx')
  })
})

describe('listRepoFiles', () => {
  it('walks the folder, dirs first, skipping the noisy ones', async () => {
    const tree = await listRepoFiles(local, '')
    expect(tree.ok).toBe(true)
    expect(tree.root).toBe(root)
    const rels = tree.entries.map((entry) => entry.rel)
    expect(rels).toContain('src')
    expect(rels).toContain('src/app.ts')
    expect(rels).toContain('src/deep/util.ts')
    expect(rels).toContain('README.md')
    expect(rels).not.toContain('node_modules')
    expect(rels).not.toContain('.git')
    // depth first: a directory is immediately followed by its own entries, so
    // the tree never shows a child three screens away from its parent
    const relsInOrder = tree.entries.map((entry) => entry.rel)
    const src = relsInOrder.indexOf('src')
    // siblings keep the listing order (dirs first), and a directory's own rows
    // start immediately after it — `src/deep/util.ts` right after `src/deep`
    expect(relsInOrder.slice(src, src + 4)).toEqual([
      'src',
      'src/deep',
      'src/deep/util.ts',
      'src/app.ts',
    ])
    // the first rows are the root's directories
    expect(tree.entries[0].kind).toBe('dir')
    expect(tree.entries.find((entry) => entry.rel === 'README.md')).toMatchObject({
      kind: 'file',
      size: 5,
    })
  })

  it('refuses a remote repo — there is no working tree to read', async () => {
    const tree = await listRepoFiles({ kind: 'remote', target: 'https://example.com/x.git' }, '')
    expect(tree.ok).toBe(false)
    expect(tree.error).toContain('local folder')
  })

  it('reports a folder that is gone instead of throwing', async () => {
    const tree = await listRepoFiles({ kind: 'local', target: `${root}/missing` }, '')
    expect(tree.ok).toBe(false)
    expect(tree.error).toContain('Folder not found')
  })
})

describe('readRepoFile', () => {
  it('reads one file as text with its language hint', async () => {
    const file = await readRepoFile(local, 'src/app.ts', '')
    expect(file).toMatchObject({ ok: true, rel: 'src/app.ts', language: 'ts', binary: false })
    expect(file.text).toBe('export const x = 1\n')
  })

  it('truncates a file over the cap and says so', async () => {
    const file = await readRepoFile(local, 'big.txt', '')
    expect(file.ok).toBe(true)
    expect(file.text.length).toBe(400_000)
    expect(file.truncated).toBe(true)
    expect(file.bytes).toBe(500_000)
  })

  it('detects a binary file instead of dumping bytes', async () => {
    const file = await readRepoFile(local, 'logo.bin', '')
    expect(file.ok).toBe(true)
    expect(file.binary).toBe(true)
    expect(file.text).toBe('')
  })

  it('refuses traversal, absolute paths and a symlink out of the folder', async () => {
    expect((await readRepoFile(local, '../outside.txt', '')).error).toContain('outside')
    expect((await readRepoFile(local, '/etc/passwd', '')).error).toContain('outside')
    expect((await readRepoFile(local, 'escape/token.txt', '')).error).toContain('outside')
  })

  it('says a folder is a folder', async () => {
    expect((await readRepoFile(local, 'src', '')).error).toBe('That is a folder')
  })
})
