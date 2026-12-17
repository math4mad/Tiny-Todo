import { Copy, Loader2, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { useT } from '@/i18n'
import { askAssistant } from '@/lib/assistant'

/** Legacy one-shot dock command output (overdue / tomorrow), kept alongside the assistant. */
export function AssistantQuickCommand() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const quick = useAppSelector((state) => state.ui.quickCommand)
  if (!quick) return null

  const copy = () => {
    if (!quick.text) return
    void navigator.clipboard.writeText(quick.text)
    dispatch(uiActions.showToast({ message: t('dockAgent.cmdCopied') }))
  }

  return (
    <div className="mt-2 border-t border-line/70 pt-2">
      <div className="flex items-center gap-1 text-[10.5px] text-muted">
        {quick.status === 'running' ? <Loader2 className="size-2.5 shrink-0 animate-spin" /> : null}
        <span className="truncate">{t(`dockAgent.cmd.${quick.id}`)}</span>
        {quick.status === 'running' ? (
          <span className="truncate text-muted/70">{t('dockAgent.cmdRunning')}</span>
        ) : null}
        {quick.text ? (
          <button
            type="button"
            onClick={copy}
            title={t('dockAgent.cmdCopy')}
            aria-label={t('dockAgent.cmdCopy')}
            className="ml-auto grid size-4 place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <Copy className="size-2.5" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => void askAssistant(t(`dockAgent.cmd.${quick.id}`))}
          title={t('dockAgent.cmdAgain')}
          aria-label={t('dockAgent.cmdAgain')}
          className={cn(
            'grid size-4 place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-fg',
            !quick.text && 'ml-auto',
          )}
        >
          <Sparkles className="size-2.5" />
        </button>
      </div>
      {quick.error ? (
        <div className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap text-[10.5px] leading-[15px] text-danger">
          {quick.error}
        </div>
      ) : null}
      {quick.text ? (
        <div className="mt-1 max-h-44 overflow-y-auto whitespace-pre-wrap text-[11px] leading-[16px]">
          {quick.text}
        </div>
      ) : null}
    </div>
  )
}
