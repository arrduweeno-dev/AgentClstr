import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, watch, rmSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import manifest from '../package.json' with { type: 'json' }

const root = mkdtempSync(join(tmpdir(), 'agentclstr-packaged-smoke-'))
const executable = resolve(
  process.env.AGENTCLSTR_EXE || `release/v${manifest.version}/win-unpacked/AgentClstr.exe`,
)
const child = spawn(executable, [`--user-data-dir=${root}`, '--remote-debugging-port=0'], {
  cwd: root,
  stdio: 'ignore',
})
let browser
try {
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      watcher.close()
      reject(new Error('Packaged window did not open its local debugging endpoint.'))
    }, 30000)
    const watcher = watch(root, () => {
      try {
        const [port, ws] = readFileSync(join(root, 'DevToolsActivePort'), 'utf8').trim().split(/\r?\n/)
        if (port && ws) {
          clearTimeout(timer)
          watcher.close()
          resolve(`ws://127.0.0.1:${port}${ws}`)
        }
      } catch {}
    })
  })
  browser = await chromium.connectOverCDP(endpoint)
  const page = browser.contexts()[0].pages()[0]
  await page.locator('.app').waitFor()
  if (!page.url().includes('resources/app.asar/app/index.html')) throw new Error('App is not packaged.')
  await page.locator('.status').getByText(`v${manifest.version}`, { exact: true }).waitFor()
  if (await page.locator('nav button[aria-label="Model intelligence"]').count())
    throw Error('Unexpected research button')
  await page.locator('nav button[aria-label="Models"]').click()
  await page.getByRole('button', { name: 'Test', exact: true }).click()
  await page.getByText('Test speed & availability').waitFor()
  await page.locator('nav button[aria-label="Agent & Chat"]').click()
  await page.locator('button[aria-label="Toggle browser"]').click()
  await page.locator('.browserpanel').waitFor()
  await page.screenshot({ path: '.local/browser.png' })
  console.log(`Packaged v${manifest.version} launched; model test selector and browser panel render.`)
} finally {
  if (browser) await browser.close()
  const exited = once(child, 'exit')
  spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true })
  await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))])
  try {
    if (existsSync(root)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch {}
}
