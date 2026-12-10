import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// 后端逻辑是纯 TS，不依赖 DOM；测试统一放在 tests/ 下。
export default defineConfig({
  resolve: {
    // 和 vite.config.ts 一致：`@/x` → `src/x`，这样测试也能导入用别名写的前端模块。
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
