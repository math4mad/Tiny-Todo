/** tiny API handlers: agent chat, and handing a card to TRAECLI. */
import { createId } from '../../src/shared/types'
import type { ChatAttachment, ChatContextRef, ChatEffort, ChatMessage, ChatQuoteRef } from '../../src/shared/types'
import { chatThreadKey } from '../../src/shared/chatModel'
import { taskUri } from '../../src/shared/uri'
import { sendChatToAgents } from '../mcp'
import { dispatchAgents } from '../agentDispatch'
import { stopChatRun } from '../chatRuns'
import { currentLibrary, mutateLibrary } from '../storage'
import { buildTraePrompt, resolveTraeCli, runTraeCli } from '../trae'

/** To-dos currently running through `traecli`, so a card cannot start twice. */
const traeRuns = new Set<string>()

export const chatApi: Record<string, TinyApiHandler> = {
  'chat:send': async (
    {
      taskId,
      projectId,
      text,
      agentIds,
      modelId,
      effort,
      contextRefs,
      quotes,
      attachments,
      ephemeral,
    }: {
      taskId?: string
      projectId?: string
      text?: string
      agentIds?: string[]
      modelId?: string | null
      effort?: ChatEffort | null
      contextRefs?: ChatContextRef[]
      quotes?: ChatQuoteRef[]
      attachments?: ChatAttachment[]
      ephemeral?: boolean
    },
    app: TinyApp,
  ) =>
    sendChatToAgents({
      store: { read: currentLibrary, write: (mutate) => mutateLibrary(app, mutate) },
      dispatch: (params) => dispatchAgents(app, params),
      taskId,
      projectId,
      text: String(text ?? ''),
      agentIds,
      modelId: modelId ?? null,
      effort: effort ?? null,
      contextRefs,
      quotes,
      attachments,
      ephemeral: ephemeral === true,
    }),

  /** P1-3 — 停止这个线程正在跑的那一轮；没有在跑的轮次时返回 stopped: false。 */
  'chat:stop': async ({ taskId, projectId }: { taskId?: string; projectId?: string }) => ({
    ok: true,
    stopped: stopChatRun(chatThreadKey({ taskId: taskId ?? null, projectId: projectId ?? null })),
  }),

  /**
   * Stage 26 — hand a board card to TRAECLI ("@Trae").
   *
   * Returns as soon as the run starts: the CLI can take minutes, and both chat
   * messages it produces (the request and the reply) are pushed to the page by
   * `mutateLibrary` when they land.
   */
  'trae:exec': async ({ taskId }: { taskId?: string }, app: TinyApp) => {
    const id = String(taskId ?? '')
    if (!id) return { ok: false, error: 'taskId is required' }
    if (traeRuns.has(id)) return { ok: false, error: 'ALREADY_RUNNING' }

    const library = await currentLibrary()
    const task = library.tasks.find((item) => item.id === id && !item.deletedAt)
    if (!task) return { ok: false, error: 'TASK_NOT_FOUND' }
    const project =
      (task.projectId
        ? library.projects.find((item) => item.id === task.projectId && !item.deletedAt)
        : null) ?? null
    const repo = project?.repo
    if (!repo || repo.kind !== 'local') return { ok: false, error: 'NO_LOCAL_REPO' }

    const paths = await app.paths()
    const prompt = buildTraePrompt({
      task,
      project,
      uri: taskUri(project, task.id),
      cwd: repo.target,
    })

    // Two messages land immediately: the request and a "running" placeholder.
    // The placeholder is replaced in place when the CLI finishes, so a run that
    // takes minutes is visible from the first second.
    const at = new Date().toISOString()
    const placeholderId = createId('chat')
    await mutateLibrary(app, (current) => ({
      ...current,
      chatMessages: [
        ...current.chatMessages,
        {
          id: createId('chat'),
          taskId: task.id,
          projectId: project?.id ?? null,
          sender: 'user',
          content: `@Trae 执行：${task.title}`,
          agentId: null,
          agentName: '',
          action: null,
          meta: null,
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        } satisfies ChatMessage,
        {
          id: placeholderId,
          taskId: task.id,
          projectId: project?.id ?? null,
          sender: 'agent',
          content: 'Trae 正在执行…（完成后会在这里更新）',
          agentId: 'trae-cli',
          agentName: 'Trae CLI',
          action: null,
          meta: null,
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        } satisfies ChatMessage,
      ],
    }))

    traeRuns.add(id)
    void (async () => {
      let content = ''
      let meta: ChatMessage['meta'] = null
      try {
        const result = await runTraeCli({
          prompt,
          cwd: repo.target,
          bin: resolveTraeCli(tjs.env, paths.home),
          home: paths.home,
          env: tjs.env,
        })
        const summary = result.summary
        content =
          summary.messages.join('\n\n').trim() ||
          summary.errors.join('\n').trim() ||
          (result.ok
            ? '（Trae 没有返回文字）'
            : `Trae 退出码 ${result.exitCode}：${result.stderr.trim().slice(0, 2000)}`)
        meta = { runId: summary.threadId ?? undefined, modelId: 'traecli' }
      } catch (error) {
        content = `Trae 启动失败：${error instanceof Error ? error.message : String(error)}`
      } finally {
        traeRuns.delete(id)
      }

      const finished = new Date().toISOString()
      const finalMessage = {
        id: placeholderId,
        taskId: task.id,
        projectId: project?.id ?? null,
        sender: 'agent' as const,
        content,
        agentId: 'trae-cli',
        agentName: 'Trae CLI',
        action: null,
        meta,
        createdAt: finished,
        updatedAt: finished,
        deletedAt: null,
      } satisfies ChatMessage
      try {
        await mutateLibrary(app, (current) => ({
          ...current,
          chatMessages: current.chatMessages.some((message) => message.id === placeholderId)
            ? current.chatMessages.map((message) =>
                message.id === placeholderId ? finalMessage : message,
              )
            : [...current.chatMessages, finalMessage],
        }))
      } catch {
        // the window is gone; the run is over either way
      }
    })()

    return { ok: true, started: true, taskId: task.id, cwd: repo.target }
  },
}
