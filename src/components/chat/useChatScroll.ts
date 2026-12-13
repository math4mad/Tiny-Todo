import { useEffect, useRef, useState } from 'react'

export function useChatScroll(scopeKey: string, messageCount: number) {
  const listRef = useRef<HTMLDivElement>(null)
  const [atBottom, setAtBottom] = useState(true)

  // Only follow new messages while the user is near the bottom; once they
  // scroll up to read history, leave the viewport where it is.
  useEffect(() => {
    const element = listRef.current
    if (!element) return
    element.scrollTop = element.scrollHeight
    setAtBottom(true)
  }, [scopeKey])

  useEffect(() => {
    if (!atBottom) return
    const element = listRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [messageCount, atBottom])

  const handleScroll = () => {
    const element = listRef.current
    if (!element) return
    setAtBottom(element.scrollHeight - element.scrollTop - element.clientHeight < 48)
  }

  const jumpToBottom = () => {
    const element = listRef.current
    if (!element) return
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
    setAtBottom(true)
  }

  return { listRef, atBottom, handleScroll, jumpToBottom }
}
