import { useMemo, useState } from 'react'
import { Check, Copy, Loader2, RefreshCw, Send, Waypoints, X } from 'lucide-react'
import { useT } from '@/i18n'
import type { Task } from '@/shared/types'
import { useAssistantHandoff } from './useAssistantHandoff'

const MAX_TASK_OPTIONS = 60

/**
 * P1-5 — optional, confirmed T3 Code handoff.
 *
 * Everything stays local until the assistant has a draft and the user presses
 * the explicit send button. The default action is copy; Cancel closes without
 * any backend call or external side effect.
 */
export function AssistantHandoff({
  selectedTaskId,
  tasks,
}: {
  selectedTaskId: string | null
  tasks: Task[]
}) {
  const { t } = useT()
  const handoff = useAssistantHandoff()
  const { state } = handoff
  const [open, setOpen] = useState(false)
  const [taskId, setTaskId] = useState(selectedTaskId ?? '')
  const [instruction, setInstruction] = useState('')
  const [copied, setCopied] = useState(false)

  const taskOptions = useMemo(
    () => tasks.filter((task) => !task.deletedAt).slice(0, MAX_TASK_OPTIONS),
    [tasks],
  )

  const active = open || state.phase !== 'idle'
  const close = () => {
    handoff.reset()
    setOpen(false)
    setCopied(false)
  }

  const startLookup = () => {
    setCopied(false)
    void handoff.lookup(taskId, instruction)
  }

  const copyPrompt = async () => {
    if (!state.draft?.prompt) return
    try {
      await navigator.clipboard.writeText(state.draft.prompt)
      setCopied(true)
    } catch {
      // Clipboard refusal leaves the prompt visible for manual copy.
    }
  }

  if (!active) {
    return (
      <button
        type="button"
        onClick={() => {
          setTaskId(selectedTaskId ?? taskId)
          setOpen(true)
        }}
        title={t('assistant.handoff.title')}
        className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-md border border-line bg-hover/35 px-2 py-1 text-caption text-soft transition-colors hover:bg-hover hover:text-fg"
      >
        <Waypoints className="size-3" />
        {t('assistant.handoff.button')}
      </button>
    )
  }

  const busy = state.phase === 'loading' || state.phase === 'sending'
  const chosen =
    state.candidates.find((candidate) => candidate.threadId === state.threadId) ?? null

  return (
    <div
      role="region"
      aria-label={t('assistant.handoff.title')}
      className="mt-2 rounded-lg border border-line bg-hover/25 p-2 text-caption"
    >
      <div className="flex items-center gap-1.5">
        <Waypoints className="size-3 text-accent" />
        <span className="font-medium">{t('assistant.handoff.title')}</span>
        <button
          type="button"
          onClick={close}
          disabled={state.phase === 'sending'}
          aria-label={t('common.close')}
          title={t('common.close')}
          className="ml-auto grid size-4 place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
        >
          <X className="size-2.5" />
        </button>
      </div>

      {state.phase === 'idle' ? (
        <div className="mt-1.5 space-y-1.5">
          <label className="block text-muted">
            <span className="mb-0.5 block">{t('assistant.handoff.taskLabel')}</span>
            <select
              value={taskId}
              onChange={(event) => setTaskId(event.target.value)}
              className="w-full rounded-md border border-line bg-panel px-1.5 py-1 text-caption text-fg outline-none focus:border-accent/50"
            >
              <option value="">{t('assistant.handoff.pickTask')}</option>
              {taskOptions.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-muted">
            <span className="mb-0.5 block">{t('assistant.handoff.instructionLabel')}</span>
            <input
              value={instruction}
              onChange={(event) => setInstruction(event.target.value)}
              placeholder={t('assistant.handoff.instructionPlaceholder')}
              className="w-full rounded-md border border-line bg-panel px-1.5 py-1 text-caption text-fg outline-none placeholder:text-muted focus:border-accent/50"
            />
          </label>
          <button
            type="button"
            onClick={startLookup}
            disabled={!taskId || busy}
            className="rounded-md bg-accent px-2 py-1 text-caption font-medium text-accent-fg transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {t('assistant.handoff.findThreads')}
          </button>
        </div>
      ) : null}

      {state.phase === 'loading' ? (
        <div className="mt-1.5 flex items-center gap-1.5 text-muted">
          <Loader2 className="size-3 animate-spin" />
          {t('assistant.handoff.loading')}
        </div>
      ) : null}

      {state.phase === 'pick' && state.candidates.length > 0 ? (
        <div className="mt-2 space-y-1">
          <div className="text-muted">{t('assistant.handoff.pickThread')}</div>
          {state.candidates.map((candidate) => (
            <button
              key={candidate.threadId}
              type="button"
              onClick={() => handoff.chooseThread(candidate.threadId)}
              className="flex w-full items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 text-left transition-colors hover:border-accent/40 hover:bg-hover"
            >
              <span className="min-w-0 flex-1 truncate">{candidate.title}</span>
              <span className="shrink-0 text-muted">{candidate.status}</span>
            </button>
          ))}
        </div>
      ) : null}

      {(state.phase === 'confirm' || state.phase === 'sending' || state.phase === 'sent') &&
      state.draft ? (
        <div className="mt-1.5 space-y-1.5">
          {chosen ? (
            <div className="text-muted">
              {t('assistant.handoff.target')}:{' '}
              <span className="text-fg">{chosen.title}</span>
              {chosen.status ? <span className="ml-1">· {chosen.status}</span> : null}
            </div>
          ) : null}
          {state.phase !== 'sent' ? (
            <>
              <div className="text-muted">{t('assistant.handoff.confirmHint')}</div>
              <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-md border border-line bg-panel p-1.5 font-mono text-[11px] leading-4 text-fg">
                {state.draft.prompt}
              </pre>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => void copyPrompt()}
                  className="flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-1 text-caption text-fg transition-colors hover:bg-hover"
                >
                  {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                  {copied ? t('assistant.handoff.copied') : t('assistant.handoff.copy')}
                </button>
                <button
                  type="button"
                  onClick={() => void handoff.confirmSend(true)}
                  disabled={busy || !state.threadId}
                  className="flex items-center gap-1 rounded-md bg-accent px-2 py-1 text-caption font-medium text-accent-fg transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  {state.phase === 'sending' ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Send className="size-3" />
                  )}
                  {state.phase === 'sending'
                    ? t('assistant.handoff.sending')
                    : t('assistant.handoff.send')}
                </button>
                <button
                  type="button"
                  onClick={close}
                  disabled={state.phase === 'sending'}
                  className="rounded-md px-2 py-1 text-caption text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </>
          ) : null}
          {state.phase === 'sent' && state.receipt ? (
            <div className="space-y-1 rounded-md border border-line bg-panel p-1.5">
              <div className="text-success">{t('assistant.handoff.sent')}</div>
              <div className="text-muted">
                {t('assistant.handoff.delivery', { delivery: state.receipt.delivery })}
              </div>
              {state.receipt.link ? (
                <a
                  href={state.receipt.link}
                  target="_blank"
                  rel="noreferrer"
                  className="block truncate text-accent underline-offset-2 hover:underline"
                >
                  {t('assistant.handoff.openThread')}
                </a>
              ) : null}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handoff.checkReceipt()}
                  disabled={state.receiptBusy}
                  className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-caption text-fg transition-colors hover:bg-hover disabled:opacity-40"
                >
                  {state.receiptBusy ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <RefreshCw className="size-3" />
                  )}
                  {t('assistant.handoff.checkReceipt')}
                </button>
                <button
                  type="button"
                  onClick={close}
                  className="rounded-md px-2 py-1 text-caption text-muted transition-colors hover:bg-hover hover:text-fg"
                >
                  {t('common.close')}
                </button>
              </div>
              {state.followUp ? (
                <div className="text-muted">
                  {state.followUp.timedOut
                    ? t('assistant.handoff.receiptTimedOut')
                    : t('assistant.handoff.receiptStatus', {
                        status: state.followUp.status ?? 'done',
                      })}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {state.phase === 'error' ? (
        <div className="mt-1.5 space-y-1.5">
          <div className="whitespace-pre-wrap text-danger">{state.error}</div>
          <button
            type="button"
            onClick={close}
            className="rounded-md border border-line px-2 py-1 text-caption text-fg transition-colors hover:bg-hover"
          >
            {t('common.close')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
