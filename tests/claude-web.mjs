import { _electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'station-bridge-'))
const app = await _electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  args: ['.', `--user-data-dir=${dir}`],
})
const page = await app.firstWindow()
page.setDefaultTimeout(21000)
try {
  const html = `<div contenteditable="true" class="ProseMirror"></div><button data-testid="send-button">Send</button>
    <script>
    const box=document.querySelector('.ProseMirror')
    let calls=0
    document.querySelector('button').onclick=()=>{
      const text=box.innerText;box.innerText=''
      const tag=text.match(/BEGIN-([a-f0-9]+)/)[1]
      let result
      if(!calls++) result='{"station_tool":"write","arguments":{"path":"bridge.txt","content":"approved"}}'
      else result=text.includes('"role":"tool"')?'Received harness tool result':'Missing tool result'
      const answer=document.createElement('div');answer.className='font-claude-response'
      answer.innerText='BEGIN-'+tag+'\\n'+result+'\\nEND-'+tag
      document.body.appendChild(answer)
    }
    </script>`
  await app.evaluate(({ session }, html) => {
    session
      .fromPartition('persist:station-claude')
      .protocol.handle('https', () => new Response(html, { headers: { 'content-type': 'text/html' } }))
  }, html)
  await page.getByText('Skip setup').click()
  await page.getByText('Connect provider', { exact: true }).click()
  await page.getByRole('button', { name: 'Accounts' }).click()
  await page.getByRole('button', { name: /I use Claude Free/ }).click()
  await page.locator('.composer select').first().selectOption('build')
  await page.locator('.composer textarea').fill('Create bridge.txt')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText('Allow once', { exact: true }).waitFor({ timeout: 10000 })
  assert.ok(!existsSync(join(dir, 'Workspace', 'bridge.txt')))
  await page.getByText('Allow once', { exact: true }).click()
  await page.locator('.markdown').filter({ hasText: 'Received harness tool result' }).waitFor()
  assert.equal(readFileSync(join(dir, 'Workspace', 'bridge.txt'), 'utf8').trim(), 'approved')
  console.log(
    'Passed: controlled web composer → validated write request → approval → real OpenCode file write → result returned to web composer → final answer.',
  )
} catch (e) {
  console.log(
    await app.evaluate(({ BrowserWindow }) =>
      Promise.all(
        BrowserWindow.getAllWindows().map((w) =>
          w.webContents.executeJavaScript('document.body.innerText.slice(-300)'),
        ),
      ),
    ),
  )
  console.log((await page.locator('body').innerText()).slice(-1100))
  throw e
} finally {
  await app.close()
}
