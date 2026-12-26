import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'
export default defineConfig({
  plugins: [solid()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:4173', changeOrigin: true } },
  },
  build: { target: 'es2022', assetsInlineLimit: 0 },
})
