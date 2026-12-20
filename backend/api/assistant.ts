/** P1 — global Assistant tiny API handlers (ask / stop / apply / undo / settings). */
import {
  applyAssistantPending,
  askAssistant,
  getAssistantSettings,
  quickAssistant,
  setAssistantSettings,
  stopAssistant,
  undoAssistant,
} from '../assistant'
import {
  handoffReceipt,
  handoffTargets,
  sendHandoff,
  type HandoffReceiptParams,
  type HandoffSendParams,
  type HandoffTargetsParams,
} from '../assistantHandoff'
import type { AssistantAskParams } from '../assistant'
import { assistantHotkeyStatus } from '../hotkey'
import type { AssistantSettingsPatch } from '../../src/shared/assistantSettings'

export const assistantApi: Record<string, TinyApiHandler> = {
  'assistant:ask': async (params: AssistantAskParams = {}, app: TinyApp) =>
    askAssistant(app, params ?? {}),

  'assistant:stop': async (params: { requestId?: string } = {}) => stopAssistant(params?.requestId),

  'assistant:quick': async (params: { prompt?: string } = {}, app: TinyApp) =>
    quickAssistant(app, params ?? {}),

  'assistant:apply': async (params: { actions?: unknown } = {}, app: TinyApp) =>
    applyAssistantPending(app, params ?? {}),

  'assistant:undo': async (_params: unknown, app: TinyApp) => undoAssistant(app),

  'assistant:settings': async (_params: unknown, app: TinyApp) => getAssistantSettings(app),

  'assistant:setSettings': async (patch: AssistantSettingsPatch = {}, app: TinyApp) =>
    setAssistantSettings(app, patch ?? {}),

  'assistant:hotkeyStatus': async () => assistantHotkeyStatus(),

  // P1-5 — confirmed external handoff to a T3 Code session agent.
  'assistant:handoffTargets': async (params: HandoffTargetsParams = {}, app: TinyApp) =>
    handoffTargets(app, params ?? {}),

  'assistant:handoffSend': async (params: HandoffSendParams = {}, app: TinyApp) =>
    sendHandoff(app, params ?? {}),

  'assistant:handoffReceipt': async (params: HandoffReceiptParams = {}, app: TinyApp) =>
    handoffReceipt(app, params ?? {}),
}
