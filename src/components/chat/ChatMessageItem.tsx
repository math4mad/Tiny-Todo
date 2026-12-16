import { createContext, useContext, useState, type ReactNode } from 'react'
import Markdown, { type Components } from 'react-markdown'
import { Copy, Forward, Quote, RotateCcw, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectMemos, selectProjects, selectProposals, selectTasks } from '@/store/selectors'
import { uiActions } from '@/store/uiSlice'
import { formatDateTime } from '@/shared/dates'
import { linkifyTodoUris, projectUri, taskUri } from '@/shared/uri'
import { markdownWithTodoLinks, navigateTodoLink } from '@/lib/todoLinks'
import { openExternal } from '@/lib/bridge'
import type { ForwardSource } from '@/lib/export'
import type { ChatMessage, ChatQuoteRef } from '@/shared/types'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { ForwardMessageDialog } from './ForwardMessageDialog'
import { ChatAttachmentChips } from './ChatAttachmentChips'
import { ChatContextChips } from './ChatContextChips'
import { ChatQuoteChips } from './ChatQuoteChips'
import { ChatTimeline } from './ChatTimeline'
import { useQuoteSelection } from './useQuoteSelection'

const InPreContext = createContext(false)

function hastText(node: unknown): string {
  if (!node || typeof node !== 'object') return ''
  const value = (node as { value?: unknown }).value
  if (typeof value === 'string') return value
  const children = (node as { children?: unknown }).children
  return Array.isArray(children) ? children.map(hastText).join('') : ''
}

function PreBlock({ node, children }: { node?: unknown; children?: ReactNode }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const text = hastText(node)
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      dispatch(uiActions.showToast({ message: t('chat.codeCopied') }))
    })
  }
  return (
    <InPreContext.Provider value={true}>
      <div className="group/code relative my-1.5 overflow-hidden rounded-md border border-line bg-hover/40">
        <button
          type="button"
          onClick={copy}
          title={t('chat.copyCode')}
          className="absolute right-1.5 top-1.5 z-10 flex items-center gap-1 rounded bg-panel/90 px-1.5 py-0.5 text-[10px] text-muted opacity-0 transition-opacity hover:text-fg group-hover/code:opacity-100"
        >
          <Copy className="size-2.5" />
        </button>
        <pre className="overflow-x-auto p-2.5 pr-8 text-[11.5px] leading-[1.55]">{children}</pre>
      </div>
    </InPreContext.Provider>
  )
}

function CodeBlock({ className, children }: { className?: string; children?: ReactNode }) {
  const inPre = useContext(InPreContext)
  if (inPre) {
    return <code className={cn('font-mono', className)}>{children}</code>
  }
  return (
    <code className="rounded bg-accent-soft px-1 py-0.5 font-mono text-[0.92em] text-accent">
      {children}
    </code>
  )
}

const markdownComponents = {
  pre: PreBlock as unknown as Components['pre'],
  code: CodeBlock as unknown as Components['code'],
}

export interface ChatMessageItemProps {
  message: ChatMessage
  /** same sender as the previous row: hide the avatar/name and tighten spacing */
  grouped: boolean
  isNew: boolean
  showNewDivider: boolean
  agentRole?: string
  applied: boolean
  dismissed: boolean
  actionLabel: string
  canApply: boolean
  onRetry: () => void
  onApply: () => void
  onDismiss: () => void
  /** P1 — cite the selected passage back into the composer. */
  onQuote?: (quote: ChatQuoteRef) => void
}

export function ChatMessageItem({
  message,
  grouped,
  isNew,
  showNewDivider,
  agentRole,
  applied,
  dismissed,
  actionLabel,
  canApply,
  onRetry,
  onApply,
  onDismiss,
  onQuote,
}: ChatMessageItemProps) {
  const dispatch = useAppDispatch()
  const projects = useAppSelector(selectProjects)
  const memos = useAppSelector(selectMemos)
  const proposals = useAppSelector(selectProposals)
  const tasks = useAppSelector(selectTasks)
  const { t, lang } = useT()
  const [forwardOpen, setForwardOpen] = useState(false)
  const mine = message.sender === 'user'
  const failed = Boolean(message.meta?.errorCode)
  const contextRefs = message.meta?.contextRefs
  const quoteRefs = message.meta?.quotes
  const attachmentRefs = message.meta?.attachments
  const timeline = message.meta?.timeline
  const canQuote = !mine && !failed && Boolean(onQuote)
  const quote = useQuoteSelection({ messageId: message.id, enabled: canQuote, onQuote })
  const agentName = message.agentName || t('chat.agent')
  const initial = agentName.trim().charAt(0).toUpperCase() || '?'
  const time = formatDateTime(message.createdAt, lang)

  // Provenance for a forward: the thread the message lives in, who said it and
  // the link that opens it again.
  const sourceProject = message.projectId
    ? projects.find((project) => project.id === message.projectId)
    : undefined
  const sourceTask = message.taskId ? tasks.find((task) => task.id === message.taskId) : undefined
  const forwardSource: ForwardSource = {
    projectTitle: sourceProject?.title ?? null,
    taskTitle: sourceTask?.title ?? null,
    sender: mine ? t('chat.you') : agentName,
    at: message.createdAt,
    link: sourceTask
      ? taskUri(sourceProject ?? null, sourceTask.id)
      : sourceProject
        ? projectUri(sourceProject)
        : null,
  }

  const copyMessage = () => {
    void navigator.clipboard?.writeText(message.content).then(() => {
      dispatch(uiActions.showToast({ message: t('chat.messageCopied') }))
    })
  }

  /** Todo links navigate inside the app; every other href leaves it. */
  const onLinkClick = (event: React.MouseEvent<HTMLElement>) => {
    const anchor = (event.target as HTMLElement).closest('a')
    if (!anchor) return
    event.preventDefault()
    const href = anchor.getAttribute('href')
    if (!href) return
    if (navigateTodoLink(href, { dispatch, projects, memos, tasks, proposals })) return
    openExternal(href)
  }

  /** Copy / forward, revealed on hover under the bubble (aligned to its edge). */
  const actions = (align: 'left' | 'right', withForward: boolean) => (
    <div className="relative h-0 w-full opacity-0 transition-opacity group-hover:opacity-100">
      <div
        className={cn(
          'absolute top-1 flex items-center gap-0.5',
          align === 'right' ? 'right-0' : 'left-0',
        )}
      >
        <button
          type="button"
          onClick={copyMessage}
          title={t('chat.copyMessage')}
          className="flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-muted transition-colors hover:bg-hover hover:text-fg"
        >
          <Copy className="size-2.5" />
        </button>
        {withForward ? (
          <button
            type="button"
            onClick={() => setForwardOpen(true)}
            title={t('chat.forward')}
            className="flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <Forward className="size-2.5" />
          </button>
        ) : null}
      </div>
    </div>
  )

  const meta = (
    <div
      className={cn(
        'mb-0.5 flex items-center gap-1.5 px-0.5 text-[10px] text-muted/80',
        mine && 'justify-end',
      )}
    >
      <span className="font-medium text-soft/90">{mine ? t('chat.you') : agentName}</span>
      {!mine && agentRole ? <span className="text-muted/70">{agentRole}</span> : null}
      <span>{time}</span>
      {isNew ? <span className="size-1 rounded-full bg-accent" /> : null}
    </div>
  )

  return (
    <>
      {showNewDivider ? (
        <div className="flex items-center gap-2 py-1.5">
          <span className="h-px flex-1 bg-line" />
          <span className="text-[10px] font-medium text-accent">{t('chat.newDivider')}</span>
          <span className="h-px flex-1 bg-line" />
        </div>
      ) : null}

      <div
        data-chat-message-id={message.id}
        className={cn(
          'group flex flex-col rounded-md',
          mine ? 'items-end' : 'items-start',
          grouped ? 'mt-0.5' : 'mt-2',
        )}
      >
        {mine ? (
          <>
            {!grouped || isNew ? meta : null}
            <div
              onClick={onLinkClick}
              className="max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-accent px-2.5 py-1.5 text-[12.5px] leading-[1.55] text-accent-fg"
            >
              {linkifyTodoUris(message.content).map((segment, index) =>
                segment.href ? (
                  <a
                    key={index}
                    href={segment.href}
                    className="underline underline-offset-2"
                  >
                    {segment.text}
                  </a>
                ) : (
                  <span key={index}>{segment.text}</span>
                ),
              )}
            </div>
            {contextRefs?.length ? (
              <ChatContextChips refs={contextRefs} align="end" className="mt-1 max-w-[85%]" />
            ) : null}
            {quoteRefs?.length ? (
              <ChatQuoteChips quotes={quoteRefs} align="end" className="mt-1 max-w-[85%]" />
            ) : null}
            {attachmentRefs?.length ? (
              <ChatAttachmentChips attachments={attachmentRefs} align="end" className="mt-1 max-w-[85%]" />
            ) : null}
            {actions('right', !failed)}
          </>
        ) : (
          <div className="flex w-full items-start gap-2">
            {grouped ? (
              <div className="w-6 shrink-0" />
            ) : (
              <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[10px] font-semibold text-accent">
                {initial}
              </div>
            )}
            <div className="min-w-0 flex-1">
              {!grouped ? (
                meta
              ) : isNew ? (
                <div className="mb-0.5 flex items-center gap-1.5 px-0.5 text-[10px] text-muted/80">
                  <span className="size-1 rounded-full bg-accent" />
                  <span>{time}</span>
                </div>
              ) : null}
              <div
                className={cn(
                  'relative max-w-[85%] rounded-lg border px-2.5 py-1.5 text-[12.5px] leading-[1.55]',
                  failed
                    ? 'border-danger/30 bg-danger/5 text-danger'
                    : 'border-line bg-panel text-fg',
                )}
              >
                {failed ? (
                  <div className="whitespace-pre-wrap break-words">{message.content}</div>
                ) : (
                  <div
                    ref={quote.contentRef}
                    onClick={onLinkClick}
                    onMouseDown={quote.clearSelection}
                    onMouseUp={quote.captureSelection}
                    onKeyUp={quote.captureSelection}
                    className="min-w-0 select-text break-words [&_a]:text-accent [&_a]:underline [&_li]:my-0.5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-4 [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_pre]:my-0 [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-4"
                  >
                    <Markdown components={markdownComponents}>
                      {markdownWithTodoLinks(message.content)}
                    </Markdown>
                  </div>
                )}
                {canQuote && quote.selection ? (
                  <button
                    type="button"
                    data-chat-quote-action
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={quote.applyQuote}
                    title={t('chat.quoteSelected')}
                    className="absolute -top-3 right-1.5 z-10 flex items-center gap-1 rounded-full border border-accent/30 bg-panel px-1.5 py-0.5 text-[10px] font-medium text-accent shadow-sm transition-colors hover:bg-accent-soft"
                  >
                    <Quote className="size-2.5" /> {t('chat.quote')}
                  </button>
                ) : null}
              </div>
              {contextRefs?.length ? (
                <ChatContextChips refs={contextRefs} className="mt-1 max-w-[85%]" />
              ) : null}
              {quoteRefs?.length ? (
                <ChatQuoteChips quotes={quoteRefs} className="mt-1 max-w-[85%]" />
              ) : null}
              {attachmentRefs?.length ? (
                <ChatAttachmentChips attachments={attachmentRefs} className="mt-1 max-w-[85%]" />
              ) : null}
              {timeline?.length ? <ChatTimeline items={timeline} /> : null}
              {failed ? (
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="text-[10px] text-danger/80">
                    {t('chat.error', { code: message.meta?.errorCode ?? '' })}
                  </span>
                  <button
                    type="button"
                    onClick={onRetry}
                    className="flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-accent transition-colors hover:bg-accent-soft"
                  >
                    <RotateCcw className="size-2.5" /> {t('chat.retry')}
                  </button>
                </div>
              ) : (
                actions('left', true)
              )}
              {message.action && !dismissed ? (
                <div className="mt-1 flex max-w-[85%] items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1.5">
                  <Sparkles className="size-3 shrink-0 text-accent" />
                  <span className="min-w-0 flex-1 truncate text-[11px] text-soft">{actionLabel}</span>
                  {applied ? (
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-medium text-accent">
                      {t('chat.action.applied')}
                    </span>
                  ) : (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!canApply}
                        onClick={onApply}
                      >
                        {t('chat.action.execute')}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={onDismiss}>
                        {t('chat.action.dismiss')}
                      </Button>
                    </>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {forwardOpen ? (
        <ForwardMessageDialog
          message={message}
          source={forwardSource}
          onClose={() => setForwardOpen(false)}
        />
      ) : null}
    </>
  )
}
