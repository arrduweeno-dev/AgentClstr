import { createHash } from 'node:crypto'
import { createReadStream, existsSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import manifest from '../package.json' with { type: 'json' }
const { version } = manifest
const directory = join('release', `v${version}`)
const zipOnly = process.argv.includes('--zip-only')

const archive = `AgentClstr-${version}-win.zip`
const files = [
  ...(zipOnly ? [] : [`AgentClstr-Setup-${version}.exe`, `AgentClstr-${version}-portable.exe`]),
  archive,
  'win-unpacked/AgentClstr.exe',
  'win-unpacked/resources/app.asar',
  'win-unpacked/resources/engine/opencode.exe',
]
const lines = []
for (const file of files) {
  const path = join(directory, file)
  assert.ok(existsSync(path), `Missing ${path}`)
  assert.ok(statSync(path).size > 0)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  lines.push(`${hash.digest('hex')}  ${file}`)
  console.log(file, `${(statSync(path).size / 1048576).toFixed(1)} MiB`)
}
const entries = execFileSync('tar.exe', ['-tf', join(directory, archive)], { encoding: 'utf8' })
  .replaceAll('\\', '/')
  .split(/\r?\n/)
for (const file of files.slice(-3)) assert.ok(entries.includes(file.slice('win-unpacked/'.length)), file)
writeFileSync(join(directory, zipOnly ? 'SHA256SUMS-zip.txt' : 'SHA256SUMS.txt'), lines.join('\n') + '\n')
