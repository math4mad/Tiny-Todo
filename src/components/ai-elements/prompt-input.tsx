// AI Elements style prompt input (local implementation).
//
// Modelled on the shadcn/ai-elements `prompt-input` API so the chat composer can
// be swapped for the registry version later without touching call sites:
//
//   <PromptInput onSubmit={({ text }) => …} status="streaming">
//     <PromptInputHeader>…</PromptInputHeader>
//     <PromptInputBody><PromptInputTextarea /></PromptInputBody>
//     <PromptInputFooter>
//       <PromptInputTools>…</PromptInputTools>
//       <PromptInputSubmit />
//     </PromptInputFooter>
//   </PromptInput>
//
// What it keeps from ai-elements: controlled value, Enter to submit /
// Shift+Enter for a newline, auto-growing textarea, a submit button whose state
// follows `status`, and a keyboard-first footer. What it drops for now: file
// attachments (the seat chat has no attachment channel yet) and the model
// picker (that lives in Settings).
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { ArrowUp, Loader2, Square } from 'lucide-react'
import { cn } from '@/lib/utils'

export type PromptInputStatus = 'ready' | 'submitted' | 'streaming' | 'error'

export interface PromptInputMessage {
  text: string
  files: File[]
}

interface PromptInputContextValue {
  value: string
  setValue: (next: string) => void
  submit: () => void
  status: PromptInputStatus
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
}

const PromptInputContext = createContext<PromptInputContextValue | null>(null)

function usePromptInput(): PromptInputContextValue {
  const context = useContext(PromptInputContext)
  if (!context) throw new Error('PromptInput parts must be used inside <PromptInput>')
  return context
}

/** ~6 lines of the composer's 12.5px / 1.5 line height. */
const MAX_TEXTAREA_HEIGHT = 112

export function PromptInput({
  value,
  onValueChange,
  onSubmit,
  status = 'ready',
  className,
  children,
}: {
  value: string
  onValueChange: (value: string) => void
  onSubmit: (message: PromptInputMessage) => void
  status?: PromptInputStatus
  className?: string
  children: ReactNode
}) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const submit = useCallback(() => {
    const text = value.trim()
    if (!text) return
    onSubmit({ text, files: [] })
  }, [value, onSubmit])

  const context = useMemo<PromptInputContextValue>(
    () => ({ value, setValue: onValueChange, submit, status, textareaRef }),
    [value, onValueChange, submit, status],
  )

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    submit()
  }

  return (
    <PromptInputContext.Provider value={context}>
      <form onSubmit={handleSubmit} className={cn('w-full', className)}>
        {children}
      </form>
    </PromptInputContext.Provider>
  )
}

/** Anything that should sit above the textarea (mention menu, attachments…). */
export function PromptInputHeader({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('', className)}>{children}</div>
}

export function PromptInputBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('relative', className)}>{children}</div>
}

export function PromptInputTextarea({
  placeholder,
  className,
  onKeyDown,
  onPaste,
  onValueChange,
  autoFocus,
  inputRef,
}: {
  placeholder?: string
  className?: string
  /** runs before the built-in Enter handling; `preventDefault()` wins */
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  onPaste?: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void
  /** next value plus the caret offset at the time of the edit */
  onValueChange?: (value: string, caret: number) => void
  autoFocus?: boolean
  /** mirrors the internal textarea node, e.g. to restore the caret after a mention insert */
  inputRef?: RefObject<HTMLTextAreaElement | null>
}) {
  const { value, setValue, submit, status, textareaRef } = usePromptInput()

  // auto-grow up to the cap, then scroll
  useEffect(() => {
    const element = textareaRef.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`
    element.style.overflowY = element.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden'
  }, [value, textareaRef])

  return (
    <textarea
      ref={(element) => {
        textareaRef.current = element
        if (inputRef) inputRef.current = element
      }}
      value={value}
      rows={1}
      autoFocus={autoFocus}
      placeholder={placeholder}
      onPaste={onPaste}
      onChange={(event) => {
        setValue(event.target.value)
        onValueChange?.(event.target.value, event.target.selectionStart)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          if (status !== 'streaming' && status !== 'submitted') submit()
        }
      }}
      className={cn(
        'max-h-[112px] min-h-[36px] w-full resize-none rounded-lg border border-transparent bg-hover/45 py-2 pl-2.5 pr-10 text-[12.5px] leading-[1.5] outline-none transition-colors placeholder:text-muted/60 focus:border-accent/25 focus:bg-panel',
        className,
      )}
    />
  )
}

export function PromptInputFooter({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('', className)}>{children}</div>
}

export function PromptInputTools({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('flex flex-wrap items-center gap-1', className)}>{children}</div>
}

export function PromptInputButton({
  className,
  active = false,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors',
        active
          ? 'border-accent/30 bg-accent-soft text-accent'
          : 'border-line bg-panel/60 text-soft hover:border-line-strong hover:bg-hover',
        className,
      )}
      {...props}
    />
  )
}

/**
 * The send button. While a seat is streaming it turns into “stop” — the seat
 * runtime has no cancel yet, so it is disabled rather than lying about it.
 */
export function PromptInputSubmit({
  className,
  disabled,
  onStop,
  title,
}: {
  className?: string
  disabled?: boolean
  onStop?: () => void
  title?: string
}) {
  const { value, status, submit } = usePromptInput()
  const busy = status === 'streaming' || status === 'submitted'
  const empty = !value.trim()

  return (
    <button
      type={busy ? 'button' : 'submit'}
      onClick={(event) => {
        event.preventDefault()
        if (busy) onStop?.()
        else submit()
      }}
      disabled={disabled ?? (busy ? !onStop : empty)}
      title={title}
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-fg shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-45',
        className,
      )}
    >
      {busy ? (
        onStop ? <Square className="size-3" /> : <Loader2 className="size-3.5 animate-spin" />
      ) : (
        <ArrowUp className="size-4" />
      )}
    </button>
  )
}
