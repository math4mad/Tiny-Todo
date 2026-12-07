import { defineConfig } from 'vitest/config'

// 后端逻辑是纯 TS，不依赖 DOM；测试统一放在 tests/ 下。
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
