import { useEffect, useMemo, useRef } from 'react'
import { Loader2, Send, Sparkles, Square, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectMemos, selectProjects, selectProposals, selectTasks } from '@/store/selectors'
import { useT } from '@/i18n'
import { buildAssistantContext } from '@/shared/assistant'
import {
  askAssistant,
  clearAssistantHistory,
  stopAssistant,
} from '@/lib/assistant'
import type { AutopilotLive } from '@/store/uiSlice'
import type { Project, Task } from '@/shared/types'
import { AssistantActionList } from './AssistantActionList'
import { AssistantHandoff } from './AssistantHandoff'
import { AssistantMemoSave } from './AssistantMemoSave'
import { AssistantQuickCommand } from './AssistantQuickCommand'
import { AssistantMicButton, AssistantSpeakButton } from './AssistantVoiceControls'

export interface AssistantPanelProps {
  draft: string
  onDraftChange: (value: string) => void
  onHandOver: () => void
  onDismiss: () => void
  inputOpen: boolean
  focusRequest?: number
  live: AutopilotLive | null
  task: Task | null
  project: Project | null
  queued: number
  bound: number
  onOpenTask: () => void
  onStopRun: () => void
  onOpenSettings: () => void
}

/** The global assistant panel (context bar + answer + action cards + input). */
export function AssistantPanel({
  draft,
  onDraftChange,
  onHandOver,
  onDismiss,
  inputOpen,
  focusRequest,
  live,
  task,
  project,
  queued,
  bound,
  onOpenTask,
  onStopRun,
  onOpenSettings,
}: AssistantPanelProps) {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const assistant = useAppSelector((state) => state.ui.assistant)
  const assistantHistory = useAppSelector((state) => state.ui.assistantHistory)
  const view = useAppSelector((state) => state.ui.view)
  const selectedTaskId = useAppSelector((state) => state.ui.selectedTaskId)
  const memoId = useAppSelector((state) => state.ui.memoId)
  const focusedProposalId = useAppSelector((state) => state.ui.focusedProposalId)
  const projects = useAppSelector(selectProjects)
  const tasks = useAppSelector(selectTasks)
  const memos = useAppSelector(selectMemos)
  const proposals = useAppSelector(selectProposals)

  const context = useMemo(
    () =>
      buildAssistantContext({
        lang,
        view,
        selectedTaskId,
        memoId,
        focusedProposalId,
        projects,
        tasks,
        memos,
        proposals,
      }),
    [lang, view, selectedTaskId, memoId, focusedProposalId, projects, tasks, memos, proposals],
  )
  const contextProject = context.projectId
    ? projects.find((item) => item.id === context.projectId) ?? null
    : null

  useEffect(() => {
    if (!inputOpen) return
    const timer = setTimeout(() => {
      const el = inputRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }, 30)
    return () => clearTimeout(timer)
  }, [inputOpen, focusRequest])

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`
  }, [draft])

  const submit = () => {
    const text = draft.trim()
    if (!text) return
    onDraftChange('')
    void askAssistant(text)
  }

  const clearSelection = () => {
    if (context.selection?.kind === 'task') dispatch(uiActions.selectTask(null))
    else if (context.selection?.kind === 'memo') dispatch(uiActions.closeMemo())
    else if (context.selection?.kind === 'proposal') dispatch(uiActions.focusProposal(null))
  }

  const quickPrompts = [
    { key: 'assistant.quick.today' as const, text: lang === 'zh' ? '今天有什么？' : 'What do I have today?' },
    { key: 'assistant.quick.overdue' as const, text: t('assistant.quick.overdue') },
    { key: 'assistant.quick.tomorrow' as const, text: t('assistant.quick.tomorrow') },
  ]

  return (
    <div
      role="dialog"
      aria-label={t('assistant.title')}
      className="absolute bottom-full left-1/2 z-50 mb-2 w-[min(92vw,23rem)] -translate-x-1/2 rounded-xl border border-line bg-panel/95 p-2.5 text-fg shadow-xl backdrop-blur-xl"
    >
      <div className="flex items-center gap-1.5">
        {live ? (
          <Loader2 className="size-3 shrink-0 animate-spin text-accent" />
        ) : (
          <span className="size-1.5 rounded-full bg-success" />
        )}
        <span className="font-mono text-caption font-medium">{t('assistant.title')}</span>
        <span className="text-caption text-muted">
          {live ? t('dockAgent.working') : t('dockAgent.idle')}
        </span>
        {assistant.reply && assistant.status === 'ok' ? (
          <AssistantSpeakButton text={assistant.reply} lang={lang} />
        ) : null}
        {assistant.status === 'thinking' ? (
          <button
            type="button"
            onClick={stopAssistant}
            title={t('assistant.stopped')}
            aria-label={t('assistant.stopped')}
            className="ml-auto grid size-5 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-danger"
          >
            <Square className="size-2.5" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t('common.dismiss')}
          className={cn(
            'grid size-4 place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-fg',
            assistant.status !== 'thinking' && !live && 'ml-auto',
          )}
        >
          <X className="size-3" />
        </button>
      </div>

      {/* autopilot status stays visible here: one dock agent, two jobs */}
      {live && task ? (
        <div className="mt-1.5 rounded-lg border border-line/70 bg-hover/35 px-2 py-1.5">
          <div className="line-clamp-1 text-caption font-medium" title={task.title}>
            {task.title}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-caption text-muted">
            {project ? (
              <span className="flex min-w-0 items-center gap-1">
                <span
                  className="size-[6px] shrink-0 rounded-full"
                  style={{ backgroundColor: project.color ?? '#8e8e93' }}
                />
                <span className="truncate">{project.title}</span>
              </span>
            ) : null}
            {queued > 0 ? <span className="ml-auto shrink-0">{t('dockAgent.queue', { n: queued })}</span> : null}
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenTask}
              className="rounded-md bg-hover px-2 py-[2px] text-caption text-fg transition-colors hover:bg-active"
            >
              {t('dockAgent.openTask')}
            </button>
            <button
              type="button"
              onClick={onStopRun}
              aria-label={t('autopilot.stopCard')}
              title={t('autopilot.stopCard')}
              className="grid size-5 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg"
            >
              <Square className="size-2.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-1.5 flex items-center gap-1.5 text-caption text-muted">
          <span className="min-w-0 flex-1 truncate">
            {bound > 0 ? t('dockAgent.bound', { n: bound }) : t('dockAgent.noBinding')}
            {queued > 0 ? ` · ${t('dockAgent.queue', { n: queued })}` : ''}
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="shrink-0 rounded-md bg-hover px-2 py-[2px] text-caption text-fg transition-colors hover:bg-active"
          >
            {t('dockAgent.openAgents')}
          </button>
        </div>
      )}

      {/* context bar */}
      <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-line/70 pt-2">
        <span className="rounded-full border border-line bg-hover/50 px-1.5 py-[1px] text-caption text-muted">
          {t('assistant.contextView')}: {view.kind}
        </span>
        {contextProject ? (
          <span className="max-w-[9rem] truncate rounded-full border border-line bg-hover/50 px-1.5 py-[1px] text-caption text-muted">
            {t('assistant.contextProject')}: {contextProject.title}
          </span>
        ) : null}
        {context.selection ? (
          <span className="flex max-w-[13rem] items-center gap-1 rounded-full border border-accent/25 bg-accent-soft px-1.5 py-[1px] text-caption text-accent">
            <span className="truncate">
              {t('assistant.contextSelection')}: {context.selection.label ?? context.selection.id}
            </span>
            <button
              type="button"
              onClick={clearSelection}
              aria-label={t('assistant.dismiss')}
              className="shrink-0 rounded-full p-[1px] hover:bg-accent/15"
            >
              <X className="size-2.5" />
            </button>
          </span>
        ) : null}
      </div>

      {/* quick prompts */}
      <div className="mt-1.5 flex flex-wrap gap-1">
        {quickPrompts.map((item) => (
          <button
            key={item.key}
            type="button"
            disabled={assistant.status === 'thinking'}
            onClick={() => void askAssistant(item.text)}
            className="rounded-full border border-line bg-hover/40 px-2 py-[2px] text-caption text-soft transition-colors hover:bg-hover disabled:opacity-50"
          >
            {t(item.key)}
          </button>
        ))}
      </div>

      {/* assistant answer */}
      {assistant.status === 'thinking' ? (
        <div className="mt-2 flex items-center gap-1.5 text-caption text-muted">
          <Loader2 className="size-3 animate-spin" />
          <span className="min-w-0 truncate">
            {assistant.activity || t('assistant.thinking')}
          </span>
        </div>
      ) : null}
      {assistant.error ? (
        <div className="mt-2 whitespace-pre-wrap text-caption leading-[16px] text-danger">
          {assistant.error}
        </div>
      ) : null}
      {assistant.reply ? (
        <div className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-caption leading-[16px]">
          {assistant.reply}
        </div>
      ) : null}
      {assistant.rejected.length > 0 ? (
        <div className="mt-1 text-caption text-warning">
          {t('assistant.rejected')} ({assistant.rejected.length})
        </div>
      ) : null}
      <AssistantActionList />

      {assistant.reply && assistant.status === 'ok' ? (
        <AssistantMemoSave
          selectedTaskId={context.selection?.kind === 'task' ? context.selection.id : null}
          tasks={tasks}
        />
      ) : null}

      {assistantHistory.length > 0 ? (
        <div className="mt-1.5 flex items-center gap-1.5 text-caption text-muted">
          <span className="min-w-0 flex-1 truncate">
            {t('assistant.historyCount', { n: assistantHistory.length })}
          </span>
          <button
            type="button"
            onClick={() => {
              clearAssistantHistory()
              dispatch(uiActions.showToast({ message: t('assistant.historyCleared') }))
            }}
            className="shrink-0 rounded px-1 py-px text-caption text-muted transition-colors hover:bg-hover hover:text-fg"
          >
            {t('assistant.clearHistory')}
          </button>
        </div>
      ) : null}

      <AssistantQuickCommand />
      <AssistantHandoff
        selectedTaskId={context.selection?.kind === 'task' ? context.selection.id : null}
        tasks={tasks}
      />

      {/* input */}
      <div className="mt-2 flex items-center gap-1 border-t border-line/70 pt-2">
        <textarea
          ref={inputRef}
          rows={1}
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              if (event.nativeEvent.isComposing) return
              event.preventDefault()
              submit()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              onDismiss()
            }
          }}
          placeholder={t('assistant.inputPlaceholder')}
          aria-label={t('assistant.title')}
          className="max-h-32 min-h-7 min-w-0 flex-1 resize-none overflow-y-auto rounded-md border border-line bg-panel px-2 py-1 text-caption leading-5 text-fg outline-none placeholder:text-muted focus:border-accent/50"
        />
        <AssistantMicButton
          lang={lang}
          disabled={assistant.status === 'thinking'}
          onText={onDraftChange}
        />
        {bound > 0 ? (
          <button
            type="button"
            onClick={onHandOver}
            disabled={!draft.trim()}
            title={t('assistant.handOver')}
            aria-label={t('assistant.handOver')}
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
          >
            <Send className="size-3" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={submit}
          disabled={!draft.trim() || assistant.status === 'thinking'}
          aria-label={t('assistant.title')}
          className="grid size-6 shrink-0 place-items-center rounded-md bg-accent text-accent-fg transition-colors hover:opacity-90 disabled:opacity-40"
        >
          <Sparkles className="size-3" />
        </button>
      </div>
    </div>
  )
}
