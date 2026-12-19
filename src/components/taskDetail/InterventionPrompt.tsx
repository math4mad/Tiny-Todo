// Stage 81 — M7 optional "why did you change this?" prompt after direct edit.
import { useT } from '@/i18n'
import type { PendingIntervention } from '@/hooks/useIntervention'

export function InterventionPrompt({
  pending,
  intent,
  onIntent,
  onSave,
  onSkip,
}: {
  pending: PendingIntervention
  intent: string
  onIntent: (value: string) => void
  onSave: () => void
  onSkip: () => void
}) {
  const { t } = useT()
  return (
    <div className="mt-2 rounded-lg border border-warning/35 bg-warning/10 px-2.5 py-2">
      <div className="text-caption font-medium text-soft">
        {t('intervention.prompt', { target: t(`intervention.target.${pending.target}`) })}
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        <input
          value={intent}
          onChange={(event) => onIntent(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              onSave()
            }
          }}
          placeholder={t('intervention.placeholder')}
          className="h-7 min-w-0 flex-1 rounded-md border border-line bg-panel px-2 text-caption outline-none focus:border-accent/40"
        />
        <button
          type="button"
          onClick={onSave}
          className="rounded border border-accent/35 bg-accent-soft px-2 py-1 text-caption font-medium text-accent transition-colors hover:border-accent/55"
        >
          {t('intervention.save')}
        </button>
        <button
          type="button"
          onClick={onSkip}
          className="rounded px-2 py-1 text-caption text-muted transition-colors hover:bg-hover hover:text-fg"
        >
          {t('intervention.skip')}
        </button>
      </div>
    </div>
  )
}
