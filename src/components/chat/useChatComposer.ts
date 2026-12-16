import { useRef, useState, type DragEvent, type ClipboardEvent, type KeyboardEvent, type RefObject } from 'react'
import { useAppDispatch } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import {
  CHAT_CONTEXT_DRAG_MIME,
  consumeChatContextLinks,
  normalizeChatContextRef,
  type ChatContextSources,
} from '@/shared/chatContext'
import {
  CHAT_LARGE_PASTE_THRESHOLD,
  MAX_ATTACHMENT_FILE_BYTES,
  MAX_ATTACHMENT_TEXT_CHARS,
  makeFileAttachment,
  makeTextAttachment,
  normalizeChatAttachment,
  normalizeChatAttachments,
} from '@/shared/chatAttachments'
import {
  matchChatSlashCommands,
  resolveChatSlashCommand,
  stepPromptHistory,
  type ChatSlashCommandId,
} from '@/shared/chatCommands'
import type { ChatAttachment, ChatContextRef } from '@/shared/types'
import { useT } from '@/i18n'

const TEXT_EXTENSIONS = /\.(txt|md|markdown|json|ts|tsx|js|jsx|css|html|py|rs|go|yml|yaml|toml|sh|csv|log)$/i

async function fileToAttachment(file: File): Promise<ChatAttachment | null> {
  const textual = file.type.startsWith('text/') || TEXT_EXTENSIONS.test(file.name)
  try {
    if (textual && file.size <= MAX_ATTACHMENT_FILE_BYTES) {
      const content = await file.text()
      return normalizeChatAttachment(
        makeTextAttachment(file.name, content.slice(0, MAX_ATTACHMENT_TEXT_CHARS)),
      )
    }
    return normalizeChatAttachment(makeFileAttachment({ name: file.name, size: file.size }))
  } catch {
    return normalizeChatAttachment(makeFileAttachment({ name: file.name, size: file.size }))
  }
}

/** P1 — input wiring for the composer: paste/drop, attachments, slash and history. */
export function useChatComposer({
  draft,
  onDraftChange,
  addContexts,
  lookup,
  history,
  onStashOrRestore,
  onAddAttachments,
  inputRef,
}: {
  draft: string
  onDraftChange: (value: string) => void
  addContexts: (refs: ChatContextRef[]) => void
  lookup: ChatContextSources
  history: string[]
  onStashOrRestore: () => void
  onAddAttachments: (items: ChatAttachment[]) => void
  inputRef: RefObject<HTMLTextAreaElement | null>
}) {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [historyIndex, setHistoryIndex] = useState<number | null>(null)
  const [slashIndex, setSlashIndex] = useState(0)
  const slashCommands = matchChatSlashCommands(draft)
  const activeSlashIndex = Math.min(slashIndex, Math.max(0, slashCommands.length - 1))
  const exactSlash =
    slashCommands.length === 1 && draft.trim().toLowerCase() === `/${slashCommands[0]}`

  const changeDraft = (value: string) => {
    setHistoryIndex(null)
    setSlashIndex(0)
    onDraftChange(value)
  }

  const focusAtEnd = () => {
    requestAnimationFrame(() => {
      const element = inputRef.current
      if (!element) return
      element.focus()
      const end = element.value.length
      element.setSelectionRange(end, end)
    })
  }

  const insertText = (text: string, element: HTMLTextAreaElement) => {
    const start = element.selectionStart ?? draft.length
    const end = element.selectionEnd ?? draft.length
    const next = `${draft.slice(0, start)}${text}${draft.slice(end)}`
    changeDraft(next)
    requestAnimationFrame(() => {
      element.focus()
      const caret = start + text.length
      element.setSelectionRange(caret, caret)
    })
  }

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files)
    if (list.length === 0) return
    const attachments = (await Promise.all(list.map(fileToAttachment))).filter(
      (item): item is ChatAttachment => item !== null,
    )
    if (attachments.length === 0) return
    onAddAttachments(normalizeChatAttachments(attachments) ?? [])
  }

  const pickSlash = (id: ChatSlashCommandId) => {
    const resolved = resolveChatSlashCommand(`/${id}`, lang)
    if (!resolved) return
    setHistoryIndex(null)
    setSlashIndex(0)
    onDraftChange(resolved)
    focusAtEnd()
  }

  const handleKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>,
    mention: { open: boolean; onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void },
  ) => {
    if (event.nativeEvent.isComposing) return
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      onStashOrRestore()
      return
    }
    if (mention.open) {
      mention.onKeyDown(event)
      return
    }
    if (slashCommands.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const delta = event.key === 'ArrowDown' ? 1 : -1
        setSlashIndex((activeSlashIndex + delta + slashCommands.length) % slashCommands.length)
        return
      }
      if (event.key === 'Enter' && exactSlash) return
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        pickSlash(slashCommands[activeSlashIndex])
        return
      }
    }
    if (!event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
      if (event.key === 'ArrowUp' && (draft === '' || event.currentTarget.selectionStart === 0)) {
        const next = stepPromptHistory(history, historyIndex, 'up')
        if (next.value !== null) {
          event.preventDefault()
          setHistoryIndex(next.index)
          onDraftChange(next.value)
          focusAtEnd()
        }
        return
      }
      if (event.key === 'ArrowDown' && historyIndex !== null) {
        const next = stepPromptHistory(history, historyIndex, 'down')
        event.preventDefault()
        setHistoryIndex(next.index)
        onDraftChange(next.value ?? '')
        focusAtEnd()
      }
    }
  }

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = event.clipboardData?.files
    if (files && files.length > 0) {
      event.preventDefault()
      void addFiles(files)
      return
    }
    const text = event.clipboardData?.getData('text/plain') ?? ''
    if (!text) return
    const consumed = consumeChatContextLinks(text, lookup)
    if (consumed.refs.length > 0) {
      event.preventDefault()
      addContexts(consumed.refs)
      if (consumed.text) insertText(consumed.text, event.currentTarget)
      return
    }
    if (text.length > CHAT_LARGE_PASTE_THRESHOLD) {
      event.preventDefault()
      const attachment = normalizeChatAttachment(makeTextAttachment('pasted-text.txt', text))
      if (attachment) {
        onAddAttachments([attachment])
        dispatch(uiActions.showToast({ message: t('chat.largePaste') }))
      }
    }
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    const types = event.dataTransfer?.types ?? []
    if (
      !types.includes(CHAT_CONTEXT_DRAG_MIME) &&
      !types.includes('text/uri-list') &&
      !types.includes('Files')
    ) {
      return
    }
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
    const files = event.dataTransfer?.files
    if (files && files.length > 0) {
      event.preventDefault()
      void addFiles(files)
      return
    }
    const text = event.dataTransfer?.getData('text/plain') ?? ''
    if (!text) return
    const consumed = consumeChatContextLinks(text, lookup)
    if (consumed.refs.length === 0) return
    event.preventDefault()
    addContexts(consumed.refs)
    if (consumed.text) changeDraft(`${draft}${draft ? ' ' : ''}${consumed.text}`)
  }

  const handleFileInputChange = (files: FileList | null) => {
    if (files && files.length > 0) void addFiles(files)
  }

  return {
    slashCommands,
    activeSlashIndex,
    setActiveSlashIndex: setSlashIndex,
    pickSlash,
    changeDraft,
    handleKeyDown,
    handlePaste,
    handleDragOver,
    handleDrop,
    fileInputRef,
    handleFileInputChange,
  }
}
