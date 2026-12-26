import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'
export default defineConfig(({ mode }) => {
  const storage = process.env.OLLA_PAGES_STORAGE ?? 'browser'
  if (mode === 'pages' && !['browser', 'temporary'].includes(storage))
    throw new Error('Set OLLA_PAGES_STORAGE to browser or temporary.')
  return {
    define: { 'import.meta.env.OLLA_PAGES_STORAGE': JSON.stringify(mode === 'pages' ? storage : 'browser') },
    plugins: [solid()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: 'http://127.0.0.1:4173', changeOrigin: true } },
    },
    build: { target: 'es2022', assetsInlineLimit: 0 },
  }
})
