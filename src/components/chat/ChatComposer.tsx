import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react'
import { Archive, ArrowUp, Bot, Paperclip } from 'lucide-react'
import {
  MAX_CHAT_CONTEXT_REFS,
  chatContextRefKey,
  mergeChatContextRefs,
  type ChatContextSources,
} from '@/shared/chatContext'
import type {
  AgentModel,
  AgentProfile,
  ChatAttachment,
  ChatContextRef,
  ChatModelOverride,
  ChatQuoteRef,
} from '@/shared/types'
import { useT } from '@/i18n'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectMemos, selectProjects, selectProposals, selectTasks } from '@/store/selectors'
import { ChatAttachmentChips } from './ChatAttachmentChips'
import { ChatContextChips } from './ChatContextChips'
import { ChatQuoteChips } from './ChatQuoteChips'
import { ChatComposerSettings } from './ChatComposerSettings'
import { ChatSlashMenu } from './ChatSlashMenu'
import { useChatComposer } from './useChatComposer'
import type { ChatSendMode } from './useChatThread'
import { useMentionMenu } from '@/hooks/useMentionMenu'
import { useCreateTask } from '@/hooks/useCreateTask'
import { MentionMenu } from '../mention/MentionMenu'
import {
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputTextarea,
  PromptInputTools,
  type PromptInputMessage,
} from '../ai-elements/prompt-input'

export interface ChatComposerProps {
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  thinking: boolean
  agents: AgentProfile[]
  selectedAgentIds: string[]
  onToggleAgent: (id: string) => void
  onSelectAuto: () => void
  /** P1-3 — 本线程可选的模型，以及当前的覆盖（空 = 跟随默认）。 */
  models: AgentModel[]
  override: ChatModelOverride
  onOverrideChange: (next: ChatModelOverride) => void
  onStop: () => void
  /** P0 — context chips attached to the next message. */
  contextRefs: ChatContextRef[]
  onAddContexts: (refs: ChatContextRef[]) => void
  onRemoveContext: (ref: ChatContextRef) => void
  /** P1 — quotes, attachments, stash, history and queue/steer mode. */
  quotes: ChatQuoteRef[]
  onRemoveQuote: (quote: ChatQuoteRef) => void
  onUpdateQuoteComment: (quote: ChatQuoteRef, comment: string) => void
  attachments: ChatAttachment[]
  onAddAttachments: (items: ChatAttachment[]) => void
  onRemoveAttachment: (attachment: ChatAttachment) => void
  history: string[]
  stashCount: number
  onStashOrRestore: () => void
  sendMode: ChatSendMode
  onSendModeChange: (mode: ChatSendMode) => void
  canSteer: boolean
}

/**
 * The chat composer, built on the AI Elements `PromptInput` API.
 *
 * Stage 32: the textarea, the Enter-to-send rule, the growing height and the
 * send button now come from `ai-elements/prompt-input`; what stays local is the
 * part that is ours — the `@` mention menu, slash commands, the agent chips
 * that decide who answers when the draft has no mention, and the P1 context
 * (quotes / attachments) attached to the next message.
 */
export function ChatComposer({
  draft,
  onDraftChange,
  onSend,
  thinking,
  agents,
  selectedAgentIds,
  onToggleAgent,
  onSelectAuto,
  models,
  override,
  onOverrideChange,
  onStop,
  contextRefs,
  onAddContexts,
  onRemoveContext,
  quotes,
  onRemoveQuote,
  onUpdateQuoteComment,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  history,
  stashCount,
  onStashOrRestore,
  sendMode,
  onSendModeChange,
  canSteer,
}: ChatComposerProps) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const tasks = useAppSelector(selectTasks)
  const projects = useAppSelector(selectProjects)
  const proposals = useAppSelector(selectProposals)
  const memos = useAppSelector(selectMemos)
  const lookup: ChatContextSources = { tasks, projects, proposals, memos }
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const createTask = useCreateTask()

  const addContexts = (incoming: ChatContextRef[]) => {
    const fresh = mergeChatContextRefs(incoming).filter(
      (ref) => !contextRefs.some((current) => chatContextRefKey(current) === chatContextRefKey(ref)),
    )
    if (fresh.length === 0) return
    const remaining = MAX_CHAT_CONTEXT_REFS - contextRefs.length
    if (remaining <= 0) {
      dispatch(uiActions.showToast({ message: t('chat.contextLimit', { max: MAX_CHAT_CONTEXT_REFS }) }))
      return
    }
    if (fresh.length > remaining) {
      dispatch(uiActions.showToast({ message: t('chat.contextLimit', { max: MAX_CHAT_CONTEXT_REFS }) }))
    }
    onAddContexts(fresh.slice(0, remaining))
  }

  const controls = useChatComposer({
    draft,
    onDraftChange,
    addContexts,
    lookup,
    history,
    onStashOrRestore,
    onAddAttachments,
    inputRef,
  })

  const { menu, track, close, handleKeyDown: handleMentionKeyDown, pick, setActiveIndex } = useMentionMenu({
    value: draft,
    onChange: controls.changeDraft,
    textareaRef: inputRef,
    onCreateTask: (query) => createTask(query),
  })

  const hasHeader = Boolean(
    menu ||
      controls.slashCommands.length > 0 ||
      contextRefs.length > 0 ||
      quotes.length > 0 ||
      attachments.length > 0,
  )
  const canSend = Boolean(
    draft.trim() || contextRefs.length > 0 || quotes.length > 0 || attachments.length > 0,
  )

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    controls.handleKeyDown(event, { open: Boolean(menu), onKeyDown: handleMentionKeyDown })
    if (event.defaultPrevented || event.nativeEvent.isComposing) return
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !draft.trim() &&
      (contextRefs.length > 0 || quotes.length > 0 || attachments.length > 0)
    ) {
      event.preventDefault()
      onSend()
      close()
    }
  }

  const submit = ({ text }: PromptInputMessage) => {
    if (!text.trim() && contextRefs.length === 0 && quotes.length === 0 && attachments.length === 0) return
    onSend()
    close()
  }

  const sendNow = () => {
    if (!canSend) return
    onSend()
    close()
  }

  return (
    <div className="relative" onDragOver={controls.handleDragOver} onDrop={controls.handleDrop}>
      <input
        ref={controls.fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          controls.handleFileInputChange(event.target.files)
          event.target.value = ''
        }}
      />
      <PromptInput
        className="mt-2"
        value={draft}
        onValueChange={controls.changeDraft}
        onSubmit={submit}
      >
        {hasHeader ? (
          <PromptInputHeader className="relative">
            {contextRefs.length > 0 ? (
              <ChatContextChips
                refs={contextRefs}
                onRemove={onRemoveContext}
                className="mb-1.5 px-0.5"
              />
            ) : null}
            {quotes.length > 0 ? (
              <ChatQuoteChips
                quotes={quotes}
                onRemove={onRemoveQuote}
                onUpdateComment={onUpdateQuoteComment}
                className="mb-1.5 px-0.5"
              />
            ) : null}
            {attachments.length > 0 ? (
              <ChatAttachmentChips
                attachments={attachments}
                onRemove={onRemoveAttachment}
                className="mb-1.5 px-0.5"
              />
            ) : null}
            {menu ? (
              <MentionMenu
                groups={menu.groups}
                create={menu.create}
                activeIndex={menu.activeIndex}
                onPick={pick}
                onHover={setActiveIndex}
              />
            ) : controls.slashCommands.length > 0 ? (
              <ChatSlashMenu
                commands={controls.slashCommands}
                activeIndex={controls.activeSlashIndex}
                onPick={controls.pickSlash}
                onHover={controls.setActiveSlashIndex}
              />
            ) : null}
          </PromptInputHeader>
        ) : null}

        <PromptInputBody>
          <PromptInputTextarea
            placeholder={t('chat.placeholder')}
            onKeyDown={handleKeyDown}
            onPaste={(event: ClipboardEvent<HTMLTextAreaElement>) => controls.handlePaste(event)}
            onValueChange={track}
            inputRef={inputRef}
          />
          <button
            type="button"
            onClick={sendNow}
            disabled={!canSend}
            title={t('chat.send')}
            aria-label={t('chat.send')}
            className="absolute bottom-1 right-1 flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-fg shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-45"
          >
            <ArrowUp className="size-4" />
          </button>
        </PromptInputBody>

        <PromptInputFooter>
          <PromptInputTools className="mt-1.5">
            <PromptInputButton
              onClick={() => controls.fileInputRef.current?.click()}
              title={t('chat.attach')}
              aria-label={t('chat.attach')}
            >
              <Paperclip className="size-3" />
            </PromptInputButton>
            <button
              type="button"
              onClick={onStashOrRestore}
              title={t('chat.stashHint')}
              className="inline-flex items-center gap-1 rounded-full border border-line bg-panel/60 px-2 py-0.5 text-[10.5px] font-medium text-soft transition-colors hover:border-line-strong hover:bg-hover"
            >
              <Archive className="size-3" /> {t('chat.stash')}
              {stashCount > 0 ? ` ${stashCount}` : ''}
            </button>
            <PromptInputButton active={selectedAgentIds.length === 0} onClick={onSelectAuto}>
              <Bot className="size-3" /> {t('chat.autoAgents')}
            </PromptInputButton>
            {agents.map((agent) => (
              <PromptInputButton
                key={agent.id}
                active={selectedAgentIds.includes(agent.id)}
                onClick={() => onToggleAgent(agent.id)}
              >
                {agent.name}
              </PromptInputButton>
            ))}
          </PromptInputTools>
          <ChatComposerSettings
            models={models}
            override={override}
            onOverrideChange={onOverrideChange}
            thinking={thinking}
            onStop={onStop}
            sendMode={sendMode}
            onSendModeChange={onSendModeChange}
            canSteer={canSteer}
          />
          <div className="mt-1 px-1 text-[10px] text-muted/70">{t('chat.mentionHint')}</div>
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}
