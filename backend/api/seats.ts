/** tiny API handlers: the pi seat (send / stop / policies) and autopilot bindings. */
import { describeSeats, probeSeats } from '../seats'
import { respondPermission, sendPi, seatThreads, stopSeat } from '../seatRuntime'
import { beginRunManifest, cancelRunManifest, endRunManifest } from '../runManifest'
import {
  cancelRunWorkspace,
  cleanupRunWorkspace,
  createRunWorkspace,
  forgetRunWorkspace,
  prepareRunWorkspace,
  rollbackRunWorkspace,
} from '../runWorkspace'
import { exists } from '../fsutil'
import { updateTray } from '../tray'
import {
  AUTOPILOT_KEY,
  applySeatPatch,
  effectiveSeatPolicy,
  saveSeatThreads,
  seatPreferences,
} from '../seatPrefs'
import type { SeatRunEvent } from '../../src/shared/seatChat'
import type { RunWorkspace } from '../../src/shared/types'
import type { ProjectPolicies, SeatState } from '../../src/shared/seats'
import type { ProjectPolicyMap } from '../../src/shared/projectPolicy'

export const seatsApi: Record<string, TinyApiHandler> = {
  'autopilot:get': async (_params: unknown, app: TinyApp) => {
    try {
      return (await app.store.get(AUTOPILOT_KEY)) ?? {}
    } catch {
      return {}
    }
  },
  'autopilot:set': async ({ configs }: { configs?: Record<string, unknown> }, app: TinyApp) => {
    await app.store.set(AUTOPILOT_KEY, configs ?? {})
    return { ok: true }
  },

  /** Stage 56 — stored policies only（不探测 CLI，派单/设置只读取档位时用）. */
  'seats:policies': async () => {
    const prefs = seatPreferences()
    return {
      policies: prefs.policies,
      projectPolicies: prefs.projectPolicies,
      projectPolicy: prefs.projectPolicy,
    }
  },

  /** Stage 31 — installed? logged in? running? for the seat chip. */
  'seats:info': async ({ deep }: { deep?: boolean } = {}, app: TinyApp): Promise<SeatState> => {
    const paths = await app.paths()
    const seats = await probeSeats(paths.home, Boolean(deep))
    console.log('todo seats:', describeSeats(seats))
    return { seats, ...seatPreferences(), at: new Date().toISOString() }
  },

  /**
   * Stage 31 (S2) — send one prompt to the pi seat. Returns at once; the answer
   * arrives as `seat:event` pushes so the page can render it as it streams.
   */
  'seat:send': async (
    {
      threadKey,
      cwd,
      text,
      projectId,
      steer,
      isolate,
      label,
    }: {
      threadKey?: string
      backend?: string
      cwd?: string
      text?: string
      projectId?: string
      steer?: boolean
      /** Stage 84 — run in a fresh per-run git worktree when the folder is a repo */
      isolate?: boolean
      /** optional short label for the run branch's auto-commit */
      label?: string
    },
    app: TinyApp,
  ) => {
    const key = String(threadKey ?? '').trim()
    const dir = String(cwd ?? '').trim()
    const prompt = String(text ?? '').trim()
    if (!key || !dir || !prompt) {
      return { ok: false, error: 'threadKey / cwd / text are required' }
    }
    if (!(await exists(dir))) return { ok: false, error: `目录不存在：${dir}` }

    // Stage 56 — 统一项目策略优先，改一次整个项目生效
    const policy = effectiveSeatPolicy('pi', projectId ?? null)
    const runId = `seat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    const emit = (event: SeatRunEvent) => {
      app.push('seat:event', event)
      if (event.kind === 'done' || event.kind === 'error') {
        void saveSeatThreads(app)
        updateTray(app)
      }
    }
    let workspace: RunWorkspace | undefined
    try {
      if (isolate === true) {
        const paths = await app.paths()
        const created = await createRunWorkspace(runId, dir, paths.home, {
          label: typeof label === 'string' ? label : '',
        })
        if (!created.ok) return { ok: false, error: created.error }
        workspace = created.workspace
      }
      const runCwd = workspace?.mode === 'worktree' ? workspace.path : dir
      beginRunManifest(runId, runCwd)
      const outcome = sendPi({
        threadKey: key,
        cwd: runCwd,
        text: prompt,
        runId,
        emit,
        policy,
        steer: steer === true,
      })
      if (outcome === 'rejected') {
        cancelRunManifest(runId)
        await cancelRunWorkspace(runId)
        return { ok: false, error: '该坐席还在回答上一条，稍等' }
      }
      if (outcome === 'steered') {
        cancelRunManifest(runId)
        await cancelRunWorkspace(runId)
        return { ok: true, runId, steered: true }
      }
      return { ok: true, runId, ...(workspace ? { workspace } : {}) }
    } catch (error) {
      cancelRunManifest(runId)
      await cancelRunWorkspace(runId)
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  },

  /** Stage 80 / 84 — finish auto manifest + finalize the run workspace. */
  'seat:manifest': async (
    {
      runId,
      cwd,
      tools,
      ok,
    }: {
      runId?: string
      cwd?: string
      tools?: { name?: unknown; status?: unknown }[]
      /** Stage 84 — run outcome; success auto-commits leftover run-branch changes */
      ok?: boolean
    },
    app: TinyApp,
  ) => {
    const id = String(runId ?? '').trim()
    const dir = String(cwd ?? '').trim()
    if (!id || !dir) return null
    const appVersion = await app
      .info()
      .then((info) => info.version)
      .catch(() => '')
    const prepared = await prepareRunWorkspace(id, { ok: ok !== false })
    const workspace = prepared.workspace ?? null
    const manifestCwd = workspace?.mode === 'worktree' ? workspace.path : dir
    let manifest = await endRunManifest(id, manifestCwd || dir, {
      appVersion,
      tools: Array.isArray(tools) ? tools : [],
      end: prepared.end,
      workspace,
    })
    if (prepared.cleanup) {
      const cleaned = await cleanupRunWorkspace(id)
      if (!cleaned.ok && manifest.workspace) {
        manifest = { ...manifest, workspace: { ...manifest.workspace, cleanup: 'kept' } }
      }
    } else {
      forgetRunWorkspace(id)
    }
    return manifest
  },

  /** Stage 84 — explicit user-confirmed rollback of a failed run workspace. */
  'seat:workspace:rollback': async (
    {
      mainCwd,
      path,
      branch,
      baseSha,
    }: { mainCwd?: string; path?: string; branch?: string | null; baseSha?: string | null },
    app: TinyApp,
  ) => {
    const paths = await app.paths()
    return rollbackRunWorkspace({ mainCwd, path, branch, baseSha }, paths.home)
  },

  /** S3 — the Allow / Deny answer for a gate request. */
  'seat:respond': async ({
    threadKey,
    requestId,
    allow,
  }: {
    threadKey?: string
    requestId?: string
    allow?: boolean
  }) => ({
    ok: respondPermission(String(threadKey ?? ''), String(requestId ?? ''), allow === true),
  }),

  'seat:threads': async () => seatThreads(),

  'seat:stop': async ({ threadKey }: { threadKey?: string } = {}, app: TinyApp) => {
    stopSeat(threadKey)
    await saveSeatThreads(app)
    return { ok: true }
  },

  'seats:set': async (
    patch: {
      projectId?: string
      attached?: string[]
      models?: Record<string, string>
      policies?: Record<string, string>
      projectPolicies?: ProjectPolicies
      projectPolicy?: ProjectPolicyMap
    },
    app: TinyApp,
  ) => applySeatPatch(app, patch),
}
