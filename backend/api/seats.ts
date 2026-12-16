/** tiny API handlers: CLI seats (send / stop / policies) and autopilot bindings. */
import { describeSeats, probeSeats } from '../seats'
import { respondPermission, sendOpencode, sendPi, seatThreads, stopSeat } from '../seatRuntime'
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
import type { ChatAttachment, ChatContextRef, ChatQuoteRef } from '../../src/shared/types'
import { buildChatContextPromptBlock, normalizeChatContextRefs } from '../../src/shared/chatContext'
import { buildChatQuotePromptBlock } from '../../src/shared/chatQuote'
import { buildChatAttachmentsPromptBlock } from '../../src/shared/chatAttachments'
import { currentLibrary } from '../storage'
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

  /** Stage 31 — installed? logged in? running? for the seat chips. */
  'seats:info': async ({ deep }: { deep?: boolean } = {}, app: TinyApp): Promise<SeatState> => {
    const paths = await app.paths()
    const seats = await probeSeats(paths.home, Boolean(deep))
    console.log('todo seats:', describeSeats(seats))
    return { seats, ...seatPreferences(), at: new Date().toISOString() }
  },

  /**
   * Stage 31 (S2) — send one message to a seat. Returns at once; the answer
   * arrives as `seat:event` pushes so the page can render it as it streams.
   */
  'seat:send': async (
    {
      threadKey,
      backend,
      cwd,
      text,
      projectId,
      contextRefs,
      quotes,
      attachments,
      steer,
    }: {
      threadKey?: string
      backend?: string
      cwd?: string
      text?: string
      projectId?: string
      contextRefs?: ChatContextRef[]
      quotes?: ChatQuoteRef[]
      attachments?: ChatAttachment[]
      steer?: boolean
    },
    app: TinyApp,
  ) => {
    const key = String(threadKey ?? '').trim()
    const dir = String(cwd ?? '').trim()
    const prompt = String(text ?? '').trim()
    const seat = backend === 'opencode' ? 'opencode' : backend === 'pi' ? 'pi' : null
    if (!key || !dir || !prompt || !seat) {
      return { ok: false, error: 'threadKey / cwd / text / backend are required' }
    }
    if (!(await exists(dir))) return { ok: false, error: `目录不存在：${dir}` }

    // P0 — a seat receives the same structured context chips as API agents.
    const refs = normalizeChatContextRefs(contextRefs)
    const contextBlock = refs?.length ? buildChatContextPromptBlock(refs, await currentLibrary()) : ''
    const quoteBlock = buildChatQuotePromptBlock(quotes)
    const attachmentBlock = buildChatAttachmentsPromptBlock(attachments)
    let fullPrompt = prompt
    if (contextBlock) {
      fullPrompt += `\n\n附带的上下文引用（用户选择的任务/提案/备忘录/项目，请结合它们回答）：\n${contextBlock}`
    }
    if (quoteBlock) fullPrompt += `\n\n用户引用的对话片段：\n${quoteBlock}`
    if (attachmentBlock) fullPrompt += `\n\n附件内容：\n${attachmentBlock}`

    // Stage 56 — 统一项目策略优先，改一次整个项目生效
    const policy = effectiveSeatPolicy(seat, projectId ?? null)
    const runId = `seat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    const emit = (event: SeatRunEvent) => {
      app.push('seat:event', event)
      if (event.kind === 'done' || event.kind === 'error') {
        void saveSeatThreads(app)
        updateTray(app)
      }
    }
    try {
      if (seat === 'pi') {
        const outcome = sendPi({
          threadKey: key,
          cwd: dir,
          text: fullPrompt,
          runId,
          emit,
          policy,
          steer: steer === true,
        })
        if (outcome === 'rejected') return { ok: false, error: '该坐席还在回答上一条，稍等' }
        return outcome === 'steered' ? { ok: true, runId, steered: true } : { ok: true, runId }
      }
      if (steer === true) return { ok: false, error: '当前坐席不支持 steer' }
      sendOpencode({ threadKey: key, cwd: dir, text: fullPrompt, runId, emit, policy })
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    return { ok: true, runId }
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
