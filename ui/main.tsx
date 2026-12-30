import { useEffect, useRef, useState } from 'react'
import { version } from '../package.json'
import { Squid } from './squid'
import { createRoot } from 'react-dom/client'
import {
  AudioLines,
  Bell,
  Box,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  GitFork,
  History,
  Image as Picture,
  Leaf,
  LoaderCircle,
  MessageSquare,
  Minus,
  PanelLeft,
  PanelRight,
  Plus,
  Plug,
  Search,
  SlidersHorizontal,
  Square,
  SquareTerminal,
  Star,
  Trash2,
  X,
  Settings,
  Orbit,
  ChevronsUpDown,
  Ellipsis,
  FilePenLine,
  Database,
  Globe,
} from 'lucide-react'
import { BrowserPanel } from './browser'
import { fuzzy, groups, modes, type Snapshot, type Kind, type Route, type Job } from '../shared/core'
import {
  act,
  call,
  AppContext,
  leaf,
  Modal,
  modeOf,
  preferred,
  Routing,
  save,
  Tooltip,
  pages,
  type Page,
} from './common'
import { ModelDetails, ModelList, Connect, Setup } from './registry'
import { Pages } from './pages'
import { Chat, Studio } from './workspaces'
const nav = [SquareTerminal, Picture, AudioLines]
const shortcuts = [
  ['Providers', Plug],
  ['Models', Box],
  ['Favorites', Star],
  ['Performance', ChartNoAxesCombined],
  ['History', History],
] as const
const running = (j: Job) => ['Queued', 'Running'].includes(j.state)
function Station({ initial }: { initial: Snapshot }) {
  const [state, S] = useState(initial),
    [page, G] = useState<Page>(initial.settings.onboarded ? 'Station' : 'Setup')
  const [kind, K] = useState<Kind>('Chat'),
    [id, J] = useState(''),
    [modal, H] = useState(''),
    [inspect, XI] = useState({ title: '', body: '' })
  const [panel, B] = useState(false),
    [detail, D] = useState<Route>(),
    [notice, N] = useState(''),
    [q, Q] = useState(''),
    [job, Y] = useState<Job>(),
    [reuse, R] = useState<Job>()
  const [browserOpen, setBrowserOpen] = useState(false)
  const [menu, U] = useState<{ id: string; x: number; y: number }>(),
    [rename, V] = useState(''),
    [query, F] = useState(''),
    [idx, I] = useState(0)
  const mode = modeOf(kind),
    s = state.settings,
    thread = state.threads.find((t) => t.id === id)
  const [last, A] = useState<Kind[]>(['Chat', 'Image', 'Speech'])
  const [workspace, W] = useState(false)
  const [testProgress, setTestProgress] = useState('')
  const search = useRef<HTMLInputElement>(null),
    timer = useRef<number>(0)
  function toast(text: string) {
    N(text)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => N(''), 6500)
  }
  useEffect(
    () =>
      window.station.listen((k, v) => {
        if (k === 'error') toast(v)
        if (k === 'browser' && v.open === true) setBrowserOpen(true)
        if (k === 'tests') {
          setTestProgress(v.active ? `${v.results.length}/${v.total}` : '')
          if (!v.active)
            toast(`Model test ${v.cancelled ? 'stopped' : 'complete'} · ${v.results.length}/${v.total}`)
        }
        if (k === 'event' && v.type === 'permission.asked') toast('Tool approval requested in Agent & Chat.')
        if (k === 'change' || k === 'done') act('snapshot').then((v) => v && S(v))
      }),
    [],
  )
  const current = s.selections[kind]
  const routes = state.routes.filter((r) => !r.missing && r.kind === kind)
  const choices = routes.filter(
    (r) => r.key === (current?.key || routes.find((t) => t.free)?.key || routes[0]?.key),
  )
  const selected = preferred(state, choices, current?.pin)
  const pin = current?.pin || ''
  const items = state.threads
    .filter((t) => fuzzy(q, t.title + ' ' + t.preview))
    .filter((t) => q || t.path === s.workspace)
  const jobs = state.jobs.filter((j) => modeOf(j.kind) === mode && fuzzy(q, j.prompt + j.name))
  function go(p: Page) {
    G(p)
    H('')
    W(false)
    U(undefined)
    B(false)
  }
  function setKind(k: Kind) {
    K(k)
    A((prev) => prev.map((v, i) => (i === modeOf(k) ? k : v)))
    Q('')
    go('Station')
  }
  function select(r: Route, pin: string) {
    save({ selections: { ...s.selections, [r.kind]: { key: r.key, pin } } })
    setKind(r.kind)
  }
  function review(j: Job, reuse = false) {
    const route = state.routes.find((r) => r.id === j.rid)
    if (reuse && route) select(route, route.id)
    else setKind(j.kind)
    Y(j)
    if (reuse) R({ ...j })
  }
  function openThread(key = '') {
    const t = state.threads.find((t) => t.id === key)
    if (t && key !== id) {
      const r = state.routes.find((r) => r.id === t.rid)
      save({
        workspace: t.path,
        ...(r && {
          selections: { ...s.selections, Chat: { key: r.key, pin: s.policy === 'Manual' ? r.id : '' } },
        }),
      })
    }
    J(key)
    setKind('Chat')
  }
  function command() {
    I(0)
    F('')
    H('palette')
  }
  const commands = [
    { label: 'New conversation', run: () => openThread(), key: 'Ctrl+N' },
    { label: 'Select model', run: () => H('selector'), key: 'Ctrl+M' },
    { label: 'Connect provider', run: () => H('connect'), key: '' },
    ...modes.map((label, i) => ({ label, run: () => setKind(last[i]), key: 'Ctrl+' + (i + 1) })),
    ...pages
      .slice(1)
      .map((label) => ({ label, run: () => go(label), key: label === 'Settings' ? 'Ctrl+,' : '' })),
    ...state.threads.map((t) => ({
      label: t.title,
      run: () => openThread(t.id),
      key: 'Session',
      text: t.preview,
    })),
    ...(modal === 'palette'
      ? groups(state.routes.filter((r) => !r.missing)).map((list) => preferred(state, list))
      : []
    ).map((r) => ({
      label: r.name,
      run: () => {
        D(r)
        H('detail')
      },
      key: r.kind,
    })),
    ...state.jobs.map((j) => ({ label: j.prompt || j.name, run: () => review(j), key: 'Output' })),
  ]
    .filter((x) => fuzzy(query, x.label + ('text' in x ? x.text : '')))
    .slice(0, 80)
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        H('')
        W(false)
        U(undefined)
        N('')
        return
      }
      if (!e.ctrlKey || e.shiftKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (!['k', 'n', 'm', 'b', ',', '1', '2', '3', 'f'].includes(k)) return
      e.preventDefault()
      if (k === 'k' || k === 'f') command()
      if (k === 'n') openThread()
      if (k === 'm') H('selector')
      if (k === 'b') save({ collapsed: !s.collapsed })
      if (k === ',') go('Settings')
      if (/[123]/.test(k)) setKind(last[Number(k) - 1])
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const close = () => H('')
  const menuThread = state.threads.find((t) => t.id === menu?.id)
  const runningJobs = state.jobs.filter(running).length
  const path = thread?.path || s.workspace
  const sidebar = !s.collapsed
  return (
    <AppContext.Provider
      value={{
        mode,
        kind,
        setKind,
        page,
        state,
        go,
        modal: H,
        selected,
        pin,
        select,
        details: (r) => {
          D(r)
          H('detail')
        },
        id,
        openThread,
        review,
        toast,
        inspect: (title, body) => {
          XI({ title, body })
          H('inspect')
        },
      }}
    >
      <div
        className={'app ' + s.density}
        style={{ fontFamily: `"${s.font}", sans-serif` }}
        onClick={() => {
          U(undefined)
          W(false)
        }}
      >
        <div className="titlebar">
          <div className="brand">
            <img src="squid.png" />
            <b>AgentClstr</b>
          </div>
          <button
            className="icon"
            aria-label="Toggle sidebar"
            data-tip="Toggle sidebar · Ctrl+B"
            onClick={() => save({ collapsed: sidebar })}
          >
            <PanelLeft />
          </button>
          <button className="command" onClick={command}>
            <Search />
            Search or run a command
            <span className="grow" />
            <kbd>Ctrl K</kbd>
          </button>
          <div className="grow" />
          <button
            className="icon"
            data-tip="Notifications & diagnostics"
            aria-label="Diagnostics"
            onClick={() => go('Diagnostics')}
          >
            <Bell />
          </button>
          <div className="divider" />
          {['min', 'max', 'close'].map((x, i) => {
            const Icon = [Minus, Square, X][i]
            return (
              <button key={x} aria-label={x} className={'window ' + x} onClick={() => act('window', x)}>
                <Icon />
              </button>
            )
          })}
        </div>
        <div className="body">
          <nav>
            {nav.map((Icon, i) => (
              <button
                key={i}
                className={mode === i && ['Station', 'Setup'].includes(page) ? 'active' : ''}
                aria-label={modes[i]}
                data-tip={modes[i] + ' · Ctrl+' + (i + 1)}
                onClick={() => setKind(last[i])}
              >
                <Icon />
              </button>
            ))}
            <hr />
            {shortcuts.map(([p, Icon]) => (
              <button
                key={p}
                className={page === p ? 'active' : ''}
                aria-label={p}
                data-tip={p}
                onClick={() => go(p)}
              >
                <Icon />
              </button>
            ))}
            <div className="grow" />
            <button
              aria-label="Settings"
              data-tip="Settings · Ctrl+,"
              onClick={() => go('Settings')}
              className={page === 'Settings' ? 'active' : ''}
            >
              <Settings />
            </button>
          </nav>
          {sidebar && (
            <aside>
              <header>
                <strong>{modes[mode]}</strong>
                <span className="grow" />
                <button className="icon" data-tip="Search · Ctrl+K" aria-label="Search" onClick={command}>
                  <Search />
                </button>
              </header>
              <div className="sidepad">
                {mode === 0 ? (
                  <button className="new" onClick={() => openThread()}>
                    <Plus />
                    New session
                    <span className="grow" />
                    <kbd>Ctrl N</kbd>
                  </button>
                ) : (
                  <button
                    className="new"
                    onClick={() => {
                      H('selector')
                    }}
                  >
                    <Box />
                    Select model
                    <span className="grow" />
                    <kbd>Ctrl M</kbd>
                  </button>
                )}
                {mode === 0 && (
                  <div className="relative">
                    <button
                      className="workspace"
                      data-tip={path}
                      onClick={(e) => {
                        e.stopPropagation()
                        W(!workspace)
                      }}
                    >
                      <Folder />
                      <span className="grow clip">
                        {path === state.root + '\\Workspace' ? 'Local workspace' : leaf(path)}
                      </span>
                      <ChevronsUpDown />
                    </button>
                    {workspace && (
                      <div className="menu workspaces">
                        {[...new Set([s.workspace, ...s.workspaces])].map((x) => (
                          <button
                            key={x}
                            onClick={() => {
                              save({ workspace: x })
                              openThread()
                            }}
                          >
                            <span className="clip">{x}</span>
                          </button>
                        ))}
                        <button onClick={() => act('folder', 'workspace').then((v) => v && openThread())}>
                          <FolderOpen />
                          Open folder…
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="sideheading">
                <span className="label">{mode === 0 ? 'Sessions' : 'Generations'}</span>
                <span className="grow" />
                <button
                  className="icon"
                  aria-label="Filter history"
                  onClick={() => {
                    if (q) Q('')
                    else search.current?.focus()
                  }}
                >
                  {q ? <X /> : <SlidersHorizontal />}
                </button>
              </div>
              <input
                ref={search}
                className={'sidefilter ' + (q ? 'shown' : '')}
                value={q}
                onChange={(e) => Q(e.target.value)}
                placeholder="Filter history…"
              />
              <div className="scroll sidebody">
                {mode === 0
                  ? items.map((t) => (
                      <div
                        className={'sideitem ' + (id === t.id ? 'active' : '')}
                        key={t.id}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          U({ id: t.id, x: e.clientX, y: e.clientY })
                        }}
                      >
                        <button className="plain grow" onClick={() => openThread(t.id)}>
                          {state.busy.includes(t.id) ? (
                            <Squid size={18} />
                          ) : (
                            <MessageSquare />
                          )}
                          <span className="clip">{t.title}</span>
                        </button>
                        <button
                          className="icon"
                          aria-label="Session options"
                          onClick={(e) => {
                            e.stopPropagation()
                            U({ id: t.id, x: e.clientX, y: e.clientY })
                          }}
                        >
                          <Ellipsis />
                        </button>
                      </div>
                    ))
                  : jobs.map((j) => (
                      <button
                        className={'sidejob ' + (job?.id === j.id ? 'active' : '')}
                        key={j.id}
                        onClick={() => review(j)}
                      >
                        <span className="clip">
                          {j.prompt || j.name}
                          <small>
                            {j.kind} · {j.state}
                          </small>
                        </span>
                      </button>
                    ))}
                {!(mode ? jobs : items).length && (
                  <div className="sideempty">
                    {mode ? <History /> : <MessageSquare />}
                    <b>{q ? 'No matches' : mode ? 'No generations yet' : 'No sessions yet'}</b>
                    <small>
                      {q
                        ? 'Try another search.'
                        : mode
                          ? 'Your outputs will appear here.'
                          : 'Start a session to see it here.'}
                    </small>
                  </div>
                )}
              </div>
              <button className="sidebottom" onClick={() => go('Providers')}>
                <Plug />
                <span className="grow">Providers</span>
                <small>{state.providers.length}</small>
                <ChevronRight />
              </button>
            </aside>
          )}
          <main>
            <div className="crumb">
              <span className="muted">{page === 'Station' ? modes[mode] : 'Station'}</span>
              <ChevronRight />
              <span className="clip">
                {page === 'Station'
                  ? mode === 0
                    ? thread?.title || 'New session'
                    : kind + ' studio'
                  : page === 'Setup'
                    ? 'Setup'
                    : page}
              </span>
              <span className="grow" />
              <button className="policy" onClick={() => H('routing')}>
                {s.policy === 'Free only' ? <Leaf className="green" /> : <Orbit />}
                {s.policy}
                <ChevronDown />
              </button>
              {page === 'Station' && mode === 0 && (
                <button
                  className="icon"
                  data-tip="Built-in browser"
                  aria-label="Toggle browser"
                  aria-pressed={browserOpen}
                  onClick={() => setBrowserOpen(!browserOpen)}
                >
                  <Globe />
                </button>
              )}
              {page === 'Station' && (
                <button
                  className="icon"
                  data-tip="Model details"
                  aria-label="Toggle details"
                  onClick={() => B(!panel)}
                >
                  <PanelRight />
                </button>
              )}
            </div>
            <div className="work">
              <div className="core">
                <Chat active={page === 'Station' && mode === 0} />
                <Studio
                  active={page === 'Station' && mode !== 0}
                  job={state.jobs.find((j) => j.id === job?.id) ?? job}
                  reuse={reuse}
                />
                {page === 'Setup' ? <Setup /> : page !== 'Station' ? <Pages key={page} /> : null}
              </div>
              {browserOpen && page === 'Station' && mode === 0 && (
                <BrowserPanel close={() => setBrowserOpen(false)} />
              )}
              {panel && page === 'Station' && (
                <section className="details scroll">
                  {selected ? (
                    <ModelDetails key={selected.id} route={selected} close={() => B(false)} />
                  ) : (
                    <div className="pad muted">Select a model to view capabilities.</div>
                  )}
                </section>
              )}
            </div>
          </main>
        </div>
        <footer className="status">
          <button onClick={() => go('Diagnostics')}>
            <i />
            Station ready
          </button>
          <span className="divider" />
          <button onClick={() => go('Models')}>
            <Box />
            {new Set(state.routes.filter((r) => !r.missing).map((r) => r.key)).size} models
          </button>
          {testProgress && (
            <button
              onClick={() => {
                go('Models')
              }}
            >
              <LoaderCircle className="spin" />
              Testing {testProgress}
            </button>
          )}
          {runningJobs > 0 && (
            <button onClick={() => go('History')}>
              <Squid size={18} />
              {runningJobs} jobs
            </button>
          )}
          <span className="grow" />
          <button onClick={() => go('Settings')}>
            <Database />
            Local storage
          </button>
          <span className="divider" />
          <span>v{version}</span>
        </footer>
        {menu && menuThread && (
          <div className="menu" style={{ left: menu.x, top: Math.min(menu.y, innerHeight - 135) }}>
            <button
              onClick={() => {
                V(menuThread.title)
                XI({ title: 'Rename session', body: menu.id })
                H('rename')
              }}
            >
              <FilePenLine />
              Rename
            </button>
            <button
              onClick={() => act('session', { id: menu.id, op: 'fork' }).then((v) => v && openThread(v))}
            >
              <GitFork />
              Branch session
            </button>
            <button
              onClick={() => {
                XI({ title: 'Delete session?', body: menu.id })
                H('delete')
              }}
              className="red"
            >
              <Trash2 />
              Delete
            </button>
          </div>
        )}
        {modal === 'connect' && <Connect close={close} />}
        {modal === 'selector' && (
          <Modal title={'Select model · ' + kind} wide close={close}>
            <ModelList selector />
          </Modal>
        )}
        {modal === 'detail' && detail && (
          <Modal title="Model details" close={close}>
            <ModelDetails route={detail} close={close} />
          </Modal>
        )}
        {modal === 'routing' && (
          <Modal title="Routing preferences" close={close}>
            <div className="pad">
              <Routing />
            </div>
          </Modal>
        )}
        {modal === 'inspect' && (
          <Modal title={inspect.title} close={close} wide>
            <pre className="pad diff">
              {inspect.body.split('\n').map((line, i) => (
                <div key={i} className={line.startsWith('+') ? 'green' : line.startsWith('-') ? 'red' : ''}>
                  {line}
                </div>
              ))}
            </pre>
          </Modal>
        )}
        {['rename', 'delete'].includes(modal) && (
          <Modal title={inspect.title} close={close}>
            <div className="pad stack">
              {modal === 'rename' ? (
                <input autoFocus value={rename} onChange={(e) => V(e.target.value)} />
              ) : (
                <p>The conversation will be removed from OpenCode and this station.</p>
              )}
              <button
                className={modal === 'delete' ? 'danger' : 'primary'}
                onClick={async () => {
                  try {
                    await call('session', { op: modal, id: inspect.body, arg: rename })
                    if (modal === 'delete' && id === inspect.body) openThread()
                    close()
                  } catch {}
                }}
              >
                {modal === 'delete' ? 'Delete' : 'Save'}
              </button>
            </div>
          </Modal>
        )}
        {modal === 'palette' && (
          <Modal title="Command palette" close={close}>
            <div className="palette">
              <label className="search">
                <Search />
                <input
                  autoFocus
                  value={query}
                  placeholder="Search sessions, models and actions…"
                  onChange={(e) => {
                    F(e.target.value)
                    I(0)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && commands[idx]) {
                      close()
                      commands[idx].run()
                    }
                    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                      e.preventDefault()
                      const n = Math.max(
                        0,
                        Math.min(commands.length - 1, idx + (e.key === 'ArrowUp' ? -1 : 1)),
                      )
                      I(n)
                      document.getElementById('cmd' + n)?.scrollIntoView({ block: 'nearest' })
                    }
                  }}
                />
              </label>
              <div className="scroll">
                {commands.map((c, i) => (
                  <button
                    key={i}
                    id={'cmd' + i}
                    className={i === idx ? 'active' : ''}
                    onClick={() => {
                      close()
                      c.run()
                    }}
                  >
                    <span className="clip grow">{c.label}</span>
                    <small>{c.key}</small>
                  </button>
                ))}
                {!commands.length && <p className="pad">No results</p>}
              </div>
            </div>
          </Modal>
        )}
        {notice && (
          <button className="toast" onClick={() => N('')}>
            {notice}
            <X />
          </button>
        )}
        <Tooltip />
      </div>
    </AppContext.Provider>
  )
}
const root = createRoot(document.getElementById('root')!)
call('snapshot')
  .then((initial) => root.render(<Station initial={initial} />))
  .catch((e) => root.render(<p className="pad">{e.message}</p>))
