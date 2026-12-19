/** tiny API handlers: the pi seat (send / stop / policies) and autopilot bindings. */
import { describeSeats, probeSeats } from '../seats'
import { respondPermission, sendPi, seatThreads, stopSeat } from '../seatRuntime'
import { beginRunManifest, cancelRunManifest, endRunManifest } from '../runManifest'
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
    }: {
      threadKey?: string
      backend?: string
      cwd?: string
      text?: string
      projectId?: string
      steer?: boolean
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
    try {
      beginRunManifest(runId, dir)
      const outcome = sendPi({
        threadKey: key,
        cwd: dir,
        text: prompt,
        runId,
        emit,
        policy,
        steer: steer === true,
      })
      if (outcome === 'rejected') {
        cancelRunManifest(runId)
        return { ok: false, error: '该坐席还在回答上一条，稍等' }
      }
      if (outcome === 'steered') {
        cancelRunManifest(runId)
        return { ok: true, runId, steered: true }
      }
      return { ok: true, runId }
    } catch (error) {
      cancelRunManifest(runId)
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  },

  /** Stage 80 — M3: finish auto manifest for a run (git diff/versions/tools). */
  'seat:manifest': async (
    {
      runId,
      cwd,
      tools,
    }: {
      runId?: string
      cwd?: string
      tools?: { name?: unknown; status?: unknown }[]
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
    return endRunManifest(id, dir, {
      appVersion,
      tools: Array.isArray(tools) ? tools : [],
    })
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
