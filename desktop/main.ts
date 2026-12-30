import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  safeStorage,
  shell,
  Menu,
  session,
  nativeImage,
} from 'electron'
import { join, basename, extname } from 'node:path'
import { existsSync, statSync, readFileSync, appendFileSync, copyFileSync, writeFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Store } from './store'
import { Benchmarks } from './benchmark'
import { claudeResponse, showClaude, forgetClaude } from './claude'
import { Registry, uid } from './providers'
import { Harness } from './harness'
import { Queue, type Attachment } from './media'
import { adapters, webSites, policies, type Settings, type Snapshot } from '../shared/core'
import { Browsers } from './browser'

app.setName('AgentClstr')
app.setAppUserModelId('org.agentclstr.station')
const profile = app.commandLine.getSwitchValue('user-data-dir')
if (profile) app.setPath('userData', profile)
const root = app.getPath('userData')
const crash = (line: string) => {
  try {
    appendFileSync(join(root, 'station.log'), new Date().toISOString() + ' ' + line + '\n')
  } catch {}
}
process.on('uncaughtException', (e) => {
  crash(e.name + ' ' + e.stack?.split('\n')[1])
  dialog.showErrorBox('AgentClstr', 'A desktop error occurred. See station.log in ' + root)
})
process.on('unhandledRejection', (e) => crash('Rejected: ' + (e instanceof Error ? e.name : 'unknown')))
let win: BrowserWindow, db: Store, reg: Registry, h: Harness, queue: Queue
let benchmarks: Benchmarks
let browsers: Browsers
let closing = false,
  shut = false,
  sending = false
const files = new Map<string, Attachment>()
const emit = (k: string, a?: any) => {
  if (win && !win.isDestroyed() && !closing) win.webContents.send('notify', k, a)
}
const change = () => emit('change')
const mime: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  pdf: 'application/pdf',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
  flac: 'audio/flac',
  txt: 'text/plain',
}
function attach(path: string) {
  if (statSync(path).size > 20 * 1024 * 1024) throw Error('Attachments must be at most 20 MB.')
  if (files.size >= 24) throw Error('Remove attachments before adding more.')
  const id = uid(),
    name = basename(path),
    type = mime[extname(path).slice(1).toLowerCase()] || 'text/plain'
  files.set(id, { id, name, mime: type, bytes: readFileSync(path) })
  return { id, name }
}
// Give the provider an expanded canvas and an explicit editable border.
function expand(files: Record<string, Attachment>, sd: boolean) {
  const source = nativeImage.createFromBuffer(files.reference.bytes)
  const { width, height } = source.getSize()
  if (!width || !height || width * height > 12000000)
    throw Error('Use a PNG or JPEG under 12 megapixels to extend the canvas.')
  const x = Math.ceil(width / 4),
    y = Math.ceil(height / 4),
    w = width + x * 2,
    h = height + y * 2
  const data = source.toBitmap(),
    canvas = Buffer.alloc(w * h * 4, sd ? 255 : 0),
    mask = Buffer.alloc(w * h * 4, sd ? 255 : 0)
  for (let row = 0; row < height; row++) {
    const off = ((row + y) * w + x) * 4
    data.copy(canvas, off, row * width * 4, (row + 1) * width * 4)
    mask.fill(sd ? Buffer.from([0, 0, 0, 255]) : 255, off, off + width * 4)
  }
  for (const [k, buf] of [
    ['reference', canvas],
    ['mask', mask],
  ] as const) {
    files[k] = {
      id: uid(),
      mime: 'image/png',
      name: k + '.png',
      bytes: nativeImage.createFromBitmap(buf, { width: w, height: h }).toPNG(),
    }
  }
}
async function pick(kind: string) {
  const list: Record<string, string[]> = {
    image: ['png', 'jpg', 'jpeg', 'webp'],
    audio: ['wav', 'mp3', 'm4a', 'ogg', 'flac', 'webm'],
  }
  const res = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: list[kind] ? [{ name: kind, extensions: list[kind] }] : [],
  })
  if (res.canceled) return
  const path = res.filePaths[0]
  if (kind === 'keys') {
    if (statSync(path).size > 2000000) throw Error('Import files must be under 2 MB.')
    return reg.stage(readFileSync(path, 'utf8'))
  }
  return attach(path)
}
function snapshot(): Snapshot {
  return {
    settings: db.settings,
    providers: db.providers(),
    routes: db.routes(),
    threads: db.threads(),
    stats: db.stats(),
    jobs: db.jobs(),
    reports: db.reports(),
    busy: [...reg.active, ...h.running.keys()],
    engine: h.info(),
    config: h.config,
    root,
    activity: db.all('SELECT * FROM activity ORDER BY rowid DESC LIMIT 150'),
  }
}
function settings(next: Partial<Settings>) {
  const s = { ...db.settings, ...next }
  if (
    'assets' in next ||
    'workspaces' in next ||
    !Object.keys(next).every((k) => Object.hasOwn(db.settings, k))
  )
    throw Error('Use the folder picker.')
  if (s.workspace !== db.settings.workspace && !s.workspaces.includes(s.workspace))
    throw Error('Select a workspace from disk.')
  if (
    !policies.includes(s.policy) ||
    !['Ask', 'Deny'].includes(s.shell) ||
    !['Allow', 'Ask'].includes(s.reads) ||
    typeof s.paid !== 'boolean' ||
    typeof s.fullAccess !== 'boolean'
  )
    throw Error('Invalid policy')
  if (
    s.limits.length !== 4 ||
    !s.limits.every((v, i) => Number.isFinite(v) && v > 0 && (!i || v > s.limits[i - 1]))
  )
    throw Error('Enter four increasing positive speeds.')
  db.save(next)
}
async function dispatch(op: string, x: any = {}): Promise<any> {
  switch (op) {
    case 'snapshot':
      return snapshot()
    case 'testState':
      return benchmarks.state
    case 'stopTests':
      benchmarks.cancel()
      return
    case 'startTests':
      void benchmarks.start(x.ids).catch(() => emit('error', 'Test stopped unexpectedly. Check diagnostics.'))
      return benchmarks.state
    case 'window':
      if (x === 'min') win.minimize()
      if (x === 'max') win.isMaximized() ? win.unmaximize() : win.maximize()
      if (x === 'close') win.close()
      return
    case 'settings':
      settings(x)
      break
    case 'pick':
      return pick(x)
    case 'discard':
      files.delete(x)
      return
    case 'stage':
      return reg.stage(x)
    case 'clearImport':
      reg.pending.clear()
      return
    case 'previewModels': {
      if (typeof x !== 'string' || !Object.hasOwn(adapters, x) || !adapters[x].publicList)
        throw Error('Select a provider with a public catalog.')
      const routes = await reg.fetch_models({ id: 'preview', name: x, adapter: x, base: adapters[x].base })
      return routes.map(r => r.model).sort()
    }
    case 'connect':
      await reg.register_provider(x.adapter, x.base, x.key || '', x.name || '', x.ref, !!x.declaredFree)
      break
    case 'account':
      await reg.connectAccount()
      break
    case 'claudeWeb':
      showClaude(win)
      await reg.connectClaude()
      break
    case 'speech':
      await reg.connectSpeech()
      break
    case 'music': {
      const p = db.get('providers', x)
      if (p?.adapter !== 'ElevenLabs') throw Error('Select an ElevenLabs connection.')
      db.put('providers', x, { ...p, music: !p.music })
      await reg.refresh(x)
      break
    }
    case 'remove':
      if (h.running.size || queue.jobs.size || benchmarks.state.active)
        throw Error('Finish running jobs before disconnecting.')
      if (x === 'claude-web') await forgetClaude()
      reg.remove(x)
      break
    case 'refresh':
      for (const p of db.providers()) if (!x.id || x.id === p.id) await reg.refresh(p.id)
      break
    case 'claudeHandoff':
      if (typeof x !== 'string') throw Error('Expected a text draft.')
      if (x.trim()) clipboard.writeText(x)
      await shell.openExternal(webSites.Claude)
      return
    case 'site':
      if (Object.hasOwn(webSites, x)) await shell.openExternal(webSites[x])
      return
    case 'external': {
      const url = new URL(String(x))
      if (!['http:', 'https:'].includes(url.protocol))
        throw Error('Only http(s) links can be opened externally.')
      await shell.openExternal(url.href)
      return
    }
    case 'folder': {
      const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })
      if (!r.canceled) {
        const path = r.filePaths[0]
        if (x === 'assets') db.save({ assets: path })
        else
          db.save({
            workspace: path,
            workspaces: [...new Set([...db.settings.workspaces, db.settings.workspace, path])],
          })
        change()
        return path
      }
      return
    }
    case 'open': {
      const path = x === 'config' ? h.config : x === 'assets' ? db.settings.assets : root
      if (!existsSync(path)) throw Error('Folder will be created with your first output.')
      if (x === 'config') {
        shell.showItemInFolder(path)
        return
      }
      const err = await shell.openPath(path)
      if (err) throw Error(err)
      return
    }
    case 'config': {
      const out = await dialog.showSaveDialog(win, { defaultPath: 'AgentClstr.json' })
      if (out.filePath) {
        const { workspaces, workspace, system, assets, ...prefs } = db.settings
        const providers = db.providers().map((p) => ({ adapter: p.adapter, origin: new URL(p.base).origin }))
        writeFileSync(
          out.filePath,
          JSON.stringify({ prefs: { ...prefs, selections: {}, favorites: [] }, providers }, null, 2),
        )
      }
      return
    }
    case 'git': {
      const cwd = db.settings.workspace
      const git = (args: string[]) =>
        promisify(execFile)('git', ['-c', 'core.fsmonitor=false', '--no-pager', ...args], {
          cwd,
          timeout: 10000,
          windowsHide: true,
          maxBuffer: 2e6,
        })
      try {
        return (
          (await git(['status', '-sb'])).stdout +
          '\n' +
          (await git(['diff', '--no-ext-diff', '--no-textconv'])).stdout
        )
      } catch {
        return 'No Git status available. Select a repository and ensure Git is installed.'
      }
    }
    case 'send': {
      if (sending) throw Error('Another turn is starting.')
      sending = true
      try {
        const attached = x.files.map((id: string) => {
          const f = files.get(id)
          if (!f) throw Error('Attach the file again.')
          return { name: f.name, uri: `data:${f.mime};base64,${f.bytes.toString('base64')}` }
        })
        const id = await h.send({ ...x, files: attached })
        x.files.forEach((f: string) => files.delete(f))
        return id
      } finally {
        sending = false
      }
    }
    case 'view':
      return h.view(x)
    case 'session': {
      const v = await h.action(x.id, x.op, x.arg)
      change()
      return v
    }
    case 'browser': {
      if (x?.rect === null) browsers.setRect(null)
      else if (x?.rect) browsers.setRect(x.rect)
      else if (x?.op === 'nav') await browsers.command(x.action, x.args ?? {})
      else if (x?.op) await browsers.command(x.op, x.args ?? {})
      return browsers.state()
    }
    case 'mcpAction': {
      await h.ensure()
      if (x.action === 'connect') await h.api(`experimental/mcp/${encodeURIComponent(x.name)}/connect`, {})
      else if (x.action === 'disconnect')
        await h.api(`experimental/mcp/${encodeURIComponent(x.name)}/disconnect`, {})
      else if (x.action === 'addRemote')
        await h.api(`experimental/mcp/${encodeURIComponent(x.name)}`, { type: 'remote', url: x.url }, 'PUT')
      else if (x.action === 'remove')
        await h.api(`experimental/mcp/${encodeURIComponent(x.name)}`, undefined, 'DELETE')
      else throw Error('Unknown MCP action.')
      return dispatch('tools', {})
    }
    case 'tools': {
      await h.ensure()
      const q = '?location[directory]=' + encodeURIComponent(db.settings.workspace)
      const get = async (path: string) => {
        try {
          const v = await h.api(path)
          return v.data ?? v
        } catch {
          return []
        }
      }
      const [agents, skills, commands, mcp, plugins, searchProviders] = await Promise.all([
        get('agent' + q),
        get('skill' + q),
        get('command' + q),
        get('mcp' + q),
        get('plugin' + q),
        get('websearch/provider' + q),
      ])
      const list = (v: any) =>
        Array.isArray(v) ? v : Object.entries(v || {}).map(([name, x]: any) => ({ name, ...(x || {}) }))
      return {
        agent: list(agents)
          .filter((a: any) => !a.hidden)
          .map((a: any) => a.id || a.name),
        skill: list(skills).map((x: any) => ({
          id: x.id,
          name: x.name || x.id,
          description: x.description || '',
        })),
        command: list(commands).map((x: any) => x.name || x.id),
        mcp: list(mcp).map((x: any) => ({
          id: x.name || x.id,
          title: x.title || x.name || x.id,
          status:
            typeof x.status === 'object'
              ? x.status?.type || x.status?.status || 'unknown'
              : x.status || 'unknown',
          message: x.status?.message || '',
        })),
        plugin: list(plugins).map((x: any) => ({
          id: x.id || x.name,
          state: typeof x.state === 'object' ? x.state?.type || x.state?.status || '' : x.state || '',
        })),
        websearch: list(searchProviders).map((x: any) => x.name || x.id),
        browser: browsers?.state(),
      }
    }
    case 'generate': {
      const attach: Record<string, Attachment> = {}
      for (const k of ['audio', 'reference', 'mask'])
        if (files.has(x.files[k])) attach[k] = files.get(x.files[k])!
      if (x.options.outpaint && attach.reference && !x.options.upscale) {
        const r = reg.select(x.key, x.pin, x.kind)[0]
        if (r.controls?.includes('outpaint')) expand(attach, !!r.controls.includes('diffuse'))
      }
      const id = queue.add(x.key, x.pin, x.kind, x.prompt, x.options, attach)
      return id
    }
    case 'cancel':
      queue.cancel(x)
      return
    case 'asset':
    case 'save':
    case 'reveal': {
      const j = db.get('jobs', x)
      if (!j?.file || !existsSync(j.file)) throw Error('Output file was moved or removed.')
      if (op === 'asset') return { bytes: readFileSync(j.file), type: mime[extname(j.file).slice(1)] }
      if (op === 'reveal') return shell.showItemInFolder(j.file)
      const out = await dialog.showSaveDialog(win, { defaultPath: basename(j.file) })
      if (out.filePath) copyFileSync(j.file, out.filePath)
      return
    }
    default:
      throw Error('Unknown operation')
  }
  change()
}
async function stale() {
  if (!db.settings.autoRefresh || closing) return
  for (const p of db.providers())
    if (p.last && Date.now() - p.last > 86400000 && !closing) await reg.refresh(p.id)
}
async function launch() {
  db = new Store(root)
  reg = new Registry(
    db,
    {
      seal: async (text) => {
        if (!(await safeStorage.isAsyncEncryptionAvailable()))
          throw Error('Windows credential protection unavailable.')
        return safeStorage.encryptStringAsync(text)
      },
      open: async (b) => (await safeStorage.decryptStringAsync(b)).result,
    },
    change,
  )
  h = new Harness(
    reg,
    app.isPackaged
      ? join(process.resourcesPath, 'engine', 'opencode.exe')
      : join(app.getAppPath(), 'node_modules', '@opencode', 'cli-windows-x64', 'bin', 'opencode.exe'),
    emit,
    (id, model, body, signal) => claudeResponse(win, id, model, body, signal),
    process.execPath,
  )
  queue = new Queue(reg, change)
  benchmarks = new Benchmarks(reg, (run) => emit('tests', run))
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false))
  win = new BrowserWindow({
    width: 1330,
    height: 860,
    minWidth: 850,
    minHeight: 610,
    show: false,
    backgroundColor: '#0D0D0F',
    frame: false,
    title: 'AgentClstr',
    icon: join(__dirname, 'squid.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('render-process-gone', (_, info) => crash('Renderer ' + info.reason))
  win.webContents.on('context-menu', (_, p) => {
    if (p.isEditable || p.selectionText)
      Menu.buildFromTemplate([
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ]).popup()
  })
  ipcMain.handle('station', async (e, op, x) => {
    if (e.senderFrame !== win.webContents.mainFrame) return { error: 'Unauthorized' }
    try {
      return { result: await dispatch(op, x) }
    } catch (e) {
      const error = e instanceof Error ? e.message : 'Request failed'
      emit('error', error)
      return { error }
    }
  })
  browsers = new Browsers(
    win,
    (state) => emit('browser', state),
    () => db.settings.workspace,
    join(root, 'engine'),
  )
  await browsers.start().catch(() => {})
  win.on('resize', () => browsers?.relayout())
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => app.quit())
  await win.loadFile(join(__dirname, 'index.html'))
  setInterval(() => void stale(), 3600000).unref()
  setInterval(() => {
    for (const [ref, x] of reg.pending) if (x.expires < Date.now()) reg.pending.delete(ref)
  }, 60000).unref()
  void stale()
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    win?.restore()
    win?.focus()
  })
  app
    .whenReady()
    .then(launch)
    .catch((e) => {
      dialog.showErrorBox('AgentClstr startup', e.message)
      app.quit()
    })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', (e) => {
    if (!h || shut) return
    e.preventDefault()
    if (closing) return
    closing = true
    benchmarks.cancel()
    for (const id of queue.jobs.keys()) queue.cancel(id)
    const done = () => {
      if (shut) return
      shut = true
      browsers?.close()
      h.stopEngine()
      db.db.close()
      app.quit()
    }
    setTimeout(done, 3500).unref()
    void h.close().finally(done)
  })
}
