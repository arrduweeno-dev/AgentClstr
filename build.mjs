import { build } from 'esbuild'
import sharp from 'sharp'
import ico from 'png-to-ico'
import { mkdir, copyFile, writeFile, readFile, readdir } from 'node:fs/promises'
await mkdir('app', { recursive: true })
const common = {
  bundle: true,
  logLevel: 'info',
  minify: true,
  legalComments: 'eof',
  target: 'es2023',
  metafile: true,
}
const results = await Promise.all([
  build({
    ...common,
    entryPoints: ['desktop/main.ts', 'desktop/preload.ts'],
    outdir: 'app',
    platform: 'node',
    format: 'cjs',
    outExtension: { '.js': '.cjs' },
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['ui/main.tsx'],
    outfile: 'app/view.js',
    define: { 'process.env.NODE_ENV': '"production"' },
  }),
])
for (const f of ['index.html', 'style.css']) await copyFile('ui/' + f, 'app/' + f)
await copyFile('desktop/browser-mcp.cjs', 'app/browser-mcp.cjs')
for (const [font, to] of [
  ['inter', 'inter'],
  ['jetbrains-mono', 'mono'],
])
  await copyFile(
    `node_modules/@fontsource-variable/${font}/files/${font}-latin-wght-normal.woff2`,
    `app/${to}.woff2`,
  )
await sharp('art/squid.png').resize(256).png().toFile('app/squid.png')
await writeFile('art/agentclstr.ico', await ico('app/squid.png'))
const packages = new Set(['@fontsource-variable/inter', '@fontsource-variable/jetbrains-mono'])
for (const r of results)
  for (const input of Object.keys(r.metafile.inputs)) {
    const m = input.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)
    if (m) packages.add(m[1])
  }
let notices =
  'OpenCode CLI and client · MIT · Copyright (c) 2025 opencode\n' + (await readFile('LICENSE', 'utf8'))
for (const pkg of packages) {
  const path = `node_modules/${pkg}/`
  const file = (await readdir(path)).find((f) => /^licen[cs]e(\.|$)/i.test(f))
  if (file) notices += `\n\n${pkg}\n` + (await readFile(path + file, 'utf8'))
}
await writeFile('app/THIRD-PARTY.txt', notices)
