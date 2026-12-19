/**
 * 把任务上下文草稿交给 Dock 助理输入框（仅预填，不发送、不写库）。
 * 窗口事件与 quickAdd 同风格，避免把未发送草稿提升进 Redux store。
 */
export function requestAssistantDraft(text: string): void {
  window.dispatchEvent(new CustomEvent('todo:assistant-draft', { detail: text }))
}
