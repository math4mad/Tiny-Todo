import { useRef, type DragEvent, type ClipboardEvent } from 'react'
import { Bot, Square } from 'lucide-react'
import { CHAT_EFFORTS } from '@/shared/chatModel'
import {
  CHAT_CONTEXT_DRAG_MIME,
  MAX_CHAT_CONTEXT_REFS,
  chatContextRefKey,
  consumeChatContextLinks,
  mergeChatContextRefs,
  normalizeChatContextRef,
  type ChatContextSources,
} from '@/shared/chatContext'
import type {
  AgentModel,
  AgentProfile,
  ChatContextRef,
  ChatEffort,
  ChatModelOverride,
} from '@/shared/types'
import { useT } from '@/i18n'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectMemos, selectProjects, selectProposals, selectTasks } from '@/store/selectors'
import { ChatContextChips } from './ChatContextChips'
import { useMentionMenu } from '@/hooks/useMentionMenu'
import { useCreateTask } from '@/hooks/useCreateTask'
import { MentionMenu } from '../mention/MentionMenu'
import { ModelPicker } from '../modelPicker/ModelPicker'
import { Button } from '../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import {
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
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
}

/** Radix Select 不接受空字符串，用一个显式哨兵表示「默认」。 */
const DEFAULT_CHOICE = '__default__'

/**
 * The chat composer, built on the AI Elements `PromptInput` API.
 *
 * Stage 32: the textarea, the Enter-to-send rule, the growing height and the
 * send button now come from `ai-elements/prompt-input`; what stays local is the
 * part that is ours — the `@` mention menu (built-in agents) and the agent chips
 * that decide who answers when the draft has no mention.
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
}: ChatComposerProps) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const tasks = useAppSelector(selectTasks)
  const projects = useAppSelector(selectProjects)
  const proposals = useAppSelector(selectProposals)
  const memos = useAppSelector(selectMemos)
  const lookup: ChatContextSources = { tasks, projects, proposals, memos }
  const effortLabel: Record<ChatEffort, string> = {
    low: t('chat.effort.low'),
    medium: t('chat.effort.medium'),
    high: t('chat.effort.high'),
  }
  const overridden = Boolean(override.modelId || override.effort)
  // Stage 61 — manifest capabilities: a model may limit efforts or not reason.
  const activeModel = override.modelId ? (models.find((model) => model.id === override.modelId) ?? null) : null
  const effortDisabled = activeModel?.supportsReasoning === false
  const allowedEfforts = activeModel?.efforts?.length ? activeModel.efforts : CHAT_EFFORTS
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const createTask = useCreateTask()
  const { menu, track, close, handleKeyDown, pick, setActiveIndex } = useMentionMenu({
    value: draft,
    onChange: onDraftChange,
    textareaRef: inputRef,
    onCreateTask: (query) => createTask(query),
  })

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

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const text = event.clipboardData?.getData('text/plain') ?? ''
    if (!text) return
    const consumed = consumeChatContextLinks(text, lookup)
    if (consumed.refs.length === 0) return
    event.preventDefault()
    addContexts(consumed.refs)
    if (consumed.text) {
      const element = event.currentTarget
      const start = element.selectionStart ?? draft.length
      const end = element.selectionEnd ?? draft.length
      const next = `${draft.slice(0, start)}${consumed.text}${draft.slice(end)}`
      onDraftChange(next)
      requestAnimationFrame(() => {
        element.focus()
        const caret = start + consumed.text.length
        element.setSelectionRange(caret, caret)
      })
    }
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    const types = event.dataTransfer?.types ?? []
    if (!types.includes(CHAT_CONTEXT_DRAG_MIME) && !types.includes('text/uri-list')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    const raw = event.dataTransfer?.getData(CHAT_CONTEXT_DRAG_MIME)
    if (raw) {
      event.preventDefault()
      try {
        const ref = normalizeChatContextRef(JSON.parse(raw))
        if (ref) addContexts([ref])
      } catch {
        // ignore malformed drag payload
      }
      return
    }
    const text = event.dataTransfer?.getData('text/plain') ?? ''
    if (!text) return
    const consumed = consumeChatContextLinks(text, lookup)
    if (consumed.refs.length === 0) return
    event.preventDefault()
    addContexts(consumed.refs)
    if (consumed.text) onDraftChange(`${draft}${draft ? ' ' : ''}${consumed.text}`)
  }

  const submit = ({ text }: PromptInputMessage) => {
    if (!text.trim() || thinking) return
    onSend()
    close()
  }

  return (
    <div className="relative" onDragOver={handleDragOver} onDrop={handleDrop}>
    <PromptInput
      className="mt-2"
      value={draft}
      onValueChange={onDraftChange}
      onSubmit={submit}
      status={thinking ? 'streaming' : 'ready'}
    >
      {menu || contextRefs.length > 0 ? (
        <PromptInputHeader className="relative">
          {contextRefs.length > 0 ? (
            <ChatContextChips
              refs={contextRefs}
              onRemove={onRemoveContext}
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
          ) : null}
        </PromptInputHeader>
      ) : null}

      <PromptInputBody>
        <PromptInputTextarea
          placeholder={t('chat.placeholder')}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onValueChange={track}
          inputRef={inputRef}
        />
        <PromptInputSubmit
          className="absolute bottom-1 right-1"
          title={t('chat.send')}
          disabled={thinking || !draft.trim()}
        />
      </PromptInputBody>

      <PromptInputFooter>
        <PromptInputTools className="mt-1.5">
          <PromptInputButton
            active={selectedAgentIds.length === 0}
            onClick={onSelectAuto}
          >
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
        <div className="mt-1.5 flex items-center gap-1.5 px-1">
          <ModelPicker
            models={models}
            value={override.modelId ?? null}
            onChange={(modelId) => {
              const nextModel = modelId ? (models.find((model) => model.id === modelId) ?? null) : null
              const nextEffort =
                nextModel?.supportsReasoning === false
                  ? null
                  : nextModel?.efforts && override.effort && !nextModel.efforts.includes(override.effort)
                    ? null
                    : override.effort
              onOverrideChange({ ...override, modelId, effort: nextEffort })
            }}
            allowDefault
            defaultLabel={t('chat.modelDefault')}
            triggerTitle={t('chat.modelOverride')}
            triggerClassName="h-6 w-[148px] border-line/70 px-2 text-[11px]"
          />
          <Select
            value={override.effort ?? DEFAULT_CHOICE}
            disabled={effortDisabled}
            onValueChange={(value) =>
              onOverrideChange({
                ...override,
                effort: CHAT_EFFORTS.find((effort) => effort === value) ?? null,
              })
            }
          >
            <SelectTrigger
              className="h-6 w-[112px] border-line/70 px-2 text-[11px] disabled:opacity-45"
              title={effortDisabled ? t('chat.effortUnsupported') : t('chat.effortOverride')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_CHOICE}>{t('chat.effort.default')}</SelectItem>
              {CHAT_EFFORTS.map((effort) => (
                <SelectItem
                  key={effort}
                  value={effort}
                  disabled={!allowedEfforts.includes(effort)}
                >
                  {effortLabel[effort]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {overridden ? (
            <button
              type="button"
              onClick={() => onOverrideChange({ modelId: null, effort: null })}
              className="rounded px-1.5 py-0.5 text-[10px] text-muted transition-colors hover:bg-hover hover:text-fg"
            >
              {t('chat.overrideReset')}
            </button>
          ) : null}
          <div className="flex-1" />
          {thinking ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 gap-1 px-2 text-[11px] text-muted hover:text-fg"
              onClick={onStop}
            >
              <Square className="size-3" /> {t('chat.stop')}
            </Button>
          ) : null}
        </div>
        <div className="mt-1 px-1 text-[10px] text-muted/70">{t('chat.mentionHint')}</div>
      </PromptInputFooter>
    </PromptInput>
    </div>
  )
}
