/** P0 — global Assistant tiny API handlers. */
import { applyAssistantPending, askAssistant, undoAssistant } from '../assistant'

export const assistantApi: Record<string, TinyApiHandler> = {
  'assistant:ask': async (params: { text?: string; context?: unknown } = {}, app: TinyApp) =>
    askAssistant(app, params ?? {}),

  'assistant:apply': async (params: { actions?: unknown } = {}, app: TinyApp) =>
    applyAssistantPending(app, params ?? {}),

  'assistant:undo': async (_params: unknown, app: TinyApp) => undoAssistant(app),
}
