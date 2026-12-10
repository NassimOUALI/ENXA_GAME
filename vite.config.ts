import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Relative paths so the build works under any sub-path (GitHub Pages serves it at /<repo>/)
  base: './',
})
