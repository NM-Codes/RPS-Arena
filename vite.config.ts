import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const WORKER_URL = 'http://localhost:8787'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    // Multiplayer Worker (`npm run dev:server`). The Worker only accepts a WebSocket
    // Origin equal to its own origin, so the proxy rewrites Origin to the target's.
    proxy: {
      '/api': { target: WORKER_URL, changeOrigin: true, headers: { Origin: WORKER_URL } },
      '/ws': {
        target: WORKER_URL,
        changeOrigin: true, // Host becomes the target's, so the Worker sees its own origin
        ws: true,
        configure: (proxy) => {
          proxy.on('proxyReqWs', (proxyReq) => proxyReq.setHeader('Origin', WORKER_URL))
        },
      },
    },
  },
})
