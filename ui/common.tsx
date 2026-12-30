import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Brain,
  ChevronDown,
  CircleHelp,
  Image as Picture,
  Layers,
  Skull,
  Smile,
  Snail,
  Type,
  Zap,
  X,
  ArrowLeft,
  Box,
  Check,
  Leaf,
  LockKeyhole,
} from 'lucide-react'
import { BrandIcon } from './brand'
import {
  grade,
  policies,
  recommendedRoutes,
  labOf,
  rank,
  speedNames,
  type Snapshot,
  type Kind,
  type Settings,
  type Route,
  type Job,
} from '../shared/core'
declare global {
  interface Window {
    station: {
      call: (op: string, x?: any) => Promise<any>
      listen: (cb: (type: string, data: any) => void) => () => void
    }
  }
}
export const call = window.station.call
export const act = (op: string, x?: any) => call(op, x).catch(() => undefined)
export const save = (x: Partial<Settings>) => act('settings', x)
export const date = (at?: number) =>
  at
    ? new Date(at).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—'
export const number = (x?: number, d = 0) =>
  x == null ? '—' : x.toLocaleString(undefined, { maximumFractionDigits: d })
export const leaf = (s: string) => s.split(/[\\/]/).pop() || s
export const modeOf = (kind: Kind) => (kind === 'Chat' ? 0 : ['Image', 'Video'].includes(kind) ? 1 : 2)
export const pages = [
  'Station',
  'Providers',
  'Models',
  'Favorites',
  'Performance',
  'History',
  'Diagnostics',
  'Settings',
  'Setup',
] as const
export type Page = (typeof pages)[number]
export type Ctx = {
  state: Snapshot
  mode: number
  kind: Kind
  setKind: (k: Kind) => void
  go: (p: Page) => void
  page: Page
  modal: (p: string) => void
  selected?: Route
  pin: string
  select: (r: Route, pin: string) => void
  details: (r: Route) => void
  openThread: (id?: string) => void
  id: string
  review: (j: Job, reuse?: boolean) => void
  inspect: (title: string, body: string) => void
  toast: (s: string) => void
}
export const AppContext = createContext<Ctx>(null!)
export const useApp = () => useContext(AppContext)
export function preferred(state: Snapshot, routes: Route[], pin = '') {
  return routes.find((r) => r.id === pin) ?? rank(routes, state.settings, state.stats)[0] ?? routes[0]
}
export function nameOf(state: Snapshot, r?: Route) {
  return state.providers.find((p) => p.id === r?.pid)?.name ?? 'Disconnected'
}
export function Select({
  value,
  items,
  onChange,
  label,
  className,
}: {
  value: string
  items: readonly (string | [string, string])[]
  onChange: (s: string) => void
  label?: string
  className?: string
}) {
  return (
    <label className={'select ' + (className || '')}>
      <select aria-label={label || value} value={value} onChange={(e) => onChange(e.target.value)}>
        {items.map((x) =>
          Array.isArray(x) ? (
            <option key={x[0]} value={x[0]}>
              {x[1]}
            </option>
          ) : (
            <option key={x} value={x}>
              {x}
            </option>
          ),
        )}
      </select>
      <ChevronDown size={13} />
    </label>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section role="dialog" aria-label={title} className={'modal ' + (wide ? 'wide' : '')}>
        <header>
          <strong>{title}</strong>
          <span className="grow" />
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>
  )
}
export function Empty({
  icon,
  head,
  body,
  children,
}: {
  icon: ReactNode
  head: string
  body: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      {icon}
      <strong>{head}</strong>
      <p>{body}</p>
      {children}
    </div>
  )
}
export function Field({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return (
    <div className="field">
      <span>{label}</span>
      {children}
      {note && <small>{note}</small>}
    </div>
  )
}
export function Switch({
  label,
  value,
  change,
  note,
}: {
  label: string
  value: boolean
  change: (v: boolean) => void
  note?: string
}) {
  return (
    <div className="row between">
      <div>
        {label}
        {note && <small>{note}</small>}
      </div>
      <button
        className={'switch ' + (value ? 'on' : '')}
        aria-pressed={value}
        aria-label={label}
        onClick={() => change(!value)}
      >
        <i />
      </button>
    </div>
  )
}
export function Routing() {
  const { state } = useApp(),
    s = state.settings
  return (
    <div className="stack">
      <Field label="Routing policy">
        <Select
          value={s.policy}
          items={policies}
          onChange={(policy) => save({ policy: policy as Settings['policy'] })}
        />
      </Field>
      <Switch
        label="Allow paid and unpriced inference"
        value={s.paid}
        change={(paid) => save({ paid })}
        note="Applies to all policies except Free only. Account usage may consume credits."
      />
      <div className="note row">
        {s.policy === 'Free only' || !s.paid ? (
          <>
            <Leaf />
            Free-labeled routes, local inference and eligible user-declared free routes can be used.
          </>
        ) : (
          <>
            <LockKeyhole />
            Paid and unknown rates are authorized. Check your provider’s billing limits.
          </>
        )}
      </div>
      <small>
        Auto fallback can retry a rejected chat request on another authorized route for the same verified
        version. Media jobs are submitted once.
      </small>
    </div>
  )
}
export function Indicators({ r }: { r: Route }) {
  const { state } = useApp(),
    stat = state.stats[r.id],
    n = grade(stat, state.settings.limits)
  const Speed = [Snail, Snail, Smile, Zap, Zap, CircleHelp, Skull][n]
  const all = new Set([...(r.input ?? []), ...(r.output ?? [])])
  const Mod =
    !r.input?.length || !r.output?.length
      ? CircleHelp
      : all.size >= 3
        ? Layers
        : all.size === 1 && all.has('text')
          ? Type
          : all.has('image')
            ? Picture
            : CircleHelp
  const tip = `${speedNames[n]}${stat?.speed != null ? ` · ${number(stat.speed, 1)} tok/s\n${stat.samples.length} of 5 speed samples${stat.samples.some((x) => x.estimated) ? ' · includes estimates' : ''}` : ' · no measurable rate'}${stat?.latency != null ? `\n${number(stat.latency)} ms to first token · ${stat.latencyCount}/5` : ''}`
  return (
    <span className="indicators">
      <span data-tip={tip} className={['darkred', 'notice', 'green', 'blue', 'purple', '', 'muted'][n]}>
        <Speed />
      </span>
      <span
        data-tip={r.context ? `${number(r.context)} tokens` : 'Unknown context limit'}
        className={r.context ? (r.context < 128000 ? 'red' : r.context < 500000 ? 'green' : 'purple') : ''}
      >
        {r.context ? <Brain /> : <CircleHelp />}
      </span>
      <span
        data-tip={`Input: ${r.input?.join(', ') || 'Unknown'}\nOutput: ${r.output?.join(', ') || 'Unknown'}`}
      >
        <Mod />
      </span>
    </span>
  )
}
export function ModelButton() {
  const { selected, modal, state, pin, kind, select } = useApp()
  const [open, setOpen] = useState(false)
  const [now, tick] = useState(Date.now)
  const wrap = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const timer = window.setInterval(() => tick(Date.now()), 60000)
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const keys = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', keys)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', keys)
      window.clearInterval(timer)
    }
  }, [open])
  const recs = useMemo(() => (open ? recommendedRoutes(state, kind, now) : []), [state, kind, now, open])
  return (
    <span
      className="relative modelwrap"
      ref={wrap}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <button
        className="modelbutton"
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={
          selected
            ? `${nameOf(state, selected)} · ${pin ? 'Pinned' : 'Automatic'}`
            : 'Choose a model · Ctrl+M'
        }
        onClick={() => {
          tick(Date.now())
          setOpen(!open)
        }}
      >
        {selected ? (
          <BrandIcon route={selected} provider={state.providers.find((p) => p.id === selected.pid)} />
        ) : (
          <Box />
        )}
        <span className="clip">{selected?.name || 'Select model'}</span>
        {selected && <Indicators r={selected} />}
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="menu recmenu" role="menu" aria-label="Recommended models">
          <div className="label rec-title">Recommended free</div>
          {recs.map((r) => (
            <button
              key={r.id}
              className="between"
              onClick={() => {
                setOpen(false)
                select(r, r.id)
              }}
            >
              <BrandIcon route={r} provider={state.providers.find((p) => p.id === r.pid)} />
              <span className="grow left clip">
                {r.name}
                <small className="clip">
                  {labOf(
                    r,
                    state.providers.find((p) => p.id === r.pid),
                  )}{' '}
                  · {nameOf(state, r)}
                </small>
              </span>
              {r.free && <small className="green">Free</small>}
              <Indicators r={r} />
            </button>
          ))}
          {!recs.length && <div className="rec-empty muted">No eligible free recommendations right now.</div>}
          <button
            className="between rec-other"
            onClick={() => {
              setOpen(false)
              modal('selector')
            }}
          >
            Select other model
            <ChevronDown size={13} style={{ transform: 'rotate(-90deg)' }} />
          </button>
        </div>
      )}
    </span>
  )
}
export function Tooltip() {
  const [tip, set] = useState<{ text: string; x: number; y: number } | null>(null)
  useEffect(() => {
    let timer: number
    const hide = () => {
      clearTimeout(timer)
      set(null)
    }
    function show(e: MouseEvent) {
      hide()
      const el = (e.target as HTMLElement).closest('[data-tip]') as HTMLElement | null
      if (!el?.dataset.tip) return
      const b = el.getBoundingClientRect()
      timer = window.setTimeout(
        () =>
          set({
            text: el.dataset.tip!,
            x: Math.max(80, Math.min(innerWidth - 130, b.left + b.width / 2)),
            y: b.bottom + 8,
          }),
        420,
      )
    }
    document.addEventListener('mouseover', show)
    document.addEventListener('mousedown', hide)
    document.addEventListener('scroll', hide, true)
    return () => {
      hide()
      document.removeEventListener('mouseover', show)
      document.removeEventListener('mousedown', hide)
      document.removeEventListener('scroll', hide, true)
    }
  }, [])
  return tip ? (
    <div className="tooltip" style={{ left: tip.x, top: tip.y > innerHeight - 80 ? tip.y - 72 : tip.y }}>
      {tip.text}
    </div>
  ) : null
}
export function Back({ fn }: { fn: () => void }) {
  return (
    <button onClick={fn}>
      <ArrowLeft />
      Back
    </button>
  )
}
export function Done() {
  return <Check className="green" size={16} />
}
