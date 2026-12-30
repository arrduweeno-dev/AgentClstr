import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import {
  ArrowRight,
  Box,
  ChevronRight,
  Cloud,
  ExternalLink,
  FileUp,
  Fingerprint,
  LoaderCircle,
  LockKeyhole,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Star,
  Trash2,
  Route as RouteIcon,
  Check,
  ChevronDown,
  Gauge,
} from 'lucide-react'
import { TestPanel } from './benchmark'
import { adapters, webSites, grade, speedNames, groups, fuzzy, kinds, type Route } from '../shared/core'
import { BrandIcon } from './brand'
import {
  act,
  Back,
  call,
  date,
  Done,
  Empty,
  Field,
  Indicators,
  Modal,
  nameOf,
  number,
  preferred,
  Routing,
  save,
  Select,
  Switch,
  useApp,
} from './common'

const providerNames = Object.keys(adapters).sort((a, b) => a.localeCompare(b))
function ProviderPicker({
  value,
  choose,
  query,
  search,
}: {
  value: string
  choose: (name: string) => void
  query: string
  search: (s: string) => void
}) {
  const term = query.trim().toLowerCase()
  const matches = providerNames.filter((name) =>
    [name, adapters[name].catalog, adapters[name].base].some((s) => s?.toLowerCase().includes(term)),
  )
  function select(name: string) {
    search('')
    choose(name)
  }
  return (
    <Field label="Provider">
      <input
        type="search"
        aria-label="Find provider"
        placeholder={`Search ${providerNames.length} connections by name or host`}
        value={query}
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && matches.length === 1) select(matches[0])
        }}
      />
      {term ? (
        <div className="provider-results scroll">
          {matches.map((name) => (
            <button className="plain" key={name} onClick={() => select(name)}>
              <strong>{name}</strong>
              <small>{adapters[name].base && new URL(adapters[name].base).host}</small>
            </button>
          ))}
          {!matches.length && <small>No matches. Clear your search or select Custom gateway.</small>}
        </div>
      ) : (
        <Select label="Provider" value={value} items={providerNames} onChange={select} />
      )}
    </Field>
  )
}

function PublicCatalog({ adapter }: { adapter: string }) {
  const [models, setModels] = useState<string[]>()
  const [query, search] = useState('')
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const filtered = models?.filter((id) => id.toLowerCase().includes(query.toLowerCase()))
  async function preview() {
    setLoading(true)
    setFailed(false)
    try {
      setModels(await call('previewModels', adapter))
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }
  if (!models)
    return (
      <button disabled={loading} onClick={preview}>
        {loading
          ? 'Loading public catalog…'
          : failed
            ? 'Catalog unavailable · Retry'
            : 'Preview public models without a key'}
      </button>
    )
  return (
    <div className="stack">
      <div className="row">
        <strong className="grow">
          {filtered?.length} of {models.length} public models
        </strong>
        <button className="plain" onClick={() => setModels(undefined)}>
          Hide
        </button>
      </div>
      <small>Account access and pricing may differ. Connect to load your routes.</small>
      <input
        aria-label="Search public models"
        placeholder="Filter by model ID"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="provider-results scroll">
        {filtered?.map((id) => (
          <code key={id}>{id}</code>
        ))}
      </div>
    </div>
  )
}

export function Connect({ close }: { close: () => void }) {
  const { state } = useApp()
  const [query, search] = useState('')
  const [tab, T] = useState('API / Local'),
    [a, A] = useState('OpenAI'),
    [base, B] = useState(adapters.OpenAI.base)
  const [name, N] = useState(''),
    [key, K] = useState(''),
    [raw, R] = useState(''),
    [batch, J] = useState<any[]>([]),
    [busy, W] = useState(false)
  const [reveal, V] = useState(false)
  const [declaredFree, DF] = useState(false)
  const local = adapters[a].local
  useEffect(
    () => () => {
      void act('clearImport')
    },
    [],
  )
  async function run(fn: () => Promise<any>) {
    W(true)
    try {
      await fn()
      close()
    } catch {
    } finally {
      W(false)
    }
  }
  return (
    <Modal title="Connect a provider" close={close}>
      <div className="pad stack">
        <div className="tabs">
          {['API / Local', 'Bulk import', 'Accounts'].map((t) => (
            <button key={t} className={t === tab ? 'active' : ''} onClick={() => T(t)}>
              {t}
            </button>
          ))}
        </div>
        {tab === 'API / Local' ? (
          <>
            <ProviderPicker
              value={a}
              query={query}
              search={search}
              choose={(v) => {
                A(v)
                B(adapters[v].base)
                K('')
                N('')
                DF(false)
              }}
            />
            {!query.trim() && (
              <>
                <Field
                  label="Authorized API base URL"
                  note={
                    local
                      ? 'Loopback only. Select a locally hosted model, not a paid remote proxy.'
                      : 'Your key is bound to this URL. Redirects are refused.'
                  }
                >
                  <input
                    readOnly={!local && a !== 'Custom gateway' && a !== 'Cloudflare Workers AI'}
                    value={base}
                    aria-label="Authorized API base URL"
                    placeholder="https://gateway.example/v1"
                    onChange={(e) => B(e.target.value)}
                  />
                </Field>
                {adapters[a].publicList && <PublicCatalog key={a} adapter={a} />}
                <Field label={`API key${local || a === 'Custom gateway' ? ' · optional' : ''}`}>
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder="Paste key"
                    value={key}
                    onChange={(e) => K(e.target.value)}
                  />
                </Field>
                <Field label="Connection name · optional">
                  <input placeholder={a} value={name} onChange={(e) => N(e.target.value)} />
                </Field>
                <Switch
                  label="Treat as free"
                  value={declaredFree}
                  change={DF}
                  note="If the catalog has no Free-labeled models, allow unpriced models on your declared free connection. Provider billing and limits still apply."
                />
                <div className="note row">
                  <LockKeyhole />
                  Protected by Windows DPAPI for your user account.
                </div>
                <button
                  className="primary"
                  disabled={busy || !base || (!key && !local && a !== 'Custom gateway')}
                  onClick={() => run(() => call('connect', { adapter: a, base, name, key, declaredFree }))}
                >
                  {busy ? <LoaderCircle className="spin" /> : <Plug />}Connect & discover
                </button>
                <button disabled={busy} onClick={() => run(() => call('speech'))}>
                  Use Windows Speech · offline
                </button>
              </>
            )}
          </>
        ) : tab === 'Bulk import' ? (
          <>
            {!batch.length ? (
              <>
                <p>
                  Paste provider-key pairs, JSON or a .env file. Review every destination before connecting.
                </p>
                <textarea
                  rows={7}
                  className={'mono ' + (reveal ? '' : 'private')}
                  spellCheck={false}
                  value={raw}
                  onChange={(e) => R(e.target.value)}
                  placeholder="OPENAI_API_KEY=…"
                />
                <div className="row">
                  <button onClick={() => V(!reveal)}>{reveal ? 'Hide' : 'Show'} text</button>
                  <button onClick={() => act('pick', 'keys').then((v) => v && J(v))}>
                    <FileUp />
                    Import file
                  </button>
                  <div className="grow" />
                  <button
                    className="primary"
                    disabled={!raw.trim()}
                    onClick={() =>
                      act('stage', raw).then((v) => {
                        if (v) {
                          J(v)
                          R('')
                        }
                      })
                    }
                  >
                    Review keys
                    <ArrowRight />
                  </button>
                </div>
              </>
            ) : (
              <>
                <small>
                  Only selected destinations receive their matching key. Use the API tab for other gateways.
                </small>
                <div className="scroll compactlist">
                  {batch.map((v, i) => (
                    <div className="stack" key={v.ref}>
                      <div className="row">
                        <code>{v.mask}</code>
                        <Select
                          value={v.adapter}
                          items={[
                            ['', 'Skip / unknown'],
                            ...Object.keys(adapters).filter((k) => !adapters[k].local && adapters[k].base),
                          ]}
                          onChange={(adapter) => J(batch.map((b, j) => (j === i ? { ...b, adapter } : b)))}
                        />
                      </div>
                      <small>{adapters[v.adapter]?.base || 'No destination'}</small>
                    </div>
                  ))}
                </div>
                <button
                  className="primary"
                  disabled={busy || !batch.some((b) => b.adapter)}
                  onClick={() =>
                    run(async () => {
                      for (const v of batch)
                        if (v.adapter)
                          await call('connect', {
                            adapter: v.adapter,
                            base: adapters[v.adapter].base,
                            ref: v.ref,
                          })
                    })
                  }
                >
                  {busy ? 'Discovering…' : 'Authorize selected destinations'}
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <strong>Claude Free · Experimental web bridge</strong>
            <p>
              Sign in in the separate Claude window. In Build mode, Claude can request workspace tools. Your
              text conversation and tool results go back to that window. The site chooses the model and
              enforces usage limits. No attachments.
            </p>
            <button className="primary" disabled={busy} onClick={() => run(() => call('claudeWeb'))}>
              <Fingerprint />I use Claude Free · Connect
            </button>
            <strong>ChatGPT via OpenCode v2</strong>
            <p>
              Connect OpenAI with ChatGPT in your running OpenCode v2 app first. This uses its signed-in
              service. Text only, without token streaming or privileged prompts. Plan eligibility varies.
            </p>
            <button className="primary" disabled={busy} onClick={() => run(() => call('account'))}>
              <Fingerprint />
              Link existing ChatGPT connection
            </button>
            <div className="label">Manual website access</div>
            <small>Opens your browser. No session tokens, tools or automated messaging are shared.</small>
            {Object.keys(webSites).map((x) => (
              <button className="between" key={x} onClick={() => act('site', x)}>
                {x}
                <ExternalLink />
              </button>
            ))}
          </>
        )}
        {busy && <small>{state.activity[0]?.line || 'Connecting…'}</small>}
      </div>
    </Modal>
  )
}
export function Providers({ short = false }: { short?: boolean }) {
  const { state, modal, go } = useApp()
  const [remove, D] = useState('')
  return (
    <div className="stack">
      <div className="row">
        <span className="muted grow">{state.providers.length} connections</span>
        <button onClick={() => act('refresh')} disabled={!state.providers.length}>
          <RefreshCw />
          Refresh all
        </button>
        <button className="primary" onClick={() => modal('connect')}>
          <Plus />
          Connect provider
        </button>
      </div>
      {!state.providers.length ? (
        <Empty
          icon={<Plug />}
          head="Add your first connection"
          body="Connect API keys, an existing account or a local server to discover models."
        >
          <div className="row muted">
            <ShieldCheck />
            Windows-protected storage
          </div>
        </Empty>
      ) : (
        <div className="list">
          {state.providers.map((p) => {
            const busy = state.busy.includes(p.id),
              n = state.routes.filter((r) => r.pid === p.id && !r.missing).length
            return (
              <div className="stack entry" key={p.id}>
                <div className="row">
                  <div className="badge">{adapters[p.adapter]?.local ? <Server /> : <Cloud />}</div>
                  <div className="grow">
                    <strong>
                      {p.name}
                      {p.declaredFree && <small className="green"> · Free (user-declared)</small>}
                    </strong>
                    <small className="break">
                      {p.base} {p.mask}
                    </small>
                  </div>
                  <button className="plain" onClick={() => go('Models')}>
                    {n} {n === 1 ? 'model' : 'models'}
                  </button>
                  <button
                    className="icon"
                    aria-label="Refresh provider"
                    disabled={busy}
                    onClick={() => act('refresh', { id: p.id })}
                  >
                    <RefreshCw className={busy ? 'spin' : ''} />
                  </button>
                  <button className="icon" aria-label="Disconnect" onClick={() => D(p.id)}>
                    <Trash2 />
                  </button>
                </div>
                {busy ? (
                  <small className="accent">Discovering models…</small>
                ) : p.error ? (
                  <small className="red">{p.error}</small>
                ) : (
                  <small className="row">
                    <Done />
                    Catalog refreshed {date(p.last)} · {p.quota || 'Quota not reported'}
                  </small>
                )}
                {p.adapter === 'ElevenLabs' && (
                  <button disabled={busy} onClick={() => act('music', p.id)}>
                    {p.music ? 'Hide manual Music routes' : 'I have Music API access · add documented models'}
                  </button>
                )}
                {remove === p.id && (
                  <div className="row">
                    Remove key and routes?
                    <span className="grow" />
                    <button onClick={() => D('')}>Cancel</button>
                    <button className="danger" onClick={() => act('remove', p.id)}>
                      Disconnect
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
      {!short && (
        <div className="note">
          Catalog access does not guarantee generation access. Keys are tested only against their selected
          gateway. Free-tier limits depend on your account and region.
        </div>
      )}
    </div>
  )
}
export function ModelList({
  favorites = false,
  selector = false,
}: {
  favorites?: boolean
  selector?: boolean
}) {
  const { state, details, kind, selected, pin, go, select, modal } = useApp()
  const [testing, setTesting] = useState(false)
  const [limit, setLimit] = useState(80)
  const [q, Q] = useState(''),
    [provider, P] = useState(''),
    [speed, S] = useState(''),
    [family, F] = useState(''),
    [ctx, C] = useState(''),
    [mod, M] = useState(selector ? (kind as string) : ''),
    [only, O] = useState(false),
    [order, B] = useState('Recent'),
    [i, I] = useState(0)
  const [open, U] = useState(''),
    [pins, L] = useState<Record<string, string>>({}),
    s = state.settings
  const rows = useMemo(() => {
    const filtered = state.routes.filter(
      (r) =>
        !r.missing &&
        (!favorites || s.favorites.includes(r.key)) &&
        (!provider || r.pid === provider) &&
        (!family || r.family === family) &&
        (!speed || speedNames[grade(state.stats[r.id], s.limits)] === speed) &&
        (!ctx || r.context! >= Number(ctx)) &&
        (!mod || mod === r.kind || (mod === 'Vision' && r.input?.includes('image'))) &&
        (!only || r.free) &&
        fuzzy(q, r.name + ' ' + r.model + ' ' + (r.originalName || '') + ' ' + nameOf(state, r)),
    )
    const result = groups(filtered).map((list) => {
      const key = list[0].key
      const candidate = pins[key] ?? (key === selected?.key ? pin : '')
      const pref = list.some((x) => x.id === candidate) ? candidate : ''
      const r = preferred(state, list, pref)
      return { r, list, pref, providers: new Set(list.map((t) => t.pid)).size }
    })
    const score = (r: Route) =>
      order === 'Speed'
        ? state.stats[r.id]?.speed
        : order === 'Context'
          ? r.context
          : order === 'Recent'
            ? state.stats[r.id]?.used
            : 0
    return result.sort((a, b) => (score(b.r) || 0) - (score(a.r) || 0) || a.r.name.localeCompare(b.r.name))
  }, [q, state, provider, speed, family, ctx, mod, only, order, favorites, pins, pin, selected])
  useEffect(() => {
    I(0)
    setLimit(80)
  }, [q, provider, speed, family, ctx, mod, only, order])
  function toggle(r: Route) {
    save({
      favorites: s.favorites.includes(r.key)
        ? s.favorites.filter((k) => k !== r.key)
        : [...s.favorites, r.key],
    })
  }
  function pick(r: Route, p: string) {
    if (r.kind === 'Other') return details(r)
    select(r, p || s.policy === 'Manual' || provider ? r.id : '')
  }
  function keyboard(e: KeyboardEvent) {
    if ((e.target as HTMLElement).tagName === 'SELECT') return
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      const n = Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))
      I(n)
      if (n >= limit) setLimit(limit + 80)
      requestAnimationFrame(() =>
        document.querySelector(`[data-row="${n}"]`)?.scrollIntoView({ block: 'nearest' }),
      )
    }
    if (e.key === 'Enter' && rows[i] && (e.target as HTMLElement).tagName === 'INPUT')
      pick(rows[i].r, rows[i].pref)
  }
  if (testing) return <TestPanel initial={q} back={() => setTesting(false)} />
  return (
    <div className="models" onKeyDown={keyboard}>
      <div className="row">
        <label className="search">
          <Search />
          <input
            autoFocus
            placeholder="Find a model or provider…"
            value={q}
            onChange={(e) => Q(e.target.value)}
          />
          <small>{rows.length}</small>
        </label>
        {(!selector || kind === 'Chat') && (
          <button onClick={() => setTesting(true)} data-tip="Choose providers and run sequential speed tests">
            <Gauge />
            Test
          </button>
        )}
      </div>
      <div className="filters">
        <Select
          label="Provider"
          items={[['', 'Provider'], ...state.providers.map((p) => [p.id, p.name] as [string, string])]}
          value={provider}
          onChange={P}
        />
        {!selector && (
          <Select label="Modality" items={[['', 'Modality'], ...kinds, 'Vision']} value={mod} onChange={M} />
        )}
        <Select
          label="Family"
          items={[['', 'Family'], ...new Set(state.routes.map((r) => r.family))]}
          value={family}
          onChange={F}
        />
        <Select label="Speed" items={[['', 'Speed'], ...speedNames]} value={speed} onChange={S} />
        <Select
          label="Context"
          items={[
            ['', 'Context'],
            ['128000', '128K+'],
            ['500000', '500K+'],
          ]}
          value={ctx}
          onChange={C}
        />
        <button className={only ? 'chosen' : ''} onClick={() => O(!only)}>
          Free only
        </button>
        <span className="grow" />
        <Select label="Sort" items={['Recent', 'A–Z', 'Speed', 'Context']} value={order} onChange={B} />
      </div>
      <div
        className="scroll modelrows"
        onScroll={(e) => {
          const el = e.currentTarget
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 200 && limit < rows.length)
            setLimit((v) => v + 80)
        }}
      >
        {rows.slice(0, limit).map(({ r, list, pref, providers }, index) => {
          const st = state.stats[r.id],
            active = s.favorites.includes(r.key)
          return (
            <div
              key={r.key}
              className={'modelrow ' + (index === i ? 'focus' : '')}
              data-row={index}
              onContextMenu={(e) => {
                e.preventDefault()
                details(r)
              }}
            >
              <div className="row tight">
                <button
                  className={'icon ' + (active ? 'accent' : '')}
                  aria-label="Favorite"
                  onClick={() => toggle(r)}
                >
                  <Star fill={active ? 'currentColor' : 'none'} />
                </button>
                <button className="plain grow choose" onClick={() => pick(r, pref)}>
                  <BrandIcon route={r} provider={state.providers.find((p) => p.id === r.pid)} />
                  <span className="clip">{r.name}</span>
                  {selected?.id === r.id && <Done />}
                  {r.free && (
                    <small className="green" data-tip={r.freeBasis ? `Free by ${r.freeBasis}` : undefined}>
                      Free
                    </small>
                  )}
                  {st?.status && st.status !== 'Ready' && <small className="notice">{st.status}</small>}
                </button>
                <button className="plain route" onClick={() => U(open === r.key ? '' : r.key)}>
                  <span className="clip">{nameOf(state, r)}</span>
                  {providers > 1 && ` +${providers - 1}`}
                  <ChevronDown size={13} />
                </button>
                <Indicators r={r} />
                <button className="icon" aria-label="Model details" onClick={() => details(r)}>
                  <ChevronRight />
                </button>
              </div>
              {open === r.key && (
                <div className="sublist">
                  {[{ id: '', name: 'Automatic' }, ...list].map((t) => (
                    <button
                      className="plain between"
                      key={t.id}
                      onClick={() => {
                        L({ ...pins, [r.key]: t.id })
                        if (!selector && selected?.key === r.key)
                          select(t.id ? (t as Route) : preferred(state, list), t.id)
                      }}
                    >
                      {t.id ? (
                        <>
                          <BrandIcon
                            route={t as Route}
                            provider={state.providers.find((p) => p.id === (t as Route).pid)}
                          />
                          <span className="grow left clip">
                            {nameOf(state, t as Route)}
                            <small className="clip" data-tip={(t as Route).model}>
                              {(t as Route).model}
                            </small>
                          </span>
                        </>
                      ) : (
                        'Automatic'
                      )}
                      {t.id && (t as Route).free && <small className="green">Free</small>}
                      {t.id && <Indicators r={t as Route} />}
                      {t.id === pref && <Check size={14} />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        {!rows.length && (
          <Empty
            icon={<Box />}
            head={favorites ? 'No matching favorites' : 'No matching models'}
            body={
              state.providers.length
                ? 'Adjust your filters or refresh the provider catalog.'
                : 'Connect a provider to populate your local model registry.'
            }
          >
            <button
              onClick={() => {
                modal('')
                go(favorites ? 'Models' : 'Providers')
              }}
            >
              {favorites ? 'Browse models' : 'Manage providers'}
              <ArrowRight />
            </button>
          </Empty>
        )}
      </div>
    </div>
  )
}
export function ModelDetails({ route, close }: { route: Route; close: () => void }) {
  const { state, select } = useApp()
  const [id, I] = useState(route.id)
  const r = state.routes.find((x) => x.id === id) ?? route
  const matches = state.routes.filter((x) => x.key === r.key)
  const stat = state.stats[r.id]
  return (
    <div className="pad stack">
      <div className="row">
        <BrandIcon route={r} provider={state.providers.find((p) => p.id === r.pid)} size={20} />
        <strong className="grow break">{r.name}</strong>
        <Indicators r={r} />
      </div>
      <Select
        label="Provider"
        value={id}
        onChange={I}
        items={matches.map((x) => [x.id, `${nameOf(state, x)} · ${x.model}`])}
      />
      <dl>
        {Object.entries({
          Identifier: r.model,
          Context: r.context ? number(r.context) + ' tokens' : 'Unknown',
          Input: r.input?.join(', '),
          Output: r.output?.join(', '),
          Method: r.kind === 'Other' ? 'Unsupported' : r.kind,
          'Free routing': r.free ? (r.freeBasis ?? 'Free / local') : 'Not eligible',
          [r.referencePrice ? 'Reference price' : 'Catalog price']:
            r.price == null || r.outputPrice == null
              ? 'Unknown'
              : `$${r.price} in · $${r.outputPrice} out / 1M`,
          Performance: `${speedNames[grade(stat, state.settings.limits)]} · ${number(stat?.speed, 1)} tok/s · ${number(stat?.latency)} ms TTFT`,
          Availability: r.missing ? 'Not listed' : stat?.status || 'Untested',
          Source: r.source,
          Checked: date(r.checked),
        }).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v || 'Unknown'}</dd>
          </div>
        ))}
      </dl>
      {r.note && !r.note.startsWith('User-declared free connection.') && <small>{r.note}</small>}
      <button
        className="primary"
        disabled={r.missing || r.kind === 'Other'}
        onClick={() => {
          select(r, r.id)
          close()
        }}
      >
        Use this provider
        <ArrowRight />
      </button>
    </div>
  )
}
export function Activity() {
  const { state } = useApp()
  return (
    <div className="list">
      {state.activity.length ? (
        state.activity.map((x, i) => (
          <div className="log" key={i}>
            <small>{date(x.at)}</small>
            <span>{x.line}</span>
          </div>
        ))
      ) : (
        <div className="entry muted">No activity yet.</div>
      )}
    </div>
  )
}
const steps = [
  { name: 'Connect providers', body: 'Import API keys, link accounts or connect local models.', icon: Plug },
  { name: 'Discover models', body: 'Sync capabilities and pricing across your connections.', icon: Box },
  {
    name: 'Routing preferences',
    body: 'Choose how requests are routed. Free only by default.',
    icon: RouteIcon,
  },
]
export function Setup() {
  const [i, I] = useState(0)
  const { state, go } = useApp()
  const finish = () => {
    save({ onboarded: true })
    go('Station')
  }
  return (
    <div className="setupwrap scroll">
      <div className={'setup ' + (i ? 'step' : '')}>
        {!i ? (
          <div className="hero">
            <div className="eyebrow">
              <span />
              STATION SETUP
            </div>
            <h1>
              Welcome to <b>AgentClstr</b>
            </h1>
            <p>One workspace for your AI models.</p>
          </div>
        ) : (
          <div className="stephead">
            <div className="eyebrow">
              STATION SETUP &nbsp; / &nbsp; 0{i} OF 0{steps.length}
            </div>
            <h2>{steps[i - 1].name}</h2>
            <div className="steps">
              {steps.map((x, n) => (
                <button
                  key={x.name}
                  data-tip={x.name}
                  className={i > n ? 'active' : ''}
                  onClick={() => I(n + 1)}
                />
              ))}
            </div>
          </div>
        )}
        {!i ? (
          <div className="steplist">
            {steps.map((x, n) => (
              <button key={x.name} onClick={() => I(n + 1)} className="setuprow">
                <span className="stepicon">
                  <x.icon />
                </span>
                <span className="grow">
                  <strong>{x.name}</strong>
                  <small>{x.body}</small>
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
        ) : (
          <div className="stepbody">
            {i === 1 ? (
              <Providers short />
            ) : i === 2 ? (
              <div className="stack">
                <div className="row">
                  <strong className="grow">
                    {state.routes.filter((r) => !r.missing).length} models across {state.providers.length}{' '}
                    providers
                  </strong>
                  <button
                    disabled={!state.providers.length || !!state.busy.length}
                    onClick={() => act('refresh')}
                  >
                    <RefreshCw className={state.busy.length ? 'spin' : ''} />
                    Discover
                  </button>
                </div>
                {!state.providers.length && <button onClick={() => I(1)}>Connect providers</button>}
                <Activity />
              </div>
            ) : (
              <Routing />
            )}
          </div>
        )}
        <footer>
          {i ? (
            <Back fn={() => I(i - 1)} />
          ) : (
            <button className="plain" onClick={finish}>
              Skip setup
            </button>
          )}
          <span className="grow" />
          {i > 0 && i < steps.length && (
            <button className="plain" onClick={finish}>
              Skip setup
            </button>
          )}
          <button className="primary" onClick={() => (i === steps.length ? finish() : I(i + 1))}>
            {!i ? 'Get started' : i === steps.length ? 'Enter station' : 'Continue'}
            <ArrowRight />
          </button>
        </footer>
      </div>
    </div>
  )
}
