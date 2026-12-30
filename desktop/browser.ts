import { app, BrowserWindow, WebContentsView } from 'electron'
import { createServer, type Server } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve, relative, isAbsolute } from 'node:path'

type Tab = { id: string; view: WebContentsView }
export type BrowserState = {
  open: boolean
  activeId?: string
  loading: boolean
  canBack: boolean
  canForward: boolean
  tabs: { id: string; url: string; title: string }[]
}
const blank =
  'data:text/html,<title>New tab</title><body style="background:#151518;color:#888;font:14px sans-serif;display:grid;place-items:center;height:100vh;margin:0">Open a page from the address bar or ask the agent.</body>'

export class Browsers {
  tabs = new Map<string, Tab>()
  activeId?: string
  rect: { x: number; y: number; width: number; height: number } | null = null
  visible = false
  server?: Server
  token = randomBytes(32).toString('hex')
  counter = 0
  constructor(
    private win: BrowserWindow,
    private emit: (s: BrowserState) => void,
    private workspace: () => string,
    private engineDir: string,
  ) {}
  state(): BrowserState {
    const active = this.activeId ? this.tabs.get(this.activeId) : undefined
    const wc = active?.view.webContents
    return {
      open: this.visible,
      activeId: this.activeId,
      loading: wc ? wc.isLoadingMainFrame() : false,
      canBack: wc?.navigationHistory.canGoBack() ?? false,
      canForward: wc?.navigationHistory.canGoForward() ?? false,
      tabs: [...this.tabs.values()].map((t) => ({
        id: t.id,
        url: t.view.webContents.getURL(),
        title: t.view.webContents.getTitle() || 'New tab',
      })),
    }
  }
  publish(show = false) {
    try {
      this.emit({ ...this.state(), open: show ? true : this.visible })
    } catch {}
  }
  private attach(tab: Tab) {
    if (!this.visible || !this.rect || this.activeId !== tab.id) return
    if (!this.win.contentView.children.includes(tab.view as any)) this.win.contentView.addChildView(tab.view)
    tab.view.setBounds(this.rect)
  }
  private detachAll() {
    for (const tab of this.tabs.values())
      if (this.win.contentView.children.includes(tab.view as any))
        this.win.contentView.removeChildView(tab.view)
  }
  private create(url?: string): Tab {
    const id = 'tab-' + ++this.counter
    const view = new WebContentsView({
      webPreferences: {
        partition: 'persist:station-browser',
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
      },
    })
    const tab: Tab = { id, view }
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    view.webContents.on('did-navigate', () => this.publish())
    view.webContents.on('did-navigate-in-page', () => this.publish())
    view.webContents.on('did-start-loading', () => this.publish())
    view.webContents.on('did-stop-loading', () => this.publish())
    view.webContents.on('page-title-updated', () => this.publish())
    view.webContents.on('destroyed', () => {
      if (this.tabs.get(id) === tab) this.tabs.delete(id)
    })
    this.tabs.set(id, tab)
    this.activeId = id
    this.attach(tab)
    void view.webContents.loadURL(url ? this.normalize(url) : blank).catch(() => {})
    this.publish()
    return tab
  }
  normalize(url: string) {
    const value = url.trim()
    if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
      const parsed = new URL(value)
      if (!['http:', 'https:', 'data:'].includes(parsed.protocol))
        throw Error('Only http, https and local addresses are allowed.')
      return parsed.href
    }
    return 'https://' + value
  }
  get(id?: string): Tab {
    const tab = id ? this.tabs.get(id) : this.activeId ? this.tabs.get(this.activeId) : undefined
    if (!tab) throw Error('No browser tab. Call browser_open first.')
    return tab
  }
  setRect(rect: { x: number; y: number; width: number; height: number } | null) {
    this.rect = rect && rect.width > 10 && rect.height > 10 ? rect : null
    this.visible = !!this.rect
    this.detachAll()
    if (this.visible && this.activeId) this.attach(this.get(this.activeId))
    this.publish()
  }
  relayout() {
    if (this.visible && this.rect && this.activeId) this.attach(this.get(this.activeId))
  }
  async open(url?: string, show = false) {
    const tab = this.create(url)
    if (show) this.publish(true)
    return { id: tab.id, url: tab.view.webContents.getURL(), title: tab.view.webContents.getTitle() }
  }
  async navigate(url: string, id?: string) {
    if (!id && !this.activeId) {
      const tab = this.create(url)
      await tab.view.webContents.loadURL(this.normalize(url)).catch(() => {})
      this.publish()
      return this.snapshot(tab)
    }
    const tab = this.get(id)
    await tab.view.webContents.loadURL(this.normalize(url))
    this.publish()
    return this.snapshot(tab)
  }
  async snapshot(tab?: Tab) {
    const target = tab ?? this.get()
    const wc = target.view.webContents
    const result: any = await wc.executeJavaScript(`(() => {
      const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim()
      const text = clean(document.body?.innerText || '').slice(0, 12000)
      const links = [...document.querySelectorAll('a[href]')].slice(0, 60).map(a => ({ text: clean(a.innerText || a.getAttribute('aria-label')).slice(0, 120), href: a.href }))
      const fields = [...document.querySelectorAll('input, textarea, select, [contenteditable="true"]')].slice(0, 60).map(el => ({
        tag: el.tagName.toLowerCase(), type: el.getAttribute('type') || '', name: el.getAttribute('name') || '', id: el.id || '',
        placeholder: el.getAttribute('placeholder') || '', label: clean(el.getAttribute('aria-label') || el.labels?.[0]?.innerText || ''),
      }))
      const headings = [...document.querySelectorAll('h1,h2,h3')].slice(0, 20).map(h => clean(h.innerText))
      return { title: document.title, url: location.href, text, links, fields, headings }
    })()`)
    return result
  }
  private finder(tab: Tab, selector?: string, text?: string) {
    return tab.view.webContents.executeJavaScript(`(() => {
      const selector = ${JSON.stringify(selector || '')}, text = ${JSON.stringify(text || '')};
      let el = selector ? document.querySelector(selector) : null;
      if (!el && text) {
        const wanted = text.toLowerCase();
        el = [...document.querySelectorAll('a, button, [role="button"], input[type="submit"], input[type="button"]')]
          .find(x => (x.innerText || x.getAttribute('aria-label') || x.value || '').toLowerCase().includes(wanted));
      }
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      return { tag: el.tagName.toLowerCase(), text: (el.innerText || el.value || el.getAttribute('aria-label') || '').slice(0, 160) };
    })()`)
  }
  async click(args: any) {
    const tab = this.get(args.tabId)
    const found: any = await this.finder(tab, args.selector, args.text)
    if (!found) throw Error('Element not found.')
    await tab.view.webContents.executeJavaScript(`(() => {
      const selector = ${JSON.stringify(args.selector || '')}, text = ${JSON.stringify(args.text || '')};
      let el = selector ? document.querySelector(selector) : null;
      if (!el && text) {
        const wanted = text.toLowerCase();
        el = [...document.querySelectorAll('a, button, [role="button"], input[type="submit"], input[type="button"]')]
          .find(x => (x.innerText || x.getAttribute('aria-label') || x.value || '').toLowerCase().includes(wanted));
      }
      el?.click();
    })()`)
    await new Promise((r) => setTimeout(r, 700))
    this.publish()
    return { clicked: found, url: tab.view.webContents.getURL(), title: tab.view.webContents.getTitle() }
  }
  async fill(args: any) {
    const tab = this.get(args.tabId)
    const wc = tab.view.webContents
    const found: any = await wc.executeJavaScript(`(() => {
      const selector = ${JSON.stringify(args.selector || '')}, label = ${JSON.stringify(args.label || '')};
      let el = selector ? document.querySelector(selector) : null;
      if (!el && label) {
        const wanted = label.toLowerCase();
        el = [...document.querySelectorAll('input, textarea, select, [contenteditable="true"]')].find(x =>
          (x.getAttribute('aria-label') || x.placeholder || x.name || x.id || x.labels?.[0]?.innerText || '').toLowerCase().includes(wanted));
      }
      if (!el) return null;
      el.scrollIntoView({ block: 'center' }); el.focus();
      return { tag: el.tagName.toLowerCase(), editable: el.isContentEditable === true };
    })()`)
    if (!found) throw Error('Field not found.')
    if (found.editable) await wc.insertText(String(args.text ?? ''))
    else
      await wc.executeJavaScript(`(() => {
        const selector = ${JSON.stringify(args.selector || '')};
        const el = selector ? document.querySelector(selector) : document.activeElement;
        if (!el) return;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(el, ${JSON.stringify(String(args.text ?? ''))}); else el.value = ${JSON.stringify(String(args.text ?? ''))};
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      })()`)
    return { filled: found, url: wc.getURL() }
  }
  async screenshot(args: any) {
    const tab = this.get(args.tabId)
    const requested = String(args.path || `browser-${tab.id}.png`)
    const root = resolve(this.workspace())
    const file = isAbsolute(requested) ? resolve(requested) : resolve(root, requested)
    if (relative(root, file).startsWith('..')) throw Error('Screenshot path must stay inside the workspace.')
    mkdirSync(join(file, '..'), { recursive: true })
    const image = await tab.view.webContents.capturePage()
    writeFileSync(file, image.toPNG())
    return { path: file }
  }
  async command(op: string, args: any = {}) {
    switch (op) {
      case 'open':
        return this.open(args.url, true)
      case 'navigate':
        return this.navigate(String(args.url || ''), args.tabId)
      case 'snapshot':
        return this.snapshot(args.tabId ? this.get(args.tabId) : undefined)
      case 'click':
        return this.click(args)
      case 'fill':
        return this.fill(args)
      case 'screenshot':
        return this.screenshot(args)
      case 'tabs':
        return this.state().tabs
      case 'close': {
        const tab = this.get(args.tabId)
        if (this.win.contentView.children.includes(tab.view as any))
          this.win.contentView.removeChildView(tab.view)
        tab.view.webContents.close()
        this.tabs.delete(tab.id)
        this.activeId = this.tabs.keys().next().value
        if (this.activeId) this.attach(this.get(this.activeId))
        this.publish()
        return { closed: tab.id }
      }
      case 'back':
        this.get(args.tabId).view.webContents.navigationHistory.goBack()
        this.publish()
        return this.state()
      case 'forward':
        this.get(args.tabId).view.webContents.navigationHistory.goForward()
        this.publish()
        return this.state()
      case 'reload':
        this.get(args.tabId).view.webContents.reload()
        this.publish()
        return this.state()
      case 'activate': {
        const tab = this.get(args.tabId)
        this.activeId = tab.id
        this.detachAll()
        this.attach(tab)
        this.publish()
        return this.state()
      }
      default:
        throw Error('Unknown browser operation.')
    }
  }
  async start() {
    if (this.server) return
    mkdirSync(this.engineDir, { recursive: true })
    this.server = createServer(async (req, res) => {
      const send = (code: number, body: unknown) => {
        res.writeHead(code, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      }
      try {
        if (req.method !== 'POST' || req.url !== '/command')
          return send(404, { ok: false, error: 'Not found' })
        const auth = req.headers.authorization || ''
        const given = Buffer.from(auth.replace(/^Bearer /, ''))
        if (
          given.length !== Buffer.from(this.token).length ||
          !timingSafeEqual(given, Buffer.from(this.token))
        )
          return send(401, { ok: false, error: 'Unauthorized' })
        let size = 0
        const chunks: Buffer[] = []
        for await (const chunk of req) {
          size += chunk.length
          if (size > 1_000_000) throw Error('Request too large')
          chunks.push(chunk)
        }
        const body = JSON.parse(Buffer.concat(chunks).toString() || '{}')
        send(200, { ok: true, result: await this.command(String(body.op), body.args ?? {}) })
      } catch (e) {
        send(200, { ok: false, error: e instanceof Error ? e.message : 'Browser operation failed.' })
      }
    })
    await new Promise<void>((resolveListen, reject) =>
      this.server!.once('error', reject).listen(0, '127.0.0.1', resolveListen),
    )
    const port = (this.server.address() as any).port
    const target = join(this.engineDir, 'browser.json')
    writeFileSync(target + '.tmp', JSON.stringify({ port, token: this.token }))
    const { renameSync } = await import('node:fs')
    renameSync(target + '.tmp', target)
  }
  close() {
    this.server?.closeAllConnections()
    this.server?.close()
    this.server = undefined
  }
}
export function browserAppName() {
  return app.getName()
}
