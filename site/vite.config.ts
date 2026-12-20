import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import path from 'node:path'

const SITE_ROOT = fileURLToPath(new URL('.', import.meta.url))
const REPO_ROOT = path.resolve(SITE_ROOT, '..')

/**
 * 把 `npm run docs` 生成的 `docs/api` 复制进站点 `dist/api`；把根
 * `llms.txt`、`README.md` 与 `docs/*.md` 复制成稳定 Markdown 直链；并写入
 * `.nojekyll`。
 *
 * TypeDoc 产物不入库（见根 `.gitignore`），所以每次构建都从工作区的生成物复制；
 * 没有生成物直接失败，避免发布一个缺 API 文档入口的站点。`llms.txt` 是外部
 * Agent 的入口索引，缺了同样直接失败，避免发布断掉的 Markdown 直链。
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

      const llms = path.join(REPO_ROOT, 'llms.txt')
      if (!existsSync(llms)) {
        throw new Error('llms.txt 不存在：根目录需要提供 Agent 入口索引')
      }
      cpSync(llms, path.join(outDir, 'llms.txt'))

      const readme = path.join(REPO_ROOT, 'README.md')
      if (existsSync(readme)) cpSync(readme, path.join(outDir, 'README.md'))

      const docsDir = path.join(REPO_ROOT, 'docs')
      const docsOut = path.join(outDir, 'docs')
      mkdirSync(docsOut, { recursive: true })
      for (const entry of readdirSync(docsDir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue
        cpSync(path.join(docsDir, entry.name), path.join(docsOut, entry.name))
      }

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
