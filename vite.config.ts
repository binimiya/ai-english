import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { freeDictProxy } from './server/proxy.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), freeDictProxy()],
  build: {
    // 构建前由发布/打包流程清理 dist；避免 Vite 在受限环境下批量删除文件
    emptyOutDir: false,
  },
  server: {
    host: true,
    port: 5173,
  },
})
