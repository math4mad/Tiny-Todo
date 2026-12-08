import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'
import { readFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const API_TOKEN_HEADER = 'x-todo-api-token'

/** 后端 MCP/HTTP 端口会变，这里每次请求时从 mcp.json 读取。 */
function backendInfo(): { base: string; token: string } {
  try {
    const { url, apiToken } = JSON.parse(
      readFileSync(join(homedir(), 'Library/Application Support/com.todo.desktop/mcp.json'), 'utf8'),
    ) as { url: string; apiToken?: string }
    return { base: `http://127.0.0.1:${new URL(url).port}`, token: apiToken ?? '' }
  } catch {
    return { base: 'http://127.0.0.1:7317', token: '' }
  }
}

function hostnameOf(value: string | undefined): string {
  if (!value) return ''
  try {
    return new URL(value.includes('://') ? value : `http://${value}`).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** 只代理本机与 tailnet 的页面请求，挡住 DNS rebinding / 跨站页面。 */
function allowedHost(value: string | undefined): boolean {
  const host = hostnameOf(value)
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host.endsWith('.ts.net')
}

/**
 * 把网页端的 /api/* 转发到桌面后端（端口动态）。同源访问，无需 CORS，
 * 也不会把 MCP token 暴露到浏览器。
 */
const apiProxy: Plugin = {
  name: 'todo-api-proxy',
  configureServer(server) {
    server.middlewares.use('/api', (req, res) => {
      const host = req.headers.host
      const origin = req.headers.origin
      if (
        !allowedHost(host) ||
        (origin && !allowedHost(origin)) ||
        req.headers['sec-fetch-site'] === 'cross-site'
      ) {
        res.statusCode = 403
        res.end('forbidden origin')
        return
      }

      const backend = backendInfo()
      if (!backend.token) {
        res.statusCode = 503
        res.end('backend unavailable')
        return
      }

      const target = new URL(`/api${req.url ?? ''}`, backend.base)
      // 丢掉浏览器带来的鉴权头，只注入后端信任的本机 token。
      const headers = { ...req.headers }
      delete headers.authorization
      delete headers[API_TOKEN_HEADER]
      const upstream = httpRequest(
        {
          hostname: target.hostname,
          port: target.port,
          path: target.pathname + target.search,
          method: req.method,
          headers: { ...headers, host: target.host, [API_TOKEN_HEADER]: backend.token },
        },
        (reply) => {
          res.statusCode = reply.statusCode ?? 502
          for (const [key, value] of Object.entries(reply.headers)) {
            if (value) res.setHeader(key, value as string)
          }
          reply.pipe(res)
        },
      )
      upstream.on('error', () => {
        res.statusCode = 503
        res.end('backend unavailable')
      })
      req.pipe(upstream)
    })
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), apiProxy],
  // 允许通过 Tailscale（*.ts.net）访问 dev server，便于手机/其他设备使用网页端。
  server: { allowedHosts: ['.ts.net'] },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
