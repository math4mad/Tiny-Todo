import type { KeyboardEvent, ReactEventHandler, RefObject } from 'react'
import { useCreateTask } from '@/hooks/useCreateTask'
import { useMentionMenu } from '@/hooks/useMentionMenu'
import { useT } from '@/i18n'
import { MentionMenu } from '../mention/MentionMenu'

/**
 * The markdown side of the memo editor: title + body textarea, plus the shared
 * `@` entity menu. The menu lives inside this pane so it only exists while the
 * source view is on screen — never over the preview.
 */
export function MemoSourcePane({
  title,
  body,
  projectId,
  textareaRef,
  onTitleChange,
  onBodyChange,
  onToolKeyDown,
  onSourceSelect,
}: {
  title: string
  body: string
  projectId: string | null
  textareaRef: RefObject<HTMLTextAreaElement | null>
  onTitleChange: (value: string) => void
  onBodyChange: (value: string) => void
  onToolKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  onSourceSelect: ReactEventHandler<HTMLTextAreaElement>
}) {
  const { t } = useT()
  const createTask = useCreateTask()
  const { menu, track, handleKeyDown, pick, setActiveIndex } = useMentionMenu({
    value: body,
    onChange: onBodyChange,
    textareaRef,
    onCreateTask: (query) => createTask(query, projectId ? { projectId } : {}),
  })

  return (
    <div className="relative flex min-h-0 min-w-0 flex-col border-r border-line">
      {menu ? (
        <MentionMenu
          groups={menu.groups}
          create={menu.create}
          activeIndex={menu.activeIndex}
          onPick={pick}
          onHover={setActiveIndex}
          className="bottom-4 left-6 z-30"
        />
      ) : null}
      <input
        value={title}
        onChange={(event) => onTitleChange(event.target.value)}
        placeholder={t('memo.titlePlaceholder')}
        className="shrink-0 border-b border-line/60 bg-transparent px-6 pb-2 pt-5 text-[19px] font-semibold tracking-[-0.01em] outline-none placeholder:text-muted/50"
      />
      <textarea
        ref={textareaRef}
        value={body}
        onChange={(event) => {
          onBodyChange(event.target.value)
          track(event.target.value, event.target.selectionStart)
        }}
        onKeyDown={(event) => {
          handleKeyDown(event)
          if (!event.defaultPrevented) onToolKeyDown(event)
        }}
        onSelect={onSourceSelect}
        placeholder={t('memo.placeholder')}
        spellCheck
        className="min-h-0 flex-1 resize-none bg-transparent px-6 py-4 text-[13.5px] leading-[1.85] text-fg outline-none placeholder:text-muted/50"
      />
    </div>
  )
}
