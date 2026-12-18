import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cpSync, existsSync, writeFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import path from 'node:path'

const SITE_ROOT = fileURLToPath(new URL('.', import.meta.url))
const REPO_ROOT = path.resolve(SITE_ROOT, '..')

/**
 * 把 `npm run docs` 生成的 `docs/api` 复制进站点 `dist/api`，并写入 `.nojekyll`。
 *
 * TypeDoc 产物不入库（见根 `.gitignore`），所以每次构建都从工作区的生成物复制；
 * 没有生成物直接失败，避免发布一个缺 API 文档入口的站点。
 */
function publishDocs(): Plugin {
  let outDir = path.resolve(SITE_ROOT, 'dist')
  return {
    name: 'tiny-todo-publish-docs',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const apiDir = path.join(REPO_ROOT, 'docs/api')
      if (!existsSync(path.join(apiDir, 'index.html'))) {
        throw new Error('docs/api/index.html 不存在：请先运行 `npm run docs`（`npm run site:build` 会自动执行）')
      }
      cpSync(apiDir, path.join(outDir, 'api'), { recursive: true })
      // GitHub Pages 默认走 Jekyll，忽略以下划线开头的资源目录
      writeFileSync(path.join(outDir, '.nojekyll'), '')
    },
  }
}

export default defineConfig({
  root: SITE_ROOT,
  base: './',
  plugins: [react(), tailwindcss(), publishDocs()],
  server: {
    port: 5180,
    // 站点直接引用仓库根的 dev-snapshot 截图，开发服务器需要允许读取仓库根
    fs: { allow: [REPO_ROOT] },
  },
  preview: { port: 4180 },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(SITE_ROOT, 'index.html'),
        tutorial: path.resolve(SITE_ROOT, 'tutorial.html'),
        workflow: path.resolve(SITE_ROOT, 'workflow.html'),
      },
    },
  },
})
