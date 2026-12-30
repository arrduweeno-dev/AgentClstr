import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, Play, Search, Square, LoaderCircle } from 'lucide-react'
import { benchmarkPrompt, testBlock, fuzzy, type TestRun, type Route } from '../shared/core'
import { act, number, useApp } from './common'
import { BrandIcon } from './brand'

function Checkbox({
  count,
  total,
  label,
  change,
}: {
  count: number
  total: number
  label: string
  change: () => void
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      disabled={!total}
      checked={!!total && count === total}
      ref={(el) => {
        if (el) el.indeterminate = count > 0 && count < total
      }}
      onChange={change}
    />
  )
}

export function TestPanel({ back, initial }: { back: () => void; initial: string }) {
  const { state } = useApp()
  const [run, setRun] = useState<TestRun>()
  const [chosen, choose] = useState(new Set<string>())
  const [query, search] = useState(initial)
  const [expanded, expand] = useState('')
  const [results, showResults] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const off = window.station.listen((k, v) => {
      if (k === 'tests') {
        setRun(v)
        showResults(true)
      }
    })
    act('testState').then((v) => {
      if (v) {
        setRun(v)
        if (v.active) showResults(true)
      }
    })
    return off
  }, [])
  const items = useMemo(() => {
    const providers = new Map(state.providers.map((p) => [p.id, p]))
    return state.routes
      .filter((r) => r.kind === 'Chat' && !r.missing)
      .map((r) => {
        const p = providers.get(r.pid)
        return { r, provider: p?.name, blocked: testBlock(r, p, state.settings, state.stats[r.id]) }
      })
      .sort((a, b) => a.r.name.localeCompare(b.r.name))
  }, [state])
  const byId = useMemo(() => new Map(items.map((x) => [x.r.id, x])), [items])
  const visible = items.filter(
    ({ r, provider }) => !query || fuzzy(query, `${r.name} ${r.model} ${provider}`),
  )
  const eligible = visible.filter((x) => !x.blocked).map((x) => x.r)
  const ids = items.filter((x) => chosen.has(x.r.id) && !x.blocked).map((x) => x.r.id)
  const count = (rows: Route[]) => rows.reduce((n, r) => n + Number(chosen.has(r.id)), 0)
  function toggle(rows: Route[]) {
    const next = new Set(chosen),
      clear = count(rows) === rows.length
    for (const r of rows)
      if (clear) next.delete(r.id)
      else next.add(r.id)
    choose(next)
  }
  const current = run?.current ? byId.get(run.current) : null
  async function start() {
    setBusy(true)
    const v = await act('startTests', { ids })
    if (v) {
      setRun(v)
      showResults(true)
    }
    setBusy(false)
  }
  return (
    <div className="models testpanel">
      <div className="row">
        <button className="icon" aria-label="Back to models" onClick={back}>
          <ArrowLeft />
        </button>
        <strong>Test speed & availability</strong>
        <span className="grow" />
        {!!run?.total && !run.active && (
          <button onClick={() => showResults(!results)}>{results ? 'Choose routes' : 'Last results'}</button>
        )}
      </div>
      {results && run ? (
        <>
          <div className="stack">
            <div className="row">
              <span>
                {run.active ? 'Testing' : run.cancelled ? 'Stopped' : 'Complete'} · {run.results.length} /{' '}
                {run.total}
              </span>
              {current && (
                <>
                  <LoaderCircle className="spin accent" />
                  <span className="clip">
                    {current.provider} · {current.r.model}
                  </span>
                </>
              )}
              <span className="grow" />
              {run.active && (
                <button onClick={() => act('stopTests')}>
                  <Square />
                  Stop
                </button>
              )}
            </div>
            <progress max={Math.max(1, run.total)} value={run.results.length} />
            <small>
              Rolling averages · last 5 measurable responses per route. ~ estimated · — no measurable stream.
            </small>
          </div>
          <div className="testresult label">
            <span>Model / Provider</span>
            <span>Status</span>
            <span>Tokens/s</span>
            <span>First token</span>
          </div>
          <div className="scroll modelrows">
            {run.results
              .slice()
              .reverse()
              .map((v) => {
                const item = byId.get(v.id)
                return (
                  <div className="testresult" key={v.id}>
                    <span className="clip row tight" data-tip={item?.r.model}>
                      {item?.r && (
                        <BrandIcon
                          route={item.r}
                          provider={state.providers.find((p) => p.id === item.r.pid)}
                        />
                      )}
                      {item?.r.name ?? 'Disconnected'}
                      <small>{item?.provider}</small>
                    </span>
                    <span className={v.status.startsWith('Ready') ? 'green' : 'notice'}>{v.status}</span>
                    <code>
                      {v.estimated ? '~' : ''}
                      {number(v.speed, 1)}
                    </code>
                    <code>{v.latency == null ? '—' : number(v.latency) + ' ms'}</code>
                  </div>
                )
              })}
          </div>
        </>
      ) : (
        <>
          <div className="note">
            One request per selected route, one at a time: <b>“{benchmarkPrompt}”</b>
            <br />
            No tools or chat history. Thinking is disabled where supported. Models known to require it are
            excluded. Requests use provider quota.
          </div>
          <label className="search">
            <Search />
            <input
              autoFocus
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Filter providers or models…"
            />
          </label>
          <label className="row testline">
            <Checkbox
              label="Select all visible"
              count={count(eligible)}
              total={eligible.length}
              change={() => toggle(eligible)}
            />
            Select all visible
            <span className="grow" />
            <small>{eligible.length} eligible routes</small>
          </label>
          <div className="scroll modelrows">
            {state.providers.map((p) => {
              const visibleRows = visible.filter((x) => x.r.pid === p.id)
              if (!visibleRows.length) return null
              const rows = visibleRows.filter((x) => !x.blocked).map((x) => x.r)
              const open = expanded === p.id
              return (
                <div key={p.id} className="testgroup">
                  <div className="row testline">
                    <Checkbox
                      label={'Select ' + p.name}
                      count={count(rows)}
                      total={rows.length}
                      change={() => toggle(rows)}
                    />
                    <button
                      className="plain grow left"
                      aria-expanded={open}
                      onClick={() => expand(open ? '' : p.id)}
                    >
                      {open ? <ChevronDown /> : <ChevronRight />}
                      {p.name}
                      <span className="grow" />
                      <small>
                        {count(rows)} / {rows.length} selected
                      </small>
                    </button>
                  </div>
                  {open &&
                    visibleRows.map(({ r, blocked }) => (
                      <label key={r.id} className="row testline testmodel" data-tip={r.model}>
                        <Checkbox
                          label={r.model}
                          total={blocked ? 0 : 1}
                          count={Number(chosen.has(r.id))}
                          change={() => toggle([r])}
                        />
                        <BrandIcon route={r} provider={state.providers.find((p) => p.id === r.pid)} />
                        <span className="grow clip">
                          {r.name}
                          <small className="clip">{r.model}</small>
                        </span>
                        <small className={blocked ? 'muted' : r.free ? 'green' : 'notice'}>
                          {blocked || (r.free ? 'Free' : 'Paid / unknown')}
                        </small>
                      </label>
                    ))}
                </div>
              )
            })}
            {!visible.length && <p className="pad">No matching chat models.</p>}
          </div>
          <div className="row">
            <button className="plain" onClick={() => choose(new Set())} disabled={!chosen.size}>
              Clear selection
            </button>
            <span className="grow" />
            {ids.some((id) => !byId.get(id)?.r.free) && (
              <small className="notice">Includes paid or unpriced routes</small>
            )}
            <button className="primary" disabled={busy || !ids.length || !!run?.active} onClick={start}>
              <Play />
              Run test · {ids.length}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
