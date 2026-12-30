import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, existsSync, writeFileSync, copyFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { OpenCode } from '@opencode/client'
import { countTokens } from 'gpt-tokenizer'
import { measure, rank, type Thread, type Route, type Provider } from '../shared/core'
import { Registry, HTTPFailure, connectionFailure } from './providers'
import { accountName, accountResponse, claudeName } from './account'

function protocol(p: Provider) {
  return p.adapter === 'Anthropic'
    ? 'anthropic'
    : p.adapter === 'OpenAI'
      ? 'openai/responses'
      : 'openai-compatible'
}
const moduleDir = (() => {
  try {
    return dirname(fileURLToPath(import.meta.url))
  } catch {
    return (globalThis as any).__dirname || process.cwd()
  }
})()
const rule = (action: string, effect: string, resource = '*') => ({ action, effect, resource })
const clean = (s: string) => s.replace(/\{(env|file):/g, '[$1:')
const privateDir = (s: string) => {
  mkdirSync(s, { recursive: true })
  return s
}
export class Timing {
  first?: number
  last?: number
  tokens?: number
  output = ''
  done = false
  buffer = ''
  summary = ''
  failed = false
  reasonTokens = 0
  constructor(public start = Date.now()) {}
  push(fragment: string) {
    this.buffer += fragment
    const lines = this.buffer.split('\n')
    this.buffer = lines.pop()!
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      if (line.slice(5).trim() === '[DONE]') {
        this.done = true
        continue
      }
      let d: any
      try {
        d = JSON.parse(line.slice(5))
      } catch {
        continue
      }
      if (
        d.error ||
        ['error', 'response.failed', 'response.incomplete'].includes(d.type) ||
        d.choices?.[0]?.finish_reason === 'error'
      )
        this.failed = true
      this.reasonTokens =
        d.usage?.completion_tokens_details?.reasoning_tokens ??
        d.response?.usage?.output_tokens_details?.reasoning_tokens ??
        this.reasonTokens
      if (d.type === 'response.reasoning_summary_text.delta' && typeof d.delta === 'string')
        this.summary += d.delta
      const t =
        d.choices?.[0]?.delta?.content ??
        d.delta?.text ??
        (d.type === 'response.output_text.delta' ? d.delta : null)
      if (t && typeof t === 'string') {
        this.last = Date.now()
        this.first ??= this.last
        this.output += t
      }
      this.tokens =
        d.usage?.completion_tokens ??
        d.usage?.output_tokens ??
        d.response?.usage?.output_tokens ??
        this.tokens
      if (['message_stop', 'response.completed'].includes(d.type) || d.choices?.[0]?.finish_reason)
        this.done = true
    }
  }
  sample() {
    return measure(
      this.start,
      this.first,
      this.last ?? Date.now(),
      this.tokens && this.tokens > this.reasonTokens
        ? this.tokens - this.reasonTokens
        : this.output
          ? countTokens(this.output)
          : undefined,
      !this.tokens || this.tokens <= this.reasonTokens,
    )
  }
}
type Turn = { routes: Route[]; effort?: string; error?: string; summary?: string; id: string; steps: number }
export class Harness {
  db = this.registry.db
  base = ''
  auth = ''
  token = randomBytes(32).toString('hex')
  running = new Map<string, Turn>()
  child?: ChildProcess
  server?: Server
  start?: Promise<void>
  fingerprint = ''
  controller?: AbortController
  config = join(this.db.root, 'engine', 'config', 'opencode.json')
  constructor(
    public registry: Registry,
    public exe: string,
    public emit: (kind: string, data?: any) => void,
    public webChat?: (id: string, model: string, body: any, signal: AbortSignal) => Promise<Response>,
    public hostExe: string = process.execPath,
  ) {
    privateDir(join(this.db.root, 'engine', 'config'))
    if (!existsSync(this.config))
      writeFileSync(
        this.config,
        JSON.stringify(
          { $schema: 'https://opencode.ai/config.json', mcp: { servers: {} }, agents: {}, commands: {} },
          null,
          2,
        ),
      )
  }
  info() {
    return this.base ? 'Connected' : this.start ? 'Starting' : 'Standby'
  }
  provider(r: Route): Provider {
    return this.db.get('providers', r.pid)
  }
  model(r: Route) {
    return { providerID: 'station-' + protocol(this.provider(r)).split('/')[0], id: 'm' + r.id }
  }
  async relay(req: IncomingMessage, res: ServerResponse) {
    const abort = new AbortController()
    res.on('close', () => {
      if (!res.writableFinished) abort.abort()
    })
    let turn: Turn | undefined
    try {
      if (
        req.method !== 'POST' ||
        req.headers.origin ||
        !(req.headers.authorization === `Bearer ${this.token}` || req.headers['x-api-key'] === this.token)
      )
        throw Error('Unauthorized request')
      let size = 0
      const chunks: Buffer[] = []
      for await (const b of req) {
        size += b.length
        if (size > 65e6) throw Error('Request too large')
        chunks.push(b)
      }
      const data = JSON.parse(Buffer.concat(chunks).toString())
      turn = [...this.running.values()].find((t) => 'm' + t.routes[0].id === data.model)
      if (!turn) throw Error('No active route')
      const primary = turn.routes[0],
        pkg = protocol(this.provider(primary))
      const endpoint =
        pkg === 'anthropic' ? '/messages' : pkg === 'openai/responses' ? '/responses' : '/chat/completions'
      if (req.url !== '/v1' + endpoint) throw Error('Unsupported model request')
      for (const route of turn.routes) {
        const p = this.provider(route)
        if (!p || protocol(p) !== pkg || !rank([route], this.db.settings, this.db.stats(), route.id).length)
          continue
        const t = new Timing()
        try {
          const body = { ...data, model: route.model }
          if (turn.effort && route.reasoning?.includes(turn.effort))
            body.reasoning = { ...body.reasoning, effort: turn.effort }
          if (pkg === 'openai/responses') {
            body.store = false
            if (body.reasoning && body.reasoning.effort !== 'none') body.reasoning.summary = 'auto'
          }
          if (
            pkg === 'openai-compatible' &&
            body.stream &&
            ['OpenRouter', 'Local server', 'LM Studio', 'Ollama', 'Groq', 'DeepSeek'].includes(p.adapter)
          )
            body.stream_options = { include_usage: true }
          const target = (p.adapter === 'Gemini' ? '/openai' : '') + endpoint
          const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(900000)])
          if (p.adapter === claudeName && ++turn.steps > 10)
            throw Error('Claude Web paused after ten requests. Review progress before continuing.')
          const upstream =
            p.adapter === claudeName && this.webChat
              ? await this.webChat(turn.id, route.model, body, signal)
              : p.adapter === accountName
                ? await accountResponse(route.model, body, signal)
                : await this.registry.request(p, target, {
                    method: 'POST',
                    body: JSON.stringify(body),
                    signal,
                  })
          res.writeHead(200, {
            'content-type': upstream.headers.get('content-type') || 'text/event-stream',
            'cache-control': 'no-store',
          })
          const decoder = new TextDecoder()
          for await (const chunk of upstream.body as any) {
            t.push(decoder.decode(chunk, { stream: true }))
            res.write(chunk)
          }
          t.push(decoder.decode() + '\n')
          res.end()
          if (!abort.signal.aborted && !t.failed && (t.done || !data.stream)) {
            if (p.adapter === 'OpenAI' && t.summary) turn.summary = t.summary
            this.db.record(
              route.id,
              [accountName, claudeName].includes(p.adapter)
                ? measure(t.start, undefined, Date.now())
                : t.sample(),
            )
            turn.error = undefined
          } else if (!abort.signal.aborted) this.db.event(route.id, 'Incomplete stream')
          this.emit('change')
          return
        } catch (e) {
          if (abort.signal.aborted) return
          if (p.adapter === claudeName) {
            turn.error = e instanceof Error ? e.message : 'Claude Web unavailable'
            this.db.event(route.id, 'Web session unavailable')
            break
          }
          const f = e instanceof HTTPFailure ? e : connectionFailure(e, undefined, res.headersSent)
          this.db.event(route.id, f.status, f.until, f.message)
          turn.error = `${p.name}: ${f.message}`
          if (res.headersSent || ![429, 402, 401, 403].includes(f.code ?? 0)) break
          // Only fail over on an explicit rejection before accepting response bytes.
        }
      }
      throw Error(turn.error || 'No eligible provider for this turn')
    } catch {
      if (!res.headersSent) res.writeHead(400, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          error: { message: turn?.error || 'Route unavailable. Review the provider and routing policy.' },
        }),
      )
    }
  }
  async boot() {
    if (!this.server) {
      this.server = createServer((q, r) => void this.relay(q, r))
      await new Promise<void>((resolve, reject) =>
        this.server!.once('error', reject).listen(0, '127.0.0.1', resolve),
      )
    }
    const port = (this.server.address() as any).port
    const s = this.db.settings
    const permissions = s.fullAccess
      ? []
      : [
          rule('*', 'ask'),
          ...['read', 'glob', 'grep'].map((x) => rule(x, s.reads.toLowerCase())),
          rule('read', 'deny', '*.env*'),
          rule('external_directory', 'deny'),
          rule('shell', s.shell.toLowerCase()),
          rule('generate_image', 'deny'),
          rule('generate_video', 'deny'),
        ]
    const providers: any = {}
    for (const r of this.db.routes()) {
      if (r.kind !== 'Chat' || r.missing) continue
      const p = this.provider(r),
        model = this.model(r)
      const prov = (providers[model.providerID] ??= {
        name: 'AgentClstr',
        package: '@opencode/ai/providers/' + protocol(p),
        settings: {
          baseURL: `http://127.0.0.1:${port}/v1`,
          apiKey: this.token,
          encoding: 'none',
          transport: 'http',
        },
        models: {},
      })
      prov.models[model.id] = {
        name: clean(r.name),
        capabilities: {
          tools: r.tools !== false,
          input: r.input?.filter((x) => ['text', 'audio', 'video', 'image', 'pdf'].includes(x)),
          output: ['text'],
        },
        limit: { context: r.context || 32768, output: Math.min(8192, Math.floor((r.context || 32768) / 3)) },
      }
    }
    const full = { permissions: [rule('*', 'allow')] }
    const engineRoot = join(this.db.root, 'engine')
    const browserScript = join(engineRoot, 'browser-mcp.cjs')
    const browserSource = join(moduleDir, 'browser-mcp.cjs')
    if (existsSync(browserSource)) copyFileSync(browserSource, browserScript)
    const haveBrowser = existsSync(browserScript)
    const config = {
      update: 'disable',
      share: 'disabled',
      warming: false,
      snapshots: true,
      permissions,
      agents: {
        ...(s.fullAccess ? { build: full, general: full } : {}),
        chat: {
          ...(s.fullAccess ? full : {}),
          mode: 'primary',
          description: 'General-purpose agent with OpenCode tools',
          system: 'You are a helpful assistant. Use tools when they would help.',
        },
        specialist: {
          ...(s.fullAccess ? full : {}),
          mode: 'primary',
          description: 'User-defined assistant',
          system: clean(s.system || 'You are a helpful specialist.'),
        },
        title: { disabled: true },
      },
      ...(haveBrowser
        ? {
            mcp: {
              servers: {
                browser: {
                  type: 'local',
                  command: [this.hostExe, browserScript],
                  codemode: false,
                  environment: {
                    ELECTRON_RUN_AS_NODE: '1',
                    STATION_BROWSER_CONFIG: join(engineRoot, 'browser.json'),
                  },
                },
              },
            },
          }
        : {}),
      providers,
    }
    const content = JSON.stringify(config)
    if (this.base && (this.fingerprint === content || this.running.size)) return
    this.stopEngine()
    const root = privateDir(join(this.db.root, 'engine')),
      home = privateDir(join(root, 'home'))
    const pass = randomBytes(32).toString('hex')
    const file = join(root, 'runtime.json')
    writeFileSync(file, content)
    const env: NodeJS.ProcessEnv = {}
    for (const [k, v] of Object.entries(process.env))
      if (v && /(_API_KEY|_AUTH_TOKEN|_ACCESS_TOKEN|_TOKEN|_SECRET)$/.test(k)) env[k] = v
    for (const k of [
      'SystemRoot',
      'PATH',
      'COMSPEC',
      'WINDIR',
      'TEMP',
      'TMP',
      'ProgramFiles',
      'ProgramFiles(x86)',
      'PATHEXT',
      'NUMBER_OF_PROCESSORS',
      'PROCESSOR_ARCHITECTURE',
      'APPDATA',
      'LOCALAPPDATA',
      'ProgramData',
    ])
      env[k] = process.env[k]
    Object.assign(env, {
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: root,
      XDG_DATA_HOME: join(root, 'data'),
      XDG_STATE_HOME: join(root, 'state'),
      XDG_CACHE_HOME: join(root, 'cache'),
      OPENCODE_CONFIG_DIR: join(root, 'config'),
      OPENCODE_CONFIG: file,
      OPENCODE_PASSWORD: pass,
      OPENCODE_CONFIG_PROJECT_DISABLE: '1',
      OPENCODE_DISABLE_CLAUDE_CODE: '1',
      OPENCODE_DISABLE_MODELS_FETCH: '1',
    })
    const proc = spawn(this.exe, ['serve', '--stdio', '--port', '0'], { cwd: home, windowsHide: true, env })
    this.child = proc
    proc.stderr.resume()
    proc.once('exit', () => {
      if (this.child === proc) {
        this.base = ''
        this.controller?.abort()
        this.emit('change')
      }
    })
    this.base = await new Promise<string>((resolve, reject) => {
      const fail = () => {
        clearTimeout(timer)
        reject(Error('OpenCode did not start. Check the engine executable and config.'))
      }
      const timer = setTimeout(() => {
        proc.kill()
        fail()
      }, 30000)
      proc.once('error', fail)
      proc.once('exit', fail)
      let text = ''
      proc.stdout.on('data', (d) => {
        text += d
        const u = text.match(/"url":"(http:\/\/127\.0\.0\.1:\d+)"/)
        if (u) {
          clearTimeout(timer)
          resolve(u[1])
        }
      })
    })
    this.auth = 'Basic ' + Buffer.from('opencode:' + pass).toString('base64')
    this.fingerprint = content
    this.controller = new AbortController()
    const client = OpenCode.make({ baseUrl: this.base, headers: { authorization: this.auth } })
    const signal = this.controller.signal
    void (async () => {
      for await (const e of client.event.subscribe({ signal })) {
        if (
          e.type === 'session.text.delta' ||
          e.type === 'permission.asked' ||
          e.type === 'session.tool.called' ||
          e.type === 'session.tool.success'
        )
          this.emit('event', e)
      }
    })().catch(() => {})
    this.emit('change')
  }
  async ensure() {
    if (!this.start)
      this.start = this.boot().finally(() => {
        this.start = undefined
      })
    await this.start
  }
  async api(path: string, body?: any, method = body === undefined ? 'GET' : 'POST') {
    const res = await fetch(this.base + '/api/' + path, {
      method,
      headers: { authorization: this.auth, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
    })
    const text = await res.text()
    if (!res.ok) {
      const msg = text.replaceAll(this.token, '[private]').slice(0, 260)
      throw Error(`OpenCode ${res.status}: ${msg}`)
    }
    return text ? JSON.parse(text) : {}
  }
  thread(id: string): Thread {
    const th = this.db.get('threads', id)
    if (!th) throw Error('Session not found')
    return th
  }
  async send(input: any) {
    const { key, pin, agent, path, text, effort, files, skills } = input
    if (![this.db.settings.workspace, ...this.db.settings.workspaces].includes(path))
      throw Error('Select a workspace first.')
    if (!existsSync(path)) throw Error('Workspace no longer exists.')
    const routes = this.registry.select(key, pin, 'Chat')
    if (pin || this.db.settings.policy !== 'Auto fallback') routes.splice(1)
    if (this.running.size) throw Error('Wait for the current agent turn or stop it first.')
    await this.ensure()
    const model = this.model(routes[0])
    let th: Thread
    if (input.id) {
      th = this.thread(input.id)
      if (th.path !== path) throw Error('Workspace changed. Start a new conversation.')
      if (th.agent !== agent) await this.api(`session/${th.id}/agent`, { agent })
      if (th.rid !== routes[0].id) await this.api(`session/${th.id}/model`, { model })
    } else {
      const title = text.trim().slice(0, 64) || 'New conversation'
      const created = await this.api('session', { location: { directory: path }, title, model, agent })
      th = { id: created.data.id, path, title, updated: Date.now(), agent, rid: routes[0].id }
    }
    const id = th.id
    Object.assign(th, { updated: Date.now(), agent, rid: routes[0].id })
    this.db.put('threads', id, th)
    this.running.set(id, { routes, effort, id, steps: 0 })
    this.emit('change')
    try {
      const cmd = text.match(/^\/([\w:-]+)(?:\s+([\s\S]*))?$/)
      const skillRefs = Array.isArray(skills)
        ? skills.filter((x: any) => typeof x === 'string').map((id: string) => ({ id }))
        : []
      if (text === '/compact') await this.api(`session/${id}/compact`, {})
      else if (cmd) await this.api(`session/${id}/command`, { name: cmd[1], text: cmd[2] ?? '', files })
      else
        await this.api(`session/${id}/prompt`, {
          text,
          files,
          ...(skillRefs.length ? { skills: skillRefs } : {}),
        })
      void this.finish(id)
    } catch (e) {
      this.running.delete(id)
      this.emit('change')
      throw e
    }
    return id
  }
  async finish(id: string) {
    try {
      await this.api(`experimental/session/${id}/wait`, {})
      const { messages } = await this.view(id)
      const th = this.thread(id)
      const turn = this.running.get(id)
      const last = messages.findLast((m: any) => m.type === 'assistant')
      if (last && turn?.summary) th.summaries = { ...th.summaries, [last.id]: turn.summary }
      const usage = await this.api(`experimental/session/${id}/context/usage`).catch(() => null)
      th.context =
        usage?.data?.window?.measured ??
        usage?.data?.estimatedTotal ??
        usage?.window?.measured ??
        usage?.estimatedTotal
      th.preview = messages
        .map(
          (m: any) =>
            m.text ||
            m.content
              ?.filter((c: any) => c.type === 'text')
              .map((c: any) => c.text)
              .join(' '),
        )
        .join('\n')
        .slice(-100000)
      this.db.put('threads', id, th)
      const error = this.running.get(id)?.error
      if (error) {
        this.db.log(error)
        this.emit('error', error)
      }
    } catch (e) {
      this.emit('error', String(e))
    } finally {
      this.running.delete(id)
      this.emit('change')
      this.emit('done', id)
    }
  }
  async view(id: string) {
    this.thread(id)
    if (!this.base) await this.ensure()
    const [log, perms] = await Promise.all([
      this.api(`session/${id}/message?limit=200&order=asc`),
      this.api('permission/request?location[directory]=' + encodeURIComponent(this.thread(id).path)),
    ])
    let cursor = log.cursor?.next
    while (cursor) {
      const next = await this.api(`session/${id}/message?limit=200&cursor=${encodeURIComponent(cursor)}`)
      log.data.push(...next.data)
      cursor = next.cursor?.next
    }
    const forms = await this.api(
      `session/${id}/form?location[directory]=` + encodeURIComponent(this.thread(id).path),
    ).catch(() => null)
    return {
      messages: log.data,
      permissions: perms.data ?? perms.requests ?? perms,
      forms: forms?.data ?? forms ?? [],
    }
  }
  async action(id: string, op: string, arg: any) {
    const th = this.thread(id)
    if (!this.base) await this.ensure()
    const path = `session/${id}`
    if (op === 'stop') return this.api(path + '/interrupt', {})
    if (op === 'approve') {
      const pending = await this.api('permission/request?location[directory]=' + encodeURIComponent(th.path))
      const item = (pending.data ?? pending.requests ?? pending).find((p: any) => p.id === arg.id)
      if (!item) throw Error('Approval expired.')
      return this.api(`session/${item.sessionID}/permission/${item.id}/reply`, {
        decision: arg.allow ? 'once' : 'reject',
      })
    }
    if (op === 'formReply') return this.api(`${path}/form/${arg.formID}/reply`, { answer: arg.answer ?? {} })
    if (op === 'formCancel') return this.api(`${path}/form/${arg}`, undefined, 'DELETE')
    if (this.running.has(id)) throw Error('Stop the session before editing its history.')
    if (op === 'diff') return this.api(path + '/diff')
    if (op === 'undo') {
      await this.api(path + '/revert/stage', { messageID: arg, files: true })
      const result = await this.api(path + '/revert/commit', {})
      this.db.put('threads', th.id, { ...th, preview: '', context: undefined, summaries: undefined })
      return result
    }
    if (op === 'fork') {
      const { data: branch } = await this.api(path + '/fork', arg ? { before: arg } : {})
      this.db.put('threads', branch.id, {
        ...th,
        id: branch.id,
        updated: Date.now(),
        title: 'Branch · ' + th.title,
        preview: '',
      })
      return branch.id
    }
    if (op === 'delete') {
      await this.api(path, undefined, 'DELETE')
      this.db.run('DELETE FROM threads WHERE id=?', id)
    }
    if (op === 'rename' && arg?.trim()) {
      await this.api(path, { title: arg.trim() }, 'PATCH')
      this.db.put('threads', id, { ...th, title: arg.trim() })
    }
  }
  stopEngine() {
    this.controller?.abort()
    this.child?.stdin?.end()
    this.child?.kill()
    this.child = undefined
    this.base = ''
  }
  async close() {
    await Promise.allSettled([...this.running.keys()].map((id) => this.api(`session/${id}/interrupt`, {})))
    this.stopEngine()
    this.server?.closeAllConnections()
    this.server?.close()
    this.server = undefined
  }
}
