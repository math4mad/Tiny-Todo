import { useState } from 'react'
import { Bot, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppSelector } from '@/store/hooks'
import { selectAgentRows } from '@/store/selectors'
import { call } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Textarea } from '../ui/input'
import { Field, FormDialog } from './shared'

/**
 * Dispatch one prompt to a set of agents. The rows appear in the store as soon
 * as the backend starts them (it writes `running` before the calls), so the
 * panel shows progress without any local optimistic state.
 */
export function DispatchDialog({
  preselected,
  onClose,
  onDone,
}: {
  preselected: string[]
  onClose: () => void
  onDone: () => void
}) {
  const { t } = useT()
  const rows = useAppSelector(selectAgentRows)
  const ready = rows.filter((row) => !row.error && row.agent.enabled)
  const [picked, setPicked] = useState<string[]>(
    preselected.length > 0 ? preselected : ready.slice(0, 1).map((row) => row.agent.id),
  )
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async () => {
    if (picked.length === 0 || !prompt.trim()) return
    setBusy(true)
    setError('')
    try {
      await call('agents:dispatch', { agentIds: picked, prompt: prompt.trim() })
      onDone()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDialog
      title={t('agents.dispatch.title')}
      onClose={onClose}
      onSave={() => void run()}
      canSave={picked.length > 0 && Boolean(prompt.trim()) && !busy}
    >
      <Field label={t('agents.dispatch.pick')}>
        <div className="flex flex-wrap gap-1">
          {ready.map((row) => {
            const on = picked.includes(row.agent.id)
            return (
              <button
                key={row.agent.id}
                type="button"
                onClick={() =>
                  setPicked((prev) =>
                    prev.includes(row.agent.id) ? prev.filter((id) => id !== row.agent.id) : [...prev, row.agent.id],
                  )
                }
                className={cn(
                  'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] transition-colors',
                  on ? 'border-accent/50 bg-accent-soft text-accent' : 'border-line text-muted hover:text-fg',
                )}
              >
                <Bot className="size-2.5" />
                {row.agent.name}
              </button>
            )
          })}
        </div>
      </Field>

      <Field label={t('agents.dispatch.prompt')} hint={t('agents.dispatch.promptHint')}>
        <Textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          rows={6}
          autoFocus
          className="text-[12px]"
        />
      </Field>

      {error ? <p className="text-[11px] text-danger">{`${t('agents.dispatch.failed')}: ${error}`}</p> : null}
      {busy ? (
        <p className="flex items-center gap-1 text-[11px] text-muted">
          <Loader2 className="size-3 animate-spin" />
          {t('agents.dispatch.running')}
        </p>
      ) : null}
      {picked.length === 0 ? <p className="text-[11px] text-danger">{t('agents.dispatch.none')}</p> : null}
    </FormDialog>
  )
}
