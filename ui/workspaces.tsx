import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import highlight from 'rehype-highlight'
import {
  ArrowUp,
  AudioLines,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  File,
  FileDiff,
  FilePlus,
  FolderOpen,
  GitBranch,
  GitFork,
  Image as Picture,
  Maximize,
  Paperclip,
  RotateCcw,
  ShieldAlert,
  Square,
  SquareTerminal,
  Undo2,
  WandSparkles,
  X,
} from 'lucide-react'
import type { Job, Kind } from '../shared/core'
import { Squid } from './squid'
import { fileBadge, segmentMessages, toolOutput, toolSummary, type ToolPart } from '../shared/activity'
import {
  act,
  call,
  date,
  Empty,
  Field,
  Modal,
  ModelButton,
  nameOf,
  number,
  Select,
  Switch,
  useApp,
} from './common'

function Rich({ text }: { text: string }) {
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[highlight]}
        components={{
          a: ({ href, children }) => (
            <span className="blue" data-tip={href}>
              {children}
            </span>
          ),
          img: ({ alt }) => <em>{alt}</em>,
          pre: ({ children }) => (
            <div className="code">
              <button
                className="icon"
                aria-label="Copy code"
                onClick={(e) =>
                  navigator.clipboard.writeText(e.currentTarget.nextElementSibling!.textContent || '')
                }
              >
                <Copy />
              </button>
              <pre>{children}</pre>
            </div>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}
function ToolCard({ part }: { part: ToolPart }) {
  const { label, detail, path, status } = toolSummary(part)
  const [ext, color] = path ? fileBadge(path) : ['', '']
  const running = part.state?.status === 'running' || part.state?.status === 'streaming'
  const output = toolOutput(part)
  return (
    <div className="toolcard">
      <div className="row tight toolcardhead">
        {path ? (
          <span className="filebadge" style={{ color }}>
            {ext}
          </span>
        ) : part.name === 'shell' || part.name === 'bash' ? (
          <SquareTerminal />
        ) : (
          <SquareTerminal />
        )}
        <strong>{label}</strong>
        {!path && detail && <span className="mono clip grow muted">{detail}</span>}
        {path && <span className="clip grow">{path}</span>}
        {running ? (
          <Squid size={18} />
        ) : status ? (
          <span className={status === 'Failed' || status === 'Deleted' ? 'red' : 'green'}>{status}</span>
        ) : null}
      </div>
      {!path && detail && (part.name === 'shell' || part.name === 'bash') && (
        <div className="mono toolcmd">{detail}</div>
      )}
      {(output || part.state?.input) && (
        <details className="tooldetail">
          <summary>Details</summary>
          {part.state?.input && <pre>{JSON.stringify(part.state.input, null, 2)}</pre>}
          {output && <pre>{output}</pre>}
          {part.state?.error && (
            <pre className="red">{String(part.state.error.message || JSON.stringify(part.state.error))}</pre>
          )}
        </details>
      )}
    </div>
  )
}
function ActivityGroup({ tools }: { tools: ToolPart[] }) {
  const [open, setOpen] = useState(true)
  const labels: string[] = []
  for (const t of tools) {
    const label = toolSummary(t).label
    if (!labels.includes(label)) labels.push(label)
  }
  return (
    <div className="activitygroup">
      <button className="plain activityhead" aria-expanded={open} onClick={() => setOpen(!open)}>
        Used {tools.length} {labels.join(', ')}
        {open ? <ChevronDown /> : <ChevronRight />}
      </button>
      {open && (
        <div className="stack toolcards">
          {tools.map((t) => (
            <ToolCard key={t.id} part={t} />
          ))}
        </div>
      )}
    </div>
  )
}
function FormCard({ form, reply }: { form: any; reply: (id: string, answer: any) => void }) {
  const [values, setValues] = useState<Record<string, any>>(() =>
    Object.fromEntries(
      (form.fields || []).map((f: any) => [
        f.key,
        f.default ?? (f.type === 'boolean' ? false : f.type === 'multiselect' ? [] : ''),
      ]),
    ),
  )
  const set = (key: string, value: any) => setValues((v) => ({ ...v, [key]: value }))
  return (
    <form
      className="formcard"
      onSubmit={(e) => {
        e.preventDefault()
        reply(form.id, values)
      }}
    >
      <strong>{form.title || 'Agent question'}</strong>
      {(form.fields || [])
        .filter((f: any) => !f.hidden)
        .map((f: any) => (
          <Field key={f.key} label={`${f.title || f.key}${f.required ? ' *' : ''}`} note={f.description}>
            {f.type === 'boolean' ? (
              <input
                type="checkbox"
                checked={!!values[f.key]}
                onChange={(e) => set(f.key, e.target.checked)}
              />
            ) : f.type === 'multiselect' ? (
              <span className="row wrap">
                {(f.options || []).map((o: any) => (
                  <label key={o.value} className="row tight">
                    <input
                      type="checkbox"
                      checked={(values[f.key] || []).includes(o.value)}
                      onChange={(e) =>
                        set(
                          f.key,
                          e.target.checked
                            ? [...(values[f.key] || []), o.value]
                            : (values[f.key] || []).filter((x: string) => x !== o.value),
                        )
                      }
                    />
                    {o.label || o.value}
                  </label>
                ))}
              </span>
            ) : f.options?.length ? (
              <Select
                value={values[f.key] || ''}
                onChange={(v) => set(f.key, v)}
                items={f.options.map((o: any) => [o.value, o.label || o.value])}
              />
            ) : (
              <input
                type={f.type === 'number' || f.type === 'integer' ? 'number' : 'text'}
                required={f.required}
                placeholder={f.placeholder || ''}
                value={values[f.key] ?? ''}
                onChange={(e) =>
                  set(
                    f.key,
                    f.type === 'number' || f.type === 'integer' ? Number(e.target.value) : e.target.value,
                  )
                }
              />
            )}
          </Field>
        ))}
      <div className="row">
        <button type="submit" className="primary">
          Submit answer
        </button>
      </div>
    </form>
  )
}
export function Chat({ active }: { active: boolean }) {
  const { state, id, openThread, modal, selected, pin, inspect, toast } = useApp()
  const [messages, M] = useState<any[]>([]),
    [perms, P] = useState<any[]>([]),
    [stream, L] = useState<Record<string, string>>({})
  const [text, T] = useState(''),
    [agent, A] = useState('chat'),
    [effort, E] = useState(''),
    [files, F] = useState<any[]>([])
  const [sending, W] = useState(false),
    [undo, U] = useState(''),
    [forms, setForms] = useState<any[]>([]),
    [catalog, setCatalog] = useState<any>({})
  const s = state.settings,
    thread = state.threads.find((t) => t.id === id),
    busy = !!id && state.busy.includes(id)
  const box = useRef<HTMLTextAreaElement>(null),
    end = useRef<HTMLDivElement>(null)
  const drafts = useRef(new Map<string, string>()),
    last = useRef(''),
    auto = useRef(true)
  const sid = useRef(id)
  sid.current = id
  async function read(key = id) {
    if (!key) return
    const v = await act('view', key)
    if (v && sid.current === key) {
      M(v.messages)
      P(v.permissions)
      setForms(Array.isArray(v.forms) ? v.forms : [])
    }
  }
  useEffect(() => {
    if (last.current !== id) {
      drafts.current.set(last.current, text)
      last.current = id
      T(drafts.current.get(id) || '')
      F([])
      L({})
      M([])
      P([])
      A(thread?.agent || 'chat')
      auto.current = true
    }
    void read(id)
  }, [id])
  useEffect(() => {
    if (active) box.current?.focus()
  }, [active, id])
  useEffect(() => {
    if (auto.current) end.current?.scrollIntoView({ block: 'end' })
  }, [messages, stream, active, perms, forms])
  useEffect(() => {
    const unsub = window.station.listen((k, e) => {
      if (k === 'done' && id === e) {
        L({})
        void read()
      }
      if (k === 'event' && e.type === 'session.text.delta' && e.data.sessionID === id) {
        const key = e.data.assistantMessageID
        L((o) => ({ ...o, [key]: (o[key] || '') + e.data.delta }))
      } else if (k === 'event' && e.type !== 'session.text.delta' && id) void read()
    })
    const timer = busy ? setInterval(() => void read(), 1200) : undefined
    return () => {
      unsub()
      clearInterval(timer)
    }
  }, [id, busy])
  async function handoff() {
    try {
      await call('claudeHandoff', text)
      toast(
        text.trim()
          ? 'Draft text copied. Paste into Claude with Ctrl+V and send there.'
          : 'Claude opened in your browser.',
      )
    } catch {
      // The main process emits an actionable error through the shared notification channel.
    }
  }
  async function send() {
    if (sending || busy || !text.trim()) return
    if (text === '/new') {
      T('')
      openThread()
      return
    }
    if (text === '/models') {
      T('')
      modal('selector')
      return
    }
    if (text === '/diff') {
      T('')
      diff()
      return
    }
    if (!selected) {
      modal(state.providers.length ? 'selector' : 'connect')
      return
    }
    W(true)
    auto.current = true
    try {
      const next = await call('send', {
        id,
        agent,
        path: thread?.path || s.workspace,
        key: selected.key,
        pin,
        text,
        effort,
        files: files.map((f) => f.id),
        skills: (catalog.skill || []).filter((s: any) => text.includes('@' + s.id)).map((s: any) => s.id),
      })
      T('')
      F([])
      L({})
      drafts.current.delete(id)
      if (id !== next) openThread(next)
      await read(next)
    } catch {
    } finally {
      W(false)
    }
  }
  function diff() {
    act('git').then((v) => v && inspect('Git · working tree', v))
  }
  function action(op: string, arg?: any) {
    return act('session', { id, op, arg })
  }
  const empty = !id && !messages.length
  const actions = [
    ['chat', 'Chat'],
    ['build', 'Build'],
    ['plan', 'Plan'],
    ['specialist', s.customName],
    ...(catalog.agent || [])
      .filter(
        (t: string) =>
          ![
            'chat',
            'build',
            'plan',
            'specialist',
            'general',
            'explore',
            'title',
            'summary',
            'compaction',
          ].includes(t),
      )
      .map((t: string) => [t, t]),
  ] as [string, string][]
  return (
    <section className="chat" hidden={!active}>
      <div
        className="scroll conversation"
        onScroll={(e) => {
          const d = e.currentTarget
          auto.current = d.scrollHeight - d.scrollTop - d.clientHeight < 100
        }}
      >
        {empty ? (
          <div className="start">
            {sending ? <Squid size={82} /> : <img src="squid.png" alt="" />}
            <h2>
              {agent === 'build'
                ? 'What would you like to build?'
                : agent === 'plan'
                  ? 'What should we plan?'
                  : 'Start a conversation'}
            </h2>
            <p>
              {selected
                ? `${selected.name} · ${nameOf(state, selected)}`
                : 'Connect a provider to start chatting, planning or building.'}
            </p>
            <div className="row">
              {!selected && (
                <button onClick={() => modal(state.providers.length ? 'selector' : 'connect')}>
                  {state.providers.length ? 'Choose model' : 'Connect provider'}
                  <ChevronRight />
                </button>
              )}
              <button
                onClick={async () => {
                  if (await act('folder', 'workspace')) openThread()
                }}
              >
                <FolderOpen />
                Open workspace
              </button>
            </div>
          </div>
        ) : (
          <div className="messages">
            {segmentMessages(messages).map((seg) => {
              if (seg.type === 'tools') return <ActivityGroup key={seg.key} tools={seg.tools} />
              const m = seg.msg
              return m.type === 'user' ? (
                <article key={m.id}>
                  <header>
                    <b>You</b>
                    <small>{date(m.time.created)}</small>
                    <span className="grow" />
                    <button
                      className="icon"
                      data-tip="Branch before message"
                      onClick={() => action('fork', m.id).then((v) => v && openThread(v))}
                    >
                      <GitFork />
                    </button>
                    <button
                      className="icon"
                      data-tip="Undo from here"
                      disabled={busy}
                      onClick={() => U(m.id)}
                    >
                      <Undo2 />
                    </button>
                  </header>
                  <div className="pre">{m.text}</div>
                  {m.files?.map((x: any, i: number) => (
                    <small key={i}>{x.name}</small>
                  ))}
                </article>
              ) : m.type === 'assistant' ? (
                <article key={m.id}>
                  <header>
                    <img src="squid.png" />
                    <b>{state.routes.find((r) => 'm' + r.id === m.model.id)?.name || 'Assistant'}</b>
                    <small>{m.agent}</small>
                    <span className="grow" />
                    <button
                      className="icon"
                      data-tip="Copy answer"
                      onClick={() => {
                        navigator.clipboard.writeText(
                          m.content
                            .filter((c: any) => c.type === 'text')
                            .map((c: any) => c.text)
                            .join('\n'),
                        )
                        toast('Copied answer')
                      }}
                    >
                      <Copy />
                    </button>
                  </header>
                  {thread?.summaries?.[m.id] && (
                    <details>
                      <summary>Provider reasoning summary</summary>
                      <Rich text={thread.summaries[m.id]} />
                    </details>
                  )}
                  {m.content
                    .filter((c: any) => c.type === 'text')
                    .map((c: any, n: number) => (
                      <Rich key={n} text={c.text} />
                    ))}
                  {m.error && <div className="note red">{m.error.message}</div>}
                </article>
              ) : m.type === 'compaction' ? (
                <details key={m.id}>
                  <summary>Context compacted</summary>
                  {m.summary}
                </details>
              ) : null
            })}
            {Object.entries(stream)
              .filter(
                ([key]) =>
                  !messages.some((m) => m.id === key && m.content?.some((x: any) => x.type === 'text')),
              )
              .map(([key, text]) => (
                <article key={key}>
                  <header>
                    <img src="squid.png" />
                    <b>{selected?.name}</b>
                  </header>
                  <Rich text={text} />
                </article>
              ))}
            {(busy || sending) && (
              <small className="row" role="status">
                <Squid size={36} />
                {perms.length ? 'Waiting for approval' : forms.length ? 'Waiting for your reply' : 'Generating…'}
              </small>
            )}
            <div ref={end} />
          </div>
        )}
      </div>
      <div className="composewrap">
        {perms.map((p) => (
          <div className="approval" key={p.id}>
            <strong className="row">
              <ShieldAlert />
              Allow {p.action}?
            </strong>
            <pre>
              {p.resources?.join('\n')}
              {p.metadata?.diff || ''}
            </pre>
            <div className="row">
              <button onClick={() => action('approve', { id: p.id, allow: false }).then(() => read())}>
                Reject
              </button>
              <button
                className="primary"
                onClick={() => action('approve', { id: p.id, allow: true }).then(() => read())}
              >
                Allow once
              </button>
            </div>
          </div>
        ))}
        {forms.map((f: any) => (
          <FormCard
            key={f.id}
            form={f}
            reply={(formID, answer) => action('formReply', { formID, answer }).then(() => read())}
          />
        ))}
        <div className="composer">
          {!!files.length && (
            <div className="row wrap">
              {files.map((f) => (
                <button
                  key={f.id}
                  onClick={() => {
                    act('discard', f.id)
                    F(files.filter((v) => v !== f))
                  }}
                >
                  {f.name}
                  <X />
                </button>
              ))}
            </div>
          )}
          <textarea
            ref={box}
            rows={3}
            placeholder={
              agent === 'chat' ? 'Ask anything…   / for commands' : 'Describe a task for your workspace…'
            }
            value={text}
            onFocus={() => {
              if (!catalog.command?.length) act('tools').then((v) => v && setCatalog(v))
            }}
            onChange={(e) => T(e.target.value)}
            onKeyDown={(e) => {
              if (e.ctrlKey && e.altKey && e.code === 'KeyC' && !e.repeat) {
                e.preventDefault()
                void handoff()
                return
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send()
              }
            }}
          />
          {text.startsWith('/') && !text.includes(' ') && (
            <div className="row wrap">
              {[
                ...new Set([
                  '/new',
                  '/models',
                  '/compact',
                  '/diff',
                  ...(catalog.command || []).map((c: string) => '/' + c),
                ]),
              ]
                .filter((c) => c.startsWith(text))
                .slice(0, 12)
                .map((c) => (
                  <button
                    key={c}
                    onClick={() => {
                      T(c)
                      box.current?.focus()
                    }}
                  >
                    {c}
                  </button>
                ))}
            </div>
          )}
          <div className="row tight wrap">
            <button
              className="icon"
              data-tip="Attach file or image"
              onClick={() => act('pick', 'file').then((f) => f && F([...files, f]))}
            >
              <Paperclip />
            </button>
            <div onPointerDown={() => !catalog.agent?.length && act('tools').then((v) => v && setCatalog(v))}>
              <Select value={agent} onChange={A} label="Agent" items={actions} />
            </div>
            <ModelButton />
            {selected?.reasoning && (
              <Select
                value={effort}
                label="Reasoning"
                items={[['', 'Effort'], ...selected.reasoning]}
                onChange={E}
              />
            )}
            <span className="grow" />
            <button
              className="primary send"
              aria-label={busy ? 'Stop' : 'Send'}
              disabled={sending || (!busy && !text.trim())}
              onClick={() => (busy ? action('stop') : send())}
            >
              {busy ? <Square fill="currentColor" /> : <ArrowUp />}
            </button>
          </div>
        </div>
        <div className="row composefoot">
          {s.fullAccess && ['build', 'specialist'].includes(agent) && (
            <small
              className="accent"
              data-tip="Files and shell commands run without approval. Change in Settings → Agent & tools."
            >
              Full access
            </small>
          )}
          <button
            className="plain"
            data-tip="Ctrl+Alt+C · Copies draft text only. Paste and send on claude.ai. No files or history."
            onClick={handoff}
          >
            <Copy />
            {text.trim() ? 'Copy & open Claude' : 'Open Claude'}
          </button>
          <button className="plain" onClick={diff}>
            <GitBranch />
            Git changes
          </button>
          {id && (
            <button
              className="plain"
              onClick={() =>
                action('diff').then(
                  (v) =>
                    v &&
                    inspect(
                      'Session diff',
                      v.data?.map((d: any) => d.patch || JSON.stringify(d, null, 2)).join('\n') ||
                        'No file changes.',
                    ),
                )
              }
            >
              <FileDiff />
              Session diff
            </button>
          )}
          <span className="grow" />
          <small>
            {thread?.context != null
              ? `${number(thread.context)} tokens in context`
              : 'Enter to send · Shift+Enter for newline'}
          </small>
        </div>
      </div>
      {undo && (
        <Modal title="Revert conversation" close={() => U('')}>
          <div className="pad stack">
            <p>
              Revert this message and all later turns, including tracked workspace edits? Shell commands and
              external actions cannot be undone.
            </p>
            <button
              className="danger"
              onClick={async () => {
                await action('undo', undo)
                U('')
                await read()
              }}
            >
              Revert from here
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}
function Wave({ url }: { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = new AudioContext(),
      c = canvas.current!
    fetch(url)
      .then((r) => r.arrayBuffer())
      .then((b) => ctx.decodeAudioData(b))
      .then((decoded) => {
        const raw = decoded.getChannelData(0),
          g = c.getContext('2d')!,
          step = Math.max(1, Math.floor(raw.length / 200))
        g.clearRect(0, 0, 800, 170)
        g.fillStyle = '#287BFF'
        for (let x = 0; x < 200; x++) {
          let peak = 0
          for (let j = x * step; j < (x + 1) * step && j < raw.length; j += 4)
            peak = Math.max(peak, Math.abs(raw[j]))
          const h = Math.max(1, peak * 165)
          g.fillRect(x * 4, 85 - h / 2, 2.6, h)
        }
      })
      .catch(() => {})
      .finally(() => ctx.close())
  }, [url])
  return <canvas width={800} height={170} ref={canvas} />
}
export function Preview({ j }: { j: Job }) {
  const { review } = useApp(),
    [url, U] = useState(''),
    [full, F] = useState(false)
  useEffect(() => {
    let active = true,
      u = ''
    U('')
    if (j.file && !j.text)
      act('asset', j.id).then((a) => {
        if (a && active) {
          u = URL.createObjectURL(new Blob([a.bytes], { type: a.type }))
          U(u)
        }
      })
    return () => {
      active = false
      if (u) URL.revokeObjectURL(u)
    }
  }, [j.file])
  useEffect(() => {
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') F(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  return (
    <div className={'preview ' + (full ? 'full' : '')}>
      <div className="output">
        {j.text ? (
          <pre>{j.text}</pre>
        ) : url ? (
          j.kind === 'Image' ? (
            <img src={url} onDoubleClick={() => F(!full)} />
          ) : j.kind === 'Video' ? (
            <video src={url} controls />
          ) : (
            <div className="wave">
              <Wave url={url} />
              <audio src={url} controls />
            </div>
          )
        ) : (
          <Empty
            icon={['Queued', 'Running'].includes(j.state) ? <Squid size={88} /> : <File />}
            head={j.state}
            body={j.error || j.name}
          >
            {['Queued', 'Running'].includes(j.state) && (
              <>
                <progress value={j.progress} max="100" />
                <button onClick={() => act('cancel', j.id)}>Stop local request</button>
              </>
            )}
          </Empty>
        )}
      </div>
      <div className="row wrap">
        <small className="grow">
          {j.name} · {j.ms ? number(j.ms / 1000, 1) + 's' : j.state}
        </small>
        <button data-tip="Reuse prompt" className="icon" onClick={() => review(j, true)}>
          <RotateCcw />
        </button>
        {j.file && (
          <>
            <button className="icon" data-tip="Show in Explorer" onClick={() => act('reveal', j.id)}>
              <FolderOpen />
            </button>
            <button className="icon" data-tip="Fullscreen preview" onClick={() => F(!full)}>
              {full ? <X /> : <Maximize />}
            </button>
            <button onClick={() => act('save', j.id)}>
              <Download />
              Export
            </button>
          </>
        )}
      </div>
    </div>
  )
}
const bases: Record<string, any> = {
  size: '1024x1024',
  videoSize: '1280x720',
  seconds: '4',
  batch: '1',
  ratio: '16:9',
  speed: 1,
  resolution: '720p',
}
export function Studio({ active, job, reuse }: { active: boolean; job?: Job; reuse?: Job }) {
  const { state, kind, setKind, selected: r, pin, modal, mode, review } = useApp()
  const [drafts, D] = useState<Record<string, any>>({}),
    [sending, W] = useState(false)
  const provider = state.providers.find((p) => p.id === r?.pid),
    el = provider?.adapter === 'ElevenLabs'
  const key = r?.id || kind
  const system = provider?.adapter === 'Windows Speech'
  const defaults = {
    ...bases,
    rate: 0,
    diffuse: '512x512',
    strength: 0.65,
    steps: 20,
    cfg: 7,
    upscale: '',
    voice: el || system ? provider?.voices?.[0]?.id || '' : 'alloy',
    duration: kind === 'Music' ? 30 : 5,
    files: {},
    prompt: '',
  }
  const o = { ...defaults, ...drafts[key] }
  const change = (k: string, v: any) => D((prev) => ({ ...prev, [key]: { ...prev[key], [k]: v } }))
  const has = (key: string) => r?.controls?.includes(key)
  useEffect(() => {
    if (reuse) D((prev) => ({ ...prev, [reuse.rid]: { ...reuse.options, files: {}, prompt: reuse.prompt } }))
  }, [reuse])
  function select(k: string, title: string, items: (string | [string, string])[]) {
    return (
      <Field label={title}>
        <Select value={o[k]} items={items} onChange={(v) => change(k, v)} />
      </Field>
    )
  }
  function input(k: string, title: string, placeholder = '', min?: number, max?: number, step = 1) {
    return (
      <Field label={title}>
        <input
          type={min != null ? 'number' : 'text'}
          value={o[k] ?? ''}
          placeholder={placeholder}
          min={min}
          max={max}
          step={step}
          onChange={(e) => change(k, e.target.value)}
        />
      </Field>
    )
  }
  function file(k: string, label: string) {
    return (
      <button
        type="button"
        onClick={async () => {
          if (o.files[k]) {
            act('discard', o.files[k].id)
            change('files', { ...o.files, [k]: undefined })
            return
          }
          const f = await act('pick', k === 'audio' ? 'audio' : 'image')
          if (f) change('files', { ...o.files, [k]: f })
        }}
      >
        {o.files[k] ? <X /> : <FilePlus />}
        {o.files[k]?.name || label}
      </button>
    )
  }
  async function generate(preview = false) {
    if (!r) {
      modal(state.providers.length ? 'selector' : 'connect')
      return
    }
    W(true)
    const files = Object.fromEntries(Object.entries<any>(o.files).map(([k, v]) => [k, v?.id]))
    const { reference, mask, audio, ...options } = o
    const prompt = preview ? o.prompt.slice(0, 100) : o.prompt
    try {
      const id = await call('generate', { kind, key: r.key, pin, options, prompt, files })
      review({
        id,
        rid: r.id,
        name: r.name,
        kind,
        prompt,
        options,
        state: 'Queued',
        work: '',
        at: Date.now(),
      })
    } catch {
    } finally {
      W(false)
    }
  }
  if (!active) return null
  const latest = job?.kind === kind ? job : state.jobs.find((j) => j.kind === kind)
  return (
    <div className="studio">
      <div className="scroll studioform stack">
        <div className="tabs">
          {(mode === 1 ? ['Image', 'Video'] : ['Speech', 'Music', 'Transcribe']).map((k) => (
            <button key={k} className={k === kind ? 'active' : ''} onClick={() => setKind(k as Kind)}>
              {k}
            </button>
          ))}
        </div>
        <ModelButton />
        {!r && (
          <div className="note">
            No compatible {kind.toLowerCase()} model discovered. Connect{' '}
            {kind === 'Music' ? 'ElevenLabs' : mode === 1 ? 'OpenAI or xAI' : 'OpenAI or ElevenLabs'} to
            enable generation controls.
          </div>
        )}
        {kind !== 'Transcribe' && (
          <Field label={kind === 'Speech' ? 'Script' : 'Prompt'}>
            <textarea
              rows={6}
              placeholder={
                kind === 'Speech' ? 'Enter text to speak…' : `Describe your ${kind.toLowerCase()}…`
              }
              value={o.prompt}
              onChange={(e) => change('prompt', e.target.value)}
            />
          </Field>
        )}
        {has('size') &&
          select('size', 'Canvas · aspect ratio', [
            ['1024x1024', 'Square · 1024 × 1024'],
            ['1536x1024', 'Landscape · 1536 × 1024'],
            ['1024x1536', 'Portrait · 1024 × 1536'],
          ])}
        {has('batch') && !o.upscale && select('batch', 'Batch size', ['1', '2', '3', '4'])}
        {has('videoSize') &&
          !o.remix &&
          select('videoSize', 'Video size', [
            '1280x720',
            '720x1280',
            ...(r?.model === 'sora-2-pro' ? ['1920x1080', '1080x1920'] : []),
          ])}
        {has('seconds') && !o.remix && select('seconds', 'Duration · seconds', ['4', '8', '12'])}
        {has('reference') && !o.remix && file('reference', 'Add reference image')}
        {has('upscale') &&
          o.files.reference &&
          select('upscale', 'Upscaler · 2×', [['', 'Off'], ...(provider?.upscalers || [])])}
        {has('outpaint') && !o.upscale && o.files.reference && !o.files.mask && (
          <Switch
            label="Extend canvas"
            note="Outpaint a 25% border on all four sides."
            value={!!o.outpaint}
            change={(v) => change('outpaint', v)}
          />
        )}
        {has('mask') &&
          !o.upscale &&
          !o.outpaint &&
          o.files.reference &&
          file('mask', has('diffuse') ? 'Add white edit mask' : 'Add transparent PNG mask')}
        {has('diffuse') && !o.upscale && (
          <>
            {select('diffuse', 'Resolution', [
              '512x512',
              '768x512',
              '512x768',
              '768x768',
              '1024x1024',
              '1344x768',
              '768x1344',
            ])}
            {input('steps', 'Sampling steps', '', 1, 150)}
            {input('cfg', 'Prompt guidance · CFG', '', 1, 30, 0.5)}
            {o.files.reference && input('strength', 'Denoise strength', '', 0, 1, 0.05)}
            {input('negative', 'Negative prompt', 'Exclude from the image')}
          </>
        )}
        {has('remix') && !o.files.reference && input('remix', 'Remix · optional', 'Existing Sora video ID')}
        {has('ratio') &&
          !o.files.reference &&
          select('ratio', 'Aspect ratio', ['16:9', '1:1', '9:16', '4:3', '3:4'])}
        {has('resolution') && select('resolution', 'Resolution', ['480p', '720p'])}
        {has('audio') && file('audio', 'Select recording')}
        {has('voice') &&
          (el && !provider?.voices?.length
            ? input('voice', 'ElevenLabs voice ID')
            : select(
                'voice',
                'Voice',
                el || system
                  ? (provider?.voices || []).map((v) => [v.id, v.name])
                  : ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'],
              ))}
        {has('rate') && input('rate', 'Speaking rate · −10 to +10', '', -10, 10)}
        {has('speed') && input('speed', 'Speaking speed', '', el ? 0.7 : 0.25, el ? 1.2 : 4, 0.05)}
        {has('emotion') && input('emotion', 'Delivery & emotion', 'Warm and measured')}
        {has('language') && input('language', 'Language code', 'Auto')}
        {has('music') && (
          <>
            {input('genre', 'Genre', 'Ambient')}
            {input('style', 'Style', 'Analog synths')}
            <Switch label="Instrumental" value={!!o.instrumental} change={(v) => change('instrumental', v)} />
            {!o.instrumental && (
              <Field label="Original lyrics">
                <textarea
                  rows={4}
                  value={o.lyrics || ''}
                  onChange={(e) => change('lyrics', e.target.value)}
                />
              </Field>
            )}
          </>
        )}
        {has('duration') &&
          input('duration', 'Duration · seconds', '', kind === 'Music' ? 3 : 1, kind === 'Music' ? 600 : 15)}
        {has('seed') && !o.upscale && input('seed', 'Seed', 'Random', 0, 2147483647)}
        {has('voice') && (
          <button disabled={sending || !o.prompt.trim()} onClick={() => generate(true)}>
            Generate preview · first 100 chars
          </button>
        )}
        <button className="primary" disabled={sending} onClick={() => generate()}>
          <WandSparkles />
          {r
            ? kind === 'Transcribe'
              ? 'Transcribe'
              : 'Generate ' + kind.toLowerCase()
            : 'Choose connection'}
        </button>
      </div>
      <div className="canvas">
        {latest ? (
          <Preview j={latest} />
        ) : (
          <Empty
            icon={mode === 1 ? <Picture /> : <AudioLines />}
            head="No output yet"
            body="Completed generations are saved locally. Switch workspaces while your job runs."
          />
        )}
      </div>
    </div>
  )
}
