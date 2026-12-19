import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  beginRunManifest,
  endRunManifest,
  resetRunManifestCaches,
} from '../backend/runManifest'

/**
 * Stage 80 — backend auto manifest capture with a fake tjs runtime.
 * Verifies the real capture path (start snapshot → end snapshot → version/tool
 * summary) without requiring a git checkout or installing pi.
 */

interface FakeOut {
  code: number
  out: string
}

const savedTjs = (globalThis as { tjs?: unknown }).tjs

function installFakeTjs(getOutput: (args: string[]) => FakeOut) {
  ;(globalThis as { tjs?: unknown }).tjs = {
    spawn(args: string[]) {
      const result = getOutput(args)
      return {
        stdout: { text: async () => result.out },
        stderr: { text: async () => '' },
        wait: async () => ({ exit_status: result.code }),
        kill() {},
      }
    },
    async stat() {
      throw new Error('no lockfile')
    },
    async readFile() {
      throw new Error('no lockfile')
    },
  }
}

beforeEach(() => {
  resetRunManifestCaches()
})

afterEach(() => {
  ;(globalThis as { tjs?: unknown }).tjs = savedTjs
})

describe('backend run manifest capture', () => {
  it('captures git start/end, diff stats, env versions and tool counts', async () => {
    let phase: 'start' | 'end' = 'start'
    installFakeTjs((args) => {
      if (args[0] === 'node') return { code: 0, out: 'v22.1.0\n' }
      if (args[0] === 'pi') return { code: 0, out: '1.10.0\n' }
      const tail = args.slice(3).join(' ')
      if (tail === 'rev-parse --git-dir') return { code: 0, out: '.git\n' }
      if (tail === 'rev-parse HEAD') return { code: 0, out: phase === 'start' ? 'aaaaaaa\n' : 'bbbbbbb\n' }
      if (tail === 'rev-parse --abbrev-ref HEAD') return { code: 0, out: 'main\n' }
      if (tail === 'status --porcelain') {
        return { code: 0, out: phase === 'start' ? '' : ' M src/a.ts\n' }
      }
      if (tail === 'diff --numstat aaaaaaa') {
        return { code: 0, out: '3\t1\tsrc/a.ts\n-\t-\tlogo.png\n' }
      }
      return { code: 1, out: '' }
    })

    beginRunManifest('run_1', '/repo')
    // let the start snapshot promise settle before switching phases
    await new Promise((resolve) => setTimeout(resolve, 0))
    phase = 'end'
    const manifest = await endRunManifest('run_1', '/repo', {
      appVersion: '0.1.0',
      tools: [
        { name: 'read', status: 'start' },
        { name: 'read', status: 'end' },
        { name: 'bash', status: 'start' },
        { name: 'bash', status: 'error' },
      ],
    })

    expect(manifest).toMatchObject({
      startSha: 'aaaaaaa',
      endSha: 'bbbbbbb',
      branch: 'main',
      dirtyBefore: false,
      dirtyAfter: true,
      cwd: '/repo',
      env: { node: '22.1.0', pi: '1.10.0', app: '0.1.0' },
      dependencyDigest: null,
      diff: { files: 2, insertions: 3, deletions: 1 },
      toolCalls: [
        { name: 'bash', total: 1, ok: 0, error: 1 },
        { name: 'read', total: 1, ok: 1, error: 0 },
      ],
    })
    expect(Number.isNaN(Date.parse(manifest.capturedAt))).toBe(false)
  })

  it('returns a manifest with null git fields outside a repository', async () => {
    installFakeTjs((args) => {
      if (args[0] === 'node') return { code: 0, out: 'v22.1.0\n' }
      if (args[0] === 'pi') return { code: 1, out: '' }
      return { code: 128, out: '' }
    })
    beginRunManifest('run_2', '/not-a-repo')
    const manifest = await endRunManifest('run_2', '/not-a-repo', { appVersion: '0.1.0' })
    expect(manifest).toMatchObject({
      startSha: null,
      endSha: null,
      branch: null,
      dirtyBefore: null,
      dirtyAfter: null,
      cwd: '/not-a-repo',
      env: { node: '22.1.0', pi: '', app: '0.1.0' },
      diff: null,
      toolCalls: [],
    })
  })
})
