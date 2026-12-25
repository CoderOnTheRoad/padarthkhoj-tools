import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [],
  server: {
    // The project lives in a synced folder (my_drive) where file-change events
    // are unreliable, so Vite polls for changes instead. Dev server only —
    // this has no effect on `npm run build` or the GitHub Pages deployment.
    watch: { usePolling: true, interval: 300 },
  },
})
