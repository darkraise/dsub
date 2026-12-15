import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'charts',
              test: /node_modules[\\/](recharts|d3-|victory-vendor|@reduxjs|immer|react-redux|redux)/,
            },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            // Logo paths change rarely; a chunk of their own stays cached across app releases.
            { name: 'logos', test: /node_modules[\\/]simple-icons[\\/]|src[\\/]subscriptions[\\/](brands|catalog)\.ts/ },
          ],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:' + (loadEnv(mode, process.cwd(), 'PORT').PORT || 3001),
        changeOrigin: false,
      },
    },
    fs: {
      deny: [
        '.env',
        '.env.*',
        '**/*.{crt,pem,sqlite,sqlite-*,db,db-*}',
        '**/.git/**',
        '**/data/**',
      ],
    },
    watch: { ignored: ['**/.npm-cache/**', '**/data/**'] },
  },
}))
