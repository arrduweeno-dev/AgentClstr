import { _electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'station-selector-'))
const ids = [
  'deepseek/deepseek-v4.1-flash-free',
  'deepseekv4.1:free',
  'deepseek-v4-1-flash-1017',
  'deepseek-v4.1-flash-1214',
]
const seen = []
const server = createServer(async (req, res) => {
  if (req.url === '/v1/models') {
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify({ data: ids.map((id) => ({ id, vision: true })) }))
  }
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = JSON.parse(raw)
  seen.push(body.model)
  if (raw.includes('activity.txt') && !raw.includes('"role":"tool"') && body.tools) {
    const tool = body.tools.find((t) => t.function?.name === 'write')
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const frame = (delta, finish_reason) =>
      `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`
    res.end(
      frame(
        {
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: 'call_write',
              type: 'function',
              function: {
                name: 'write',
                arguments: JSON.stringify({ path: 'activity.txt', content: 'one\ntwo\n' }),
              },
            },
          ],
        },
        null,
      ) +
        frame({}, 'tool_calls') +
        'data: [DONE]\n\n',
    )
    return
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.write('data: {"choices":[{"delta":{"content":"A token "}}]}\n\n')
  setTimeout(
    () =>
      res.end(
        'data: {"choices":[{"delta":{"content":"is a text unit."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      ),
    raw.includes('activity.txt') ? 1600 : 100,
  )
}).listen(0, '127.0.0.1')
await once(server, 'listening')
const app = await _electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  args: ['.', `--user-data-dir=${root}`],
})
try {
  const p = await app.firstWindow()
  p.setDefaultTimeout(9000)
  await p.locator('.hero').waitFor()
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: '.local/setup.png', animations: 'disabled' })
  await p.getByText('Skip setup').click()
  await p.getByRole('button', { name: 'Connect provider', exact: true }).first().click()
  await p.getByLabel('Find provider').fill('deepinfra')
  await p.locator('.provider-results button').click()
  assert.equal(
    await p.getByLabel('Authorized API base URL').inputValue(),
    'https://api.deepinfra.com/v1/openai',
  )
  await p.getByText('Preview public models without a key').waitFor()
  await p.locator('input[type=password]').fill('dummy')
  await p.getByLabel('Find provider').fill('together.ai')
  await p.locator('.provider-results button').click()
  assert.equal(await p.locator('input[type=password]').inputValue(), '')
  assert.equal(await p.getByText('Preview public models without a key').count(), 0)
  await p.keyboard.press('Escape')
  await p.evaluate(
    (base) => window.station.call('connect', { adapter: 'Local server', base, name: 'Fixture' }),
    `http://127.0.0.1:${server.address().port}/v1`,
  )
  await p.keyboard.press('Control+m')
  await p.locator('.modelrow').first().waitFor()
  assert.equal(await p.locator('.modelrow').count(), 3)
  await p.getByRole('button', { name: 'Test', exact: true }).click()
  await p.getByLabel('Select Fixture').check()
  await p.getByRole('button', { name: /Fixture.*selected/ }).click()
  await p.getByLabel(ids[1], { exact: true }).uncheck()
  await p.screenshot({ path: '.local/test-selection.png' })
  await p.getByRole('button', { name: 'Run test · 3' }).click()
  await p.getByText('Complete · 3 / 3').waitFor()
  assert.deepEqual(seen.sort(), ids.filter((_, i) => i !== 1).sort())
  await p.screenshot({ path: '.local/test-results.png' })
  await p.keyboard.press('Escape')
  await p.locator('.composer select').first().selectOption('build')
  await p
    .locator('.composer textarea')
    .fill('Create activity.txt with the words one and two on separate lines.')
  await p.getByRole('button', { name: 'Send', exact: true }).click()
  const mascot = p.locator('.messages [role="status"] .swimmer')
  await mascot.waitFor()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const animations = () =>
    mascot.evaluate((el) => el.getAnimations({ subtree: true }).map((a) => a.animationName))
  assert.ok((await animations()).includes('squid-swim'))
  assert.ok((await animations()).includes('squid-roll'))
  await p.emulateMedia({ reducedMotion: 'reduce' })
  assert.deepEqual(await animations(), [])
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.getByText('Used 1 Write').waitFor()
  await p.getByText('activity.txt').first().waitFor()
  await p.getByText('Waiting for approval', { exact: true }).waitFor()
  await p.getByRole('button', { name: 'Allow once', exact: true }).click()
  await p.getByText('Generating…', { exact: true }).waitFor()
  await p.screenshot({ path: '.local/generating.png' })
  await mascot.waitFor({ state: 'detached' })
  await p.screenshot({ path: '.local/activity.png' })
  await p.locator('.modelbutton').click()
  await p.getByText('Recommended free').waitFor()
  await p.getByText('Select other model').waitFor()
  await p.screenshot({ path: '.local/recommended.png' })
  await p.getByRole('button', { name: /Select other model/ }).click()
  await p.locator('.modal .modelrow').first().waitFor()
  console.log(
    'Activity: grouped tool summary and file card render after a real tool call.',
    'Selector: 4 routes grouped into 3 models, deselected one, verified 3 exact wire IDs and completion.',
  )
} finally {
  await app.close()
  server.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
}
