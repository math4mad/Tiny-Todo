// Stage 47 — the dock's one-shot questions ("what is overdue?", "plan tomorrow").
//
// These are *not* cards: nobody wants the board to grow a "summarise my day"
// item, and the answer is useful for the ten seconds it is on screen. So they
// take a different path from autopilot: build a small prompt from the open
// cards, send it to one ready agent, show the answer in the dock panel.
//
// The prompt builder is pure and tested; the run is a thin wrapper over
// `agents:dispatch` (which already writes an AgentRun row, so the call is
// accounted for like any other agent work).
import { store } from '@/store'
import { uiActions } from '@/store/uiSlice'
import { selectLanguage } from '@/store/selectors'
import { call, isDesktop } from '@/lib/bridge'
import { dayKey } from '@/shared/dates'
import { translate, type MessageKey, type Vars } from '@/i18n/translations'
import type { RootState } from '@/store'
import type { AgentRun } from '@/shared/types'

export type DockCommandId = 'overdue' | 'tomorrow'

export interface DockCommandTask {
  title: string
  project: string | null
  /** day key the card is scheduled for */
  when: string | null
  deadline: string | null
}

/** A prompt has no business carrying the whole board: 40 open cards is plenty. */
export const DOCK_COMMAND_TASK_LIMIT = 40

function taskLine(task: DockCommandTask): string {
  const parts = [task.title]
  if (task.project) parts.push(task.project)
  if (task.when) parts.push(`@${task.when}`)
  if (task.deadline) parts.push(`!${task.deadline}`)
  return `- ${parts.join(' | ')}`
}

/**
 * What we ask the agent. Everything it may talk about is in the list, and the
 * instruction says so — a summary that invents a project is worse than none.
 */
export function dockCommandPrompt(
  id: DockCommandId,
  input: { today: string; tomorrow?: string; lang: 'en' | 'zh'; tasks: DockCommandTask[] },
): string {
  const tasks = input.tasks.slice(0, DOCK_COMMAND_TASK_LIMIT)
  const list = tasks.length > 0 ? tasks.map(taskLine).join('\n') : '- (none)'

  if (input.lang === 'zh') {
    const head = `本地日期 ${input.today}。未完成的卡片（每行：标题 | 项目 | 计划日 | 截止日）：\n${list}\n\n`
    if (id === 'overdue') {
      return `${head}请用 3-5 条要点总结其中已经过期、或今天必须处理的项，按紧急程度排序。只依据上面的清单，不要编造不存在的任务；没有过期项就直接说没有。`
    }
    const day = input.tomorrow ? `（${input.tomorrow}）` : ''
    return `${head}请给出明天${day}要做的事的执行顺序，最多 6 条，每条一句话并说明为什么排在前面。只依据上面的清单，不要编造不存在的任务；清单为空就直接说没有。`
  }

  const head = `Local date ${input.today}. Open cards (each line: title | project | scheduled | deadline):\n${list}\n\n`
  if (id === 'overdue') {
    return `${head}Summarise in 3-5 bullets what is already overdue or must be handled today, most urgent first. Use only the list above; do not invent tasks. If nothing is overdue, say so.`
  }
  const day = input.tomorrow ? ` (${input.tomorrow})` : ''
  return `${head}Give the order to do tomorrow${day}'s work in, at most 6 items, one sentence each saying why it comes first. Use only the list above; do not invent tasks. If the list is empty, say so.`
}

/** The card list a command runs against: every open card, with its project. */
export function dockCommandTasks(state: RootState): DockCommandTask[] {
  const projects = state.entities.projects.entities
  const tasks = Object.values(state.entities.tasks.entities)
    .filter((task) => task && !task.deletedAt && task.status === 'open')
    .sort((a, b) => (a.title > b.title ? 1 : a.title < b.title ? -1 : 0))
  return tasks.slice(0, DOCK_COMMAND_TASK_LIMIT).map((task) => ({
    title: task.title,
    project: task.projectId ? (projects[task.projectId]?.title ?? null) : null,
    when: task.when,
    deadline: task.deadline,
  }))
}

/** First agent that could actually answer: enabled, model bound and enabled. */
export function firstReadyAgentId(state: RootState): string | null {
  const models = state.entities.agentModels.entities
  const agents = Object.values(state.entities.agents.entities)
    .filter((agent) => agent && !agent.deletedAt && agent.enabled && agent.modelId)
    .sort((a, b) => a.order - b.order)
  for (const agent of agents) {
    const model = agent.modelId ? models[agent.modelId] : null
    if (model && !model.deletedAt && model.enabled) return agent.id
  }
  return null
}

function state(): RootState {
  return store.getState() as RootState
}

function tr(key: MessageKey, vars?: Vars): string {
  return translate(selectLanguage(state()), key, vars)
}

/**
 * Ask the dock's agent one question. Single flight: a second click while the
 * first is still thinking is ignored, not queued — the answer would be stale by
 * the time it arrived.
 */
export async function runDockCommand(id: DockCommandId): Promise<void> {
  const current = state().ui.quickCommand
  if (current?.status === 'running') return
  const agentId = firstReadyAgentId(state())
  if (!agentId) {
    store.dispatch(uiActions.showToast({ message: tr('dockAgent.noAgent') }))
    return
  }
  if (!isDesktop) {
    store.dispatch(uiActions.showToast({ message: tr('dockAgent.noAgent') }))
    return
  }

  const snapshot = state()
  const prompt = dockCommandPrompt(id, {
    // local day, not UTC: a 07:30 CST run still belongs to today's board
    today: dayKey(),
    tomorrow: dayKey(new Date(Date.now() + 86_400_000)),
    lang: selectLanguage(snapshot),
    tasks: dockCommandTasks(snapshot),
  })
  store.dispatch(uiActions.setQuickCommand({ id, status: 'running', text: '', error: '' }))

  const fail = (error: string): void => {
    store.dispatch(uiActions.setQuickCommand({ id, status: 'error', text: '', error }))
  }

  try {
    const result = await call<{
      runs: AgentRun[]
      skipped: { agentId: string; errorCode: string }[]
    }>('agents:dispatch', { agentIds: [agentId], prompt })
    const row = result?.runs?.[0] ?? null
    const skip = result?.skipped?.find((item) => item.agentId === agentId)
    if (skip) {
      fail(skip.errorCode)
      return
    }
    if (!row) {
      fail('NO_RUN')
      return
    }
    if (row.status !== 'ok') {
      fail(row.error || row.errorCode || 'MODEL_CALL_FAILED')
      return
    }
    store.dispatch(
      uiActions.setQuickCommand({ id, status: 'ok', text: row.output.trim(), error: '' }),
    )
  } catch (caught) {
    fail(caught instanceof Error ? caught.message : String(caught))
  }
}
