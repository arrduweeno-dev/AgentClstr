import { Store } from '../desktop/store'
import { Registry } from '../desktop/providers'
import { Harness } from '../desktop/harness'
import { join, resolve } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
async function main() {
  const db = new Store(mkdtempSync(join(tmpdir(), 'agentclstr-harness-')))
  const reg = new Registry(db, { seal: async () => Buffer.from(''), open: async () => '' }, () => {})
  await reg.register_provider('Local server', process.argv[2] || 'http://127.0.0.1:19452/v1', '', 'Local')
  const r = db.routes()[0]
  const exe = resolve('node_modules/@opencode/cli-windows-x64/bin/opencode.exe')
  let finish: () => void
  const finished = new Promise<void>((resolve) => (finish = resolve))
  let n = 0
  const h = new Harness(reg, exe, (k, v) => {
    if (k === 'error') console.log(k, v)
    if (k === 'event' && !n++) console.log('event', JSON.stringify(v).slice(0, 300))
    if (k === 'done') finish()
  })
  try {
    console.log(db.root, r?.model)
    await h.ensure()
    console.log(
      'config',
      JSON.stringify(await h.api('config'))
        .replaceAll(h.token, '***')
        .slice(0, 650),
    )
    console.log('models', JSON.stringify(await h.api('model')).slice(0, 550))
    console.log(
      'agents',
      (await h.api('agent')).data.map((a: any) => a.id),
    )
    const id = await h.send({
      key: r.key,
      pin: '',
      agent: 'chat',
      path: db.settings.workspace,
      text: 'Write a single short sentence about a mountain.',
      files: [],
    })
    await finished
    const view = await h.view(id)
    console.log(id, n, JSON.stringify(view).slice(0, 1250), db.stats())
    assert.ok(view.messages.some((m: any) => m.type === 'assistant' && m.content.some((c: any) => c.text)))
    const fork = await h.action(id, 'fork', null)
    console.log('branch', fork, JSON.stringify(await h.action(id, 'diff', null)).slice(0, 130))
    await h.close()
    await h.ensure()
    assert.ok((await h.view(fork)).messages.length)
    console.log('reopened')
  } finally {
    await h.close()
    db.db.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
