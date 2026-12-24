import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react(), {
    name: 'quicknote-offline',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(path => /^assets\/.*\.(js|css)$/.test(path)).map(path => '/' + path)
      const assets = JSON.stringify(files)
      const version = createHash('sha256').update(assets).digest('hex').slice(0,16)
      const worker = readFileSync(new URL('./offline.js',import.meta.url),'utf8')
      this.emitFile({type:'asset',fileName:'sw.js',source:`self.assets = ${assets}\n` + worker.replace('__BUILD_ID__',version)})
    }
  }],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        ws: true,
        changeOrigin: true
      }
    }
  }
})
