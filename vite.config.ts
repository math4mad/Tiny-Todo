import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'
import { readFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Plugin } from 'vite'

/** 后端 MCP/HTTP 端口会变，这里每次请求时从 mcp.json 读取。 */
function backendTarget(): string {
  try {
    const { url } = JSON.parse(
      readFileSync(join(homedir(), 'Library/Application Support/com.todo.desktop/mcp.json'), 'utf8'),
    ) as { url: string }
    return `http://127.0.0.1:${new URL(url).port}`
  } catch {
    return 'http://127.0.0.1:7317'
  }
}

/**
 * 把网页端的 /api/* 转发到桌面后端（端口动态）。同源访问，无需 CORS，
 * 也不会把 MCP token 暴露到浏览器。
 */
const apiProxy: Plugin = {
  name: 'todo-api-proxy',
  configureServer(server) {
    server.middlewares.use('/api', (req, res) => {
      const target = new URL(`/api${req.url ?? ''}`, backendTarget())
      const upstream = httpRequest(
        {
          hostname: target.hostname,
          port: target.port,
          path: target.pathname + target.search,
          method: req.method,
          headers: { ...req.headers, host: target.host },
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
