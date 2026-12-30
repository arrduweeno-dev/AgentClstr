import { _electron as electron, chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { watch, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import manifest from '../package.json' with { type: 'json' }
const packaged = process.argv.includes('--packaged')
const root = mkdtempSync(join(tmpdir(), 'agentclstr-e2e-'))
const out = resolve('.local')
mkdirSync(out, { recursive: true })
const errors = []
async function start() {
  if (packaged) {
    const portPath = join(root, 'DevToolsActivePort')
    rmSync(portPath, { force: true })
    const exe = join(
      'release',
      `v${manifest.version}`,
      process.argv.includes('--portable')
        ? `AgentClstr-${manifest.version}-portable.exe`
        : 'win-unpacked/AgentClstr.exe',
    )
    const proc = spawn(resolve(exe), [`--user-data-dir=${root}`, '--remote-debugging-port=0'], {
      cwd: root,
      stdio: 'ignore',
    })
    const exit = once(proc, 'exit')
    try {
      const endpoint = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          watcher.close()
          reject(Error('No debugging endpoint from packaged window'))
        }, 45000)
        function ready() {
          let port, ws
          try {
            ;[port, ws] = readFileSync(portPath, 'utf8').trim().split(/\r?\n/)
          } catch {
            return
          }
          if (ws) {
            clearTimeout(timer)
            watcher.close()
            resolve(`ws://127.0.0.1:${port}${ws}`)
          }
        }
        const watcher = watch(root, ready)
        ready()
      })
      const browser = await chromium.connectOverCDP(endpoint)
      const context = browser.contexts()[0]
      const p = context.pages()[0] ?? (await context.waitForEvent('page', { timeout: 20000 }))
      p.on('pageerror', (e) => {
        console.error(e)
        errors.push(e)
      })
      p.setDefaultTimeout(14000)
      await p.waitForURL(/app\.asar\/app\/index\.html/)
      return {
        p,
        app: {
          packaged: true,
          resize: (width, height) => p.setViewportSize({ width, height }),
          close: async () => {
            if (!p.isClosed())
              await p
                .locator('.window.close')
                .click({ timeout: 3000 })
                .catch(() => proc.kill())
            await exit
            await browser.close()
          },
        },
      }
    } catch (e) {
      proc.kill()
      throw e
    }
  }
  const app = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: ['.', `--user-data-dir=${root}`],
    timeout: 20000,
  })
  const p = await app.firstWindow({ timeout: 10000 })
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => {
    console.error(e)
    errors.push(e)
  })
  return {
    app: {
      packaged: await app.evaluate(({ app }) => app.isPackaged),
      resize: (w, h) =>
        app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setSize(w, h), [w, h]),
      close: () => app.close(),
    },
    p,
  }
}
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const snap = (p, s) => p.screenshot({ path: join(out, s + '.png') })
async function run() {
  const { app, p } = await start()
  try {
    await p.locator('.hero').waitFor()
    await p.evaluate(() => document.fonts.ready)
    await snap(p, 'welcome')
    console.log('Welcome', await p.title(), p.url())
    assert.equal(app.packaged, packaged)
    await app.resize(880, 640)
    await snap(p, 'small')
    await btn(p, 'Get started').click()
    await btn(p, 'Connect provider').click()
    await p.locator('.modal select').first().selectOption('Local server')
    await p
      .getByLabel('Authorized API base URL', { exact: true })
      .fill(process.env.TEST_BASE || 'http://127.0.0.1:19452/v1')
    await p.locator('input[type=password]').fill('local-ephemeral-test-value')
    await btn(p, 'Connect & discover').click()
    await p.getByText('1 model', { exact: true }).first().waitFor()
    await snap(p, 'connection')
    for (let i = 0; i < 2; i++) await btn(p, 'Continue').click()
    await btn(p, 'Enter station').click()
    await p.keyboard.press('Control+m')
    await p.locator('.modelrow').first().waitFor()
    await snap(p, 'models')
    await p.locator('.modelrow .choose').first().click()
    await app.resize(1220, 800)
    await p.locator('.composer textarea').fill('Please write one short sentence about a forest.')
    await btn(p, 'Send').click()
    await p.locator('.messages .markdown').first().waitFor({ timeout: 45000 })
    await p.locator('.messages .spin').waitFor({ state: 'hidden' })
    console.log('Live reply', (await p.locator('.messages .markdown').first().innerText()).slice(0, 90))
    await snap(p, 'chat')
    await btn(p, 'Performance').click()
    await p
      .getByText(/tok\/s/)
      .first()
      .waitFor()
    await snap(p, 'performance')
    for (const name of [
      'Image & Video',
      'TTS & Music',
      'History',
      'Settings',
      'Providers',
      'Models',
      'Favorites',
      'Diagnostics',
    ])
      await btn(p, name).first().click()
    await p.keyboard.press('Control+k')
    await p.locator('.palette input').fill('forest')
    await p.locator('.palette button').filter({ hasText: 'forest' }).first().waitFor()
    await p.locator('.palette input').press('Enter')
    await p.locator('.messages .markdown').first().waitFor()
    await btn(p, 'Providers').first().click()
    await btn(p, 'Connect provider').click()
    await btn(p, 'Use Windows Speech · offline').click()
    await p.getByText('Windows Speech', { exact: true }).first().waitFor()
    await btn(p, 'TTS & Music').click()
    await p.locator('.studio textarea').fill('Welcome to AgentClstr. This is a local speech test.')
    await btn(p, 'Generate speech').click()
    await p.locator('audio').waitFor()
    await p.waitForFunction(() => document.querySelector('audio')?.duration > 0)
    await p.waitForFunction(() =>
      document
        .querySelector('canvas')
        ?.getContext('2d')
        .getImageData(0, 0, 800, 170)
        .data.some((v) => v > 0),
    )
    console.log('Generated WAV duration', await p.locator('audio').evaluate((a) => a.duration))
    await snap(p, 'speech')
    if (process.argv.includes('--image')) {
      await btn(p, 'Providers').first().click()
      await btn(p, 'Connect provider').click()
      await p.locator('.modal select').first().selectOption('Stable Diffusion WebUI')
      await p.getByLabel('Authorized API base URL', { exact: true }).fill('http://127.0.0.1:19453/sdapi/v1')
      await btn(p, 'Connect & discover').click()
      await p.getByText('Stable Diffusion WebUI', { exact: true }).first().waitFor()
      await btn(p, 'Image & Video').click()
      await p
        .locator('.studio textarea')
        .fill('A mountain range in golden light, autumn pines, ink illustration.')
      await p.locator('.field').filter({ hasText: 'Sampling steps' }).locator('input').fill('1')
      await p.locator('.field').filter({ hasText: 'Prompt guidance' }).locator('input').fill('1')
      await btn(p, 'Generate image').click()
      await btn(p, 'TTS & Music').click()
      await p.locator('audio').waitFor()
      await btn(p, 'Image & Video').click()
      await p.waitForFunction(() => document.querySelector('.output img')?.naturalWidth > 0, undefined, {
        timeout: 60000,
      })
      console.log(
        'Generated image',
        await p.locator('.output img').evaluate((img) => [img.naturalWidth, img.naturalHeight]),
      )
      await snap(p, 'image')
    }
    assert.deepEqual(errors, [])
  } catch (e) {
    await snap(p, 'failure')
    console.log((await p.locator('body').innerText()).slice(-800))
    throw e
  } finally {
    await app.close()
  }
  const secrets = readdirSync(join(root, 'vault'))
  assert.equal(secrets.length, 1)
  assert.ok(!readFileSync(join(root, 'vault', secrets[0])).includes('local-ephemeral-test-value'))
  assert.ok(!readFileSync(join(root, 'station.sqlite')).includes('local-ephemeral-test-value'))
  assert.ok(!readFileSync(join(root, 'engine', 'runtime.json')).includes('local-ephemeral-test-value'))
  const second = await start()
  try {
    await second.p.locator('.sideitem .grow').first().click()
    await second.p.locator('.messages .markdown').first().waitFor({ timeout: 20000 })
    await btn(second.p, 'Providers').first().click()
    const local = second.p.locator('.entry').filter({ hasText: 'Local server' })
    await btn(local, 'Refresh provider').click()
    await local.getByText(/Catalog refreshed/).waitFor()
    console.log('Restart, history, vault refresh passed')
    assert.deepEqual(errors, [])
  } finally {
    await second.app.close()
  }
}
await run()
