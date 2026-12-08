import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CHATROOM_DEFAULT_URL,
  chatRoomRepoPath,
  commandArgv,
  createChatRoomSupervisor,
  isLoopbackUrl,
  parseChatRoomConfig,
  probeChatRoom,
  resolveLaunchTarget,
  type ChatRoomProcess,
  type LaunchTarget,
} from '../backend/chatroom'
import { emptyLibrary, type ChatRoomConfig } from '../src/shared/types'

afterEach(() => {
  vi.unstubAllGlobals()
})

const config = (overrides: Partial<ChatRoomConfig> = {}): ChatRoomConfig => ({
  autoStart: true,
  url: CHATROOM_DEFAULT_URL,
  command: '',
  ...overrides,
})

const health = { name: 'ChatRoom-4-Agent', version: '0.1.0', agents: 6 }

function fakeProcess(pid = 4242) {
  let resolveExit: (value: { exit_status: number | null }) => void = () => {}
  const exited = new Promise<{ exit_status: number | null }>((resolve) => {
    resolveExit = resolve
  })
  const signals: string[] = []
  const process: ChatRoomProcess = {
    pid,
    kill: (signal = 'SIGTERM') => {
      signals.push(signal)
      resolveExit({ exit_status: null })
    },
    wait: () => exited,
  }
  return { process, signals }
}

describe('chatroom config', () => {
  it('defaults to auto-start on the local A2A port', () => {
    expect(parseChatRoomConfig(undefined)).toEqual({
      autoStart: true,
      url: CHATROOM_DEFAULT_URL,
      command: '',
    })
    expect(parseChatRoomConfig({ autoStart: false, url: 'http://127.0.0.1:8797/', command: ' x ' }))
      .toEqual({ autoStart: false, url: CHATROOM_DEFAULT_URL, command: 'x' })
  })

  it('only accepts loopback URLs and falls back otherwise', () => {
    expect(isLoopbackUrl('http://127.0.0.1:8797')).toBe(true)
    expect(isLoopbackUrl('http://localhost:8797')).toBe(true)
    expect(isLoopbackUrl('https://[::1]:8797')).toBe(true)
    expect(isLoopbackUrl('http://10.0.0.2:8797')).toBe(false)
    expect(isLoopbackUrl('ftp://127.0.0.1')).toBe(false)
    expect(isLoopbackUrl('not a url')).toBe(false)
    expect(parseChatRoomConfig({ url: 'http://169.254.169.254' }).url).toBe(CHATROOM_DEFAULT_URL)
  })

  it('splits an override command into argv', () => {
    expect(commandArgv('  /Applications/X.app/x --flag  a  ')).toEqual([
      '/Applications/X.app/x',
      '--flag',
      'a',
    ])
    expect(commandArgv('   ')).toEqual([])
  })
})

describe('health probe', () => {
  it('reads name, version and agent count', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, ...health }))))
    await expect(probeChatRoom(CHATROOM_DEFAULT_URL)).resolves.toEqual(health)
  })

  it('treats a non-2xx, bad body or refusal as down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })))
    await expect(probeChatRoom(CHATROOM_DEFAULT_URL)).resolves.toBeNull()

    vi.stubGlobal('fetch', vi.fn(async () => new Response('not json')))
    await expect(probeChatRoom(CHATROOM_DEFAULT_URL)).resolves.toBeNull()

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false }))))
    await expect(probeChatRoom(CHATROOM_DEFAULT_URL)).resolves.toBeNull()

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('ECONNREFUSED'))))
    await expect(probeChatRoom(CHATROOM_DEFAULT_URL)).resolves.toBeNull()
  })

  it('never probes a non-loopback host', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(probeChatRoom('http://example.com')).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('launch target', () => {
  const existsIn = (paths: string[]) => async (path: string) => paths.includes(path)

  it('prefers an explicit command, then the env override', async () => {
    const base = {
      home: '/Users/me',
      exists: async () => true,
      devServerUp: async () => true,
    }
    expect(await resolveLaunchTarget({ ...base, command: '/bin/chat --fast' })).toMatchObject({
      argv: ['/bin/chat', '--fast'],
      source: 'command',
    })
    expect(
      await resolveLaunchTarget({ ...base, env: { CHATROOM_LAUNCH: '/bin/env-launch' } }),
    ).toMatchObject({ argv: ['/bin/env-launch'], source: 'env' })
  })

  it('uses the installed app before the dev checkout', async () => {
    const binary = '/Applications/ChatRoom-4-Agent.app/Contents/MacOS/ChatRoom-4-Agent'
    expect(
      await resolveLaunchTarget({
        home: '/Users/me',
        repoPath: '/repo',
        exists: existsIn([binary, '/Users/me/.tinyjs/bin/tjs', '/repo/.build/app/entry.js']),
        devServerUp: async () => true,
      }),
    ).toMatchObject({ argv: [binary], source: 'app' })
  })

  it('falls back to the dev entry only when its Vite server answers', async () => {
    const paths = ['/Users/me/.tinyjs/bin/tjs', '/repo/.build/app/entry.js']
    expect(
      await resolveLaunchTarget({
        home: '/Users/me',
        repoPath: '/repo',
        exists: existsIn(paths),
        devServerUp: async () => false,
      }),
    ).toBeNull()
    expect(
      await resolveLaunchTarget({
        home: '/Users/me',
        repoPath: '/repo',
        exists: existsIn(paths),
        devServerUp: async () => true,
      }),
    ).toMatchObject({
      argv: ['/Users/me/.tinyjs/bin/tjs', 'run', '/repo/.build/app/entry.js'],
      cwd: '/repo',
      source: 'dev',
    })
  })

  it('points a dev entry at the native launcher when it exists', async () => {
    const launcher = '/Users/me/.tinyjs/native/launcher-macos'
    const target = await resolveLaunchTarget({
      home: '/Users/me',
      repoPath: '/repo',
      exists: existsIn([
        '/Users/me/.tinyjs/bin/tjs',
        '/repo/.build/app/entry.js',
        launcher,
      ]),
      devServerUp: async () => true,
    })
    expect(target?.env).toEqual({ TINYJS_LAUNCHER: launcher })
  })

  it('returns null when nothing is installed or checked out', async () => {
    expect(
      await resolveLaunchTarget({
        home: '/Users/me',
        exists: async () => false,
        devServerUp: async () => true,
      }),
    ).toBeNull()
  })

  it('finds the checkout from the mirrored todo project', () => {
    const library = emptyLibrary()
    expect(chatRoomRepoPath(library)).toBeNull()
    library.projects.push({
      id: 'proj_x',
      key: 'chatroom-4-agent',
      title: 'ChatRoom-4-Agent',
      notes: '',
      color: '#000',
      area: null,
      repo: { kind: 'local', target: '/repo/chatroom' },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
    })
    expect(chatRoomRepoPath(library)).toBe('/repo/chatroom')
    library.projects[0].deletedAt = new Date().toISOString()
    expect(chatRoomRepoPath(library)).toBeNull()
  })
})

describe('supervisor', () => {
  function build(options: {
    probe: () => Promise<typeof health | null>
    launch?: () => Promise<LaunchTarget | null>
    process?: ChatRoomProcess
    initial?: Partial<ChatRoomConfig>
    tick?: number
    onSpawn?: () => void
  }) {
    let clock = 0
    const spawned: LaunchTarget[] = []
    const persisted: ChatRoomConfig[] = []
    const supervisor = createChatRoomSupervisor({
      config: config(options.initial),
      probe: async () => options.probe(),
      launch: options.launch ?? (async () => null),
      spawn: (target) => {
        spawned.push(target)
        options.onSpawn?.()
        return options.process ?? fakeProcess().process
      },
      persist: (next) => {
        persisted.push(next)
      },
      sleep: async (ms) => {
        clock += ms
      },
      now: () => clock,
      startTimeoutMs: 2_000,
      pollIntervalMs: 100,
      stopGraceMs: 100,
    })
    return { supervisor, spawned, persisted }
  }

  it('does not spawn when the service already answers', async () => {
    const { supervisor, spawned } = build({ probe: async () => health })
    const status = await supervisor.boot()
    expect(status).toMatchObject({ state: 'running', managed: false, pid: null, health })
    expect(spawned).toHaveLength(0)
  })

  it('stays down when auto-start is off', async () => {
    const { supervisor, spawned } = build({
      probe: async () => null,
      initial: { autoStart: false },
    })
    expect(await supervisor.boot()).toMatchObject({ state: 'stopped', autoStart: false })
    expect(spawned).toHaveLength(0)
  })

  it('spawns, polls and reports the child it owns', async () => {
    let calls = 0
    const { process } = fakeProcess(777)
    const { supervisor, spawned } = build({
      probe: async () => {
        calls += 1
        return calls >= 3 ? health : null
      },
      launch: async () => ({ argv: ['/bin/chat'], source: 'command', label: 'x' }),
      process,
    })

    const status = await supervisor.start()
    expect(spawned).toHaveLength(1)
    expect(status).toMatchObject({
      state: 'running',
      managed: true,
      pid: 777,
      source: 'command',
      health,
    })
  })

  it('gives up after the timeout, kills the child and keeps the log tail', async () => {
    const { process, signals } = fakeProcess(778)
    const { supervisor } = build({
      probe: async () => null,
      launch: async () => ({ argv: ['/bin/chat'], source: 'command', label: 'x' }),
      process,
      onSpawn: () => {
        supervisor.appendLog('booting\nboom: port 8797 busy')
      },
    })

    const status = await supervisor.start()
    expect(status.state).toBe('error')
    expect(status.managed).toBe(false)
    expect(status.error).toContain('boom: port 8797 busy')
    expect(signals).toEqual(['SIGTERM'])
  })

  it('explains a missing launch target instead of throwing', async () => {
    const { supervisor } = build({ probe: async () => null })
    const status = await supervisor.start()
    expect(status.state).toBe('stopped')
    expect(status.error).toMatch(/CHATROOM_LAUNCH|未就绪/)
  })

  it('stops its own child with SIGTERM, then SIGKILL when it lingers', async () => {
    let calls = 0
    const { process, signals } = fakeProcess(779)
    const { supervisor } = build({
      probe: async () => {
        calls += 1
        return calls <= 2 ? null : health
      },
      launch: async () => ({ argv: ['/bin/chat'], source: 'command', label: 'x' }),
      process,
    })
    await supervisor.start()
    // the fake ignores SIGTERM and only resolves on kill(), so make it linger
    process.wait = () => new Promise(() => {})

    const status = await supervisor.stop()
    expect(status).toMatchObject({ state: 'stopped', managed: false, pid: null })
    expect(signals).toEqual(['SIGTERM', 'SIGKILL'])
  })

  it('never kills a service it did not start', async () => {
    let calls = 0
    const { supervisor } = build({
      probe: async () => {
        calls += 1
        // healthy on boot, then still healthy when stop() looks again
        return health
      },
    })
    await supervisor.boot()
    const status = await supervisor.stop()
    expect(calls).toBeGreaterThan(1)
    expect(status).toMatchObject({ state: 'running', managed: false })
    expect(status.error).toMatch(/外部/)
  })

  it('persists configuration changes and validates the URL', async () => {
    const { supervisor, persisted } = build({ probe: async () => null })
    const status = await supervisor.configure({ autoStart: false, command: ' /bin/chat ' })
    expect(status).toMatchObject({ autoStart: false, state: 'stopped' })
    expect(persisted).toEqual([config({ autoStart: false, command: '/bin/chat' })])
  })

  it('kills the child synchronously on shutdown', async () => {
    let calls = 0
    const { process, signals } = fakeProcess(780)
    const { supervisor } = build({
      probe: async () => {
        calls += 1
        return calls <= 2 ? null : health
      },
      launch: async () => ({ argv: ['/bin/chat'], source: 'command', label: 'x' }),
      process,
    })
    await supervisor.start()
    supervisor.shutdownSync()
    expect(signals).toEqual(['SIGTERM'])
    expect(supervisor.status()).toMatchObject({ state: 'stopped', managed: false })
  })

  it('refreshes the health of a running service', async () => {
    const { supervisor } = build({ probe: async () => health })
    expect(await supervisor.refresh()).toMatchObject({ state: 'running', health })
  })
})
