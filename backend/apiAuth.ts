/**
 * 本机 HTTP API 的鉴权与 Host 约束。
 *
 * 页面里的 `/api/*` 由 Vite 代理转发并注入 token，浏览器始终拿不到它；
 * 直接访问后端端口（含将来的 A2A）必须带同一个 token。所有入口只允许
 * loopback Host，避免 DNS rebinding 把本机端口暴露给网页。
 */
export const API_TOKEN_HEADER = 'x-todo-api-token'

/** 只接受 127.0.0.1 / localhost / [::1]（可带端口）。 */
export function isLoopbackHost(value: string | null): boolean {
  if (!value) return false
  const text = value.trim().toLowerCase()
  if (!text) return false
  try {
    const hostname = new URL(text.includes('://') ? text : `http://${text}`).hostname.toLowerCase()
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]'
  } catch {
    return false
  }
}

/**
 * 校验页面/代理注入的 token。两种写法都接受：
 *   x-todo-api-token: <token>
 *   Authorization: Bearer <token>
 */
export function apiTokenMatches(headers: Headers, expected: string): boolean {
  if (!expected) return false
  const direct = headers.get(API_TOKEN_HEADER) ?? ''
  if (direct && direct === expected) return true
  const authorization = headers.get('authorization') ?? ''
  return authorization === `Bearer ${expected}`
}
