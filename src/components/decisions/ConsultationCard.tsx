// Stage 82 — consultation request card in the Decisions queue.
import { useState } from 'react'
import { AlertTriangle, Check, CircleDot, Link2, MessageCircleQuestion, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectLibrary, selectProjects } from '@/store/selectors'
import { navigateTodoLink } from '@/lib/todoLinks'
import { waitingLabel } from '@/shared/review'
import type { DecisionItem } from '@/shared/decisions'
import { useT } from '@/i18n'
import { DecisionEvidence } from './DecisionEvidence'

export function ConsultationCard({ item }: { item: DecisionItem }) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const library = useAppSelector(selectLibrary)
  const projects = useAppSelector(selectProjects)
  const consultation = item.consultation
  const project = item.projectId
    ? projects.find((entry) => entry.id === item.projectId) ?? null
    : null
  const defaultOption =
    consultation?.options.find((option) => option.recommended)?.id ??
    consultation?.options[0]?.id ??
    ''
  const [selected, setSelected] = useState(defaultOption)
  const [note, setNote] = useState('')
  if (!consultation) return null

  const openLink = (uri: string) => {
    navigateTodoLink(uri, {
      dispatch,
      projects: library.projects,
      memos: library.memos,
      tasks: library.tasks,
      proposals: library.proposals,
    })
  }

  const openTask = () => {
    if (!item.taskId) return
    dispatch(uiActions.selectTask(item.taskId))
    dispatch(uiActions.setDetailOpen(true))
  }

  const openProposal = () => {
    if (!item.proposalId || !item.projectId) return
    dispatch(uiActions.setView({ kind: 'project', id: item.projectId }))
    dispatch(uiActions.setProjectTab({ projectId: item.projectId, tab: 'proposals' }))
    dispatch(uiActions.focusProposal(item.proposalId))
  }

  const submit = () => {
    if (!selected) return
    dispatch(
      entitiesActions.consultationAnswered({
        id: consultation.id,
        optionId: selected,
        note,
      }),
    )
    dispatch(uiActions.showToast({ message: t('decisions.consult.answered') }))
  }

  return (
    <article
      data-decision-id={item.id}
      className="rounded-xl border border-info/35 bg-panel px-4 py-3 transition-colors hover:border-info/55"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded bg-info/10 px-1.5 py-px text-caption font-medium text-info">
          <MessageCircleQuestion className="size-3" />
          {t('decisions.kind.consult')}
        </span>
        {consultation.blocking ? (
          <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-px text-caption font-medium text-warning">
            <AlertTriangle className="size-3" />
            {t('decisions.consult.blocking')}
          </span>
        ) : null}
        {project ? (
          <span className="inline-flex min-w-0 items-center gap-1.5 text-caption text-muted">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: project.color }}
            />
            <span className="truncate">{project.title}</span>
          </span>
        ) : null}
        <span className="ml-auto shrink-0 text-caption tabular-nums text-muted">
          {t('detail.reviewWaiting', { age: waitingLabel(item.waitingSince) })}
        </span>
      </div>

      <h3 className="mt-1.5 text-ui font-semibold leading-snug tracking-tight">
        {consultation.question}
      </h3>

      {consultation.recommendation ? (
        <p className="mt-1 text-caption leading-relaxed text-muted">
          <span className="font-medium text-soft">{t('decisions.consult.recommendation')}: </span>
          {consultation.recommendation}
        </p>
      ) : null}
      {consultation.riskNote ? (
        <p className="mt-0.5 text-caption leading-relaxed text-warning">
          <span className="font-medium">{t('decisions.consult.risk')}: </span>
          {consultation.riskNote}
        </p>
      ) : null}

      {item.evidence ? (
        <div className="mt-1.5">
          <DecisionEvidence evidence={item.evidence} />
        </div>
      ) : null}

      {consultation.evidenceLinks.length > 0 ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className={cn(SECTION_LABEL, 'text-muted')}>
            {t('decisions.consult.evidence')}
          </span>
          {consultation.evidenceLinks.map((link) => (
            <button
              key={link}
              type="button"
              onClick={() => openLink(link)}
              title={link}
              className="inline-flex max-w-full items-center gap-1 rounded border border-line px-1.5 py-0.5 text-caption text-muted transition-colors hover:border-line-strong hover:bg-hover hover:text-fg"
            >
              <Link2 className="size-2.5 shrink-0" />
              <span className="truncate">{link.replace(/^.*\//, '') || link}</span>
            </button>
          ))}
          {item.taskId ? (
            <button
              type="button"
              onClick={openTask}
              className="rounded border border-line px-1.5 py-0.5 text-caption text-muted transition-colors hover:border-line-strong hover:bg-hover hover:text-fg"
            >
              {t('decisions.consult.openTask')}
            </button>
          ) : null}
          {item.proposalId ? (
            <button
              type="button"
              onClick={openProposal}
              className="rounded border border-line px-1.5 py-0.5 text-caption text-muted transition-colors hover:border-line-strong hover:bg-hover hover:text-fg"
            >
              {t('decisions.consult.openProposal')}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3 space-y-1.5">
        {consultation.options.map((option) => {
          const active = selected === option.id
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setSelected(option.id)}
              aria-pressed={active}
              className={cn(
                'flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors',
                active
                  ? 'border-accent/45 bg-accent-soft'
                  : 'border-line bg-hover/30 hover:border-line-strong hover:bg-hover',
              )}
            >
              <span className="mt-0.5 shrink-0 text-muted">
                {active ? (
                  <Check className="size-3.5 text-accent" />
                ) : (
                  <CircleDot className="size-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-caption font-medium text-fg">{option.label}</span>
                  {option.recommended ? (
                    <span className="rounded bg-accent/15 px-1.5 py-px text-caption font-medium text-accent">
                      {t('decisions.consult.recommended')}
                    </span>
                  ) : null}
                </span>
                {option.tradeoff ? (
                  <span className="mt-0.5 block text-caption leading-relaxed text-muted">
                    {option.tradeoff}
                  </span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>

      <textarea
        value={note}
        onChange={(event) => setNote(event.target.value)}
        rows={2}
        placeholder={t('decisions.consult.notePlaceholder')}
        className="mt-2 w-full resize-none rounded-md border border-line bg-panel px-2.5 py-1.5 text-caption leading-relaxed outline-none placeholder:text-muted focus:border-accent/40"
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={!selected}
          onClick={submit}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-caption font-medium text-accent-fg transition-colors hover:bg-accent-strong disabled:opacity-45"
        >
          <Send className="size-3" />
          {t('decisions.consult.submit')}
        </button>
      </div>
    </article>
  )
}
