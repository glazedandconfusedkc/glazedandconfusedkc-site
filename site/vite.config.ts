import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Builds the V5.1 page into site/dist. Photos and fonts stay as separate files (site/public).
export default defineConfig({
  plugins: [react()],
  base: '/',
  build: { outDir: 'dist', emptyOutDir: true },
  server: { fs: { allow: ['..'] } },
})
