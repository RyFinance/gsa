import { build } from 'esbuild'
import { copyFileSync, mkdirSync } from 'node:fs'
mkdirSync('dist', { recursive: true })
await build({
  entryPoints: ['src/server.ts'],
  platform: 'node',
  format: 'esm',
  banner: { js: "import {createRequire} from 'node:module';const require=createRequire(import.meta.url)" },
  outfile: 'dist/server.mjs',
  bundle: true,
})
await build({
  entryPoints: { app: 'src/main.tsx', 'demo.worker': 'src/demo.worker.ts' },
  platform: 'browser',
  target: ['safari17'],
  outdir: 'dist',
  bundle: true,
  minify: true,
})
for (const f of ['index.html', 'style.css']) copyFileSync('src/' + f, 'dist/' + f)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
const deps = JSON.parse(readFileSync('package-lock.json')).packages
const notices = Object.entries(deps)
  .filter(([name, d]) => name && !d.dev)
  .map(([name, d]) => {
    const files = readdirSync(name).filter((f) => /^(licen[cs]e|notice)(\.|$)/i.test(f))
    return [
      name.slice(13) + ' ' + d.version + ' ' + d.license,
      ...files.map((f) => readFileSync(name + '/' + f, 'utf8')),
    ].join('\n')
  })
writeFileSync('dist/THIRD-PARTY.txt', notices.join('\n\n'))
