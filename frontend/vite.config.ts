import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    allowedHosts: true,
    // The Lab reads the region outlines from ../data/manifests (read only), one level above this app.
    fs: { allow: ['..'] },
  },
  build: {
    // three.js alone is over 500 kB minified; the split below keeps it in its own cached file.
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        // Libraries change far less often than app code, so a redeploy only re-downloads the app chunk.
        codeSplitting: {
          groups: [
            // React first: otherwise it is packed with three.js, its dependent, and every page downloads both.
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler|use-sync-external-store)[\\/]/, priority: 3 },
            { name: 'three', test: /node_modules[\\/](three|@react-three|postprocessing|three-stdlib|maath|camera-controls|troika-|meshline|stats-gl|detect-gpu|@monogrid|n8ao)/, priority: 2 },
            { name: 'vendor', test: /node_modules/, priority: 1 },
          ],
        },
      },
    },
  },
})
