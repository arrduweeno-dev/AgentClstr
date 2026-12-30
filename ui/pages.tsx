import { useState } from 'react'
import {
  ArrowRight,
  ChartNoAxesCombined,
  Database,
  Download,
  FileCog,
  FolderOpen,
  History,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { avg } from '../shared/core'
import {
  act,
  date,
  Empty,
  Field,
  Indicators,
  nameOf,
  number,
  Routing,
  save,
  Select,
  Switch,
  useApp,
} from './common'
import { Activity, ModelList, Providers } from './registry'
import { BrandIcon } from './brand'
export function Preferences() {
  const { state, go } = useApp(),
    s = state.settings
  const [tab, T] = useState('General'),
    [limits, L] = useState(s.limits.map(String)),
    [system, S] = useState(s.system),
    [custom, N] = useState(s.customName),
    [tools, Z] = useState<any>()
  return (
    <div className="stack">
      <div className="tabs">
        {['General', 'Routing', 'Agent & tools', 'Storage'].map((t) => (
          <button key={t} className={t === tab ? 'active' : ''} onClick={() => T(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'General' ? (
        <>
          <Field label="Interface font">
            <Select
              value={s.font}
              items={['Inter', 'Segoe UI', 'JetBrains Mono']}
              onChange={(font) => save({ font })}
            />
          </Field>
          <Field label="Density">
            <Select
              value={s.density}
              items={['Comfortable', 'Compact']}
              onChange={(density) => save({ density })}
            />
          </Field>
          <Field
            label="Generation speed thresholds · tokens per second"
            note="Minimum speeds for Slow, Normal, Fast and Ultrafast, respectively."
          >
            <div className="row">
              {limits.map((x, i) => (
                <input
                  type="number"
                  key={i}
                  value={x}
                  onChange={(e) => L(limits.map((v, n) => (i === n ? e.target.value : v)))}
                />
              ))}
              <button onClick={() => save({ limits: limits.map(Number) })}>Apply</button>
            </div>
          </Field>
          <Switch
            label="Refresh stale provider catalogs"
            value={s.autoRefresh}
            change={(autoRefresh) => save({ autoRefresh })}
            note="Refreshes connected providers after 24 hours. No benchmark prompts."
          />
          <button onClick={() => go('Setup')}>
            Reopen setup
            <ArrowRight />
          </button>
        </>
      ) : tab === 'Routing' ? (
        <>
          <Routing />
          <Field label="Preferred provider for ties">
            <Select
              value={s.preferred}
              items={[
                ['', 'No preference'],
                ...state.providers.map((x) => [x.id, x.name] as [string, string]),
              ]}
              onChange={(preferred) => save({ preferred })}
            />
          </Field>
        </>
      ) : tab === 'Agent & tools' ? (
        <>
          <Switch
            label="Full access"
            value={s.fullAccess}
            change={(fullAccess) => save({ fullAccess })}
            note="Build, Specialist and General can edit files, access external folders and run commands as your Windows user without prompts. Applies from the next idle turn."
          />
          {!s.fullAccess && (
            <>
              <Field label="Workspace reads and search">
                <Select value={s.reads} items={['Allow', 'Ask']} onChange={(reads) => save({ reads })} />
              </Field>
              <Field label="Shell execution">
                <Select value={s.shell} items={['Ask', 'Deny']} onChange={(shell) => save({ shell })} />
              </Field>
            </>
          )}
          <Field label="Custom agent name">
            <input value={custom} onChange={(e) => N(e.target.value)} />
          </Field>
          <Field
            label="Custom system prompt · API models"
            note="Account bridges receive only a quoted transcript. Put project rules in AGENTS.md."
          >
            <textarea rows={5} value={system} onChange={(e) => S(e.target.value)} />
          </Field>
          <button onClick={() => save({ system, customName: custom || 'Specialist' })}>
            Save custom agent
          </button>
          <Field
            label="MCP, plugins, agents, skills & commands"
            note="Trusted user configuration only. Project OpenCode configuration is disabled. See docs/Architecture.md."
          >
            <div className="row">
              <button onClick={() => act('open', 'config')}>
                <FileCog />
                Show configuration
              </button>
              <button onClick={() => act('tools').then(Z)}>
                <RefreshCw />
                Inspect runtime
              </button>
            </div>
          </Field>
          {tools && (
            <>
              <div className="note">
                agents · {(tools.agent || []).join(', ') || 'none'}
                <br />
                commands · {(tools.command || []).join(', ') || 'none'}
                <br />
                web search · {(tools.websearch || []).join(', ') || 'none configured'}
              </div>
              <div className="label">Skills</div>
              {(tools.skill || []).length ? (
                tools.skill.map((x: any) => (
                  <div className="entry card" key={x.id}>
                    <strong>{x.name}</strong> <small>@{x.id}</small>
                    {x.description && <small>{x.description}</small>}
                  </div>
                ))
              ) : (
                <div className="note">
                  No skills loaded. Add .opencode/skills in a workspace or skills in the configuration file.
                </div>
              )}
              <div className="label">MCP servers</div>
              {(tools.mcp || []).length ? (
                tools.mcp.map((x: any) => (
                  <div className="row entry" key={x.id}>
                    <div className="grow">
                      <strong>{x.title || x.id}</strong>
                      <small>
                        {x.status}
                        {x.message ? ' · ' + x.message : ''}
                      </small>
                    </div>
                    {x.status === 'connected' ? (
                      <button onClick={() => act('mcpAction', { name: x.id, action: 'disconnect' }).then(Z)}>
                        Disconnect
                      </button>
                    ) : (
                      <button onClick={() => act('mcpAction', { name: x.id, action: 'connect' }).then(Z)}>
                        Connect
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <div className="note">
                  No MCP servers configured. Add them under mcp.servers in the configuration file.
                </div>
              )}
              <div className="label">Plugins</div>
              {(tools.plugin || []).length ? (
                tools.plugin.map((x: any) => (
                  <div className="entry card" key={x.id}>
                    <strong>{x.id}</strong>
                    {x.state && <small>{x.state}</small>}
                  </div>
                ))
              ) : (
                <div className="note">No plugins loaded.</div>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <Field label="Station data" note={state.root}>
            <button onClick={() => act('open', 'data')}>
              <Database />
              Open data directory
            </button>
          </Field>
          <Field label="Generated files" note={s.assets}>
            <button onClick={() => act('folder', 'assets')}>
              <FolderOpen />
              Change output folder
            </button>
          </Field>
          <button onClick={() => act('config')}>
            <Download />
            Export preferences without keys
          </button>
          <small>
            Exports interface and routing preferences with provider origins. Conversations, model selections,
            custom prompts, API paths and credentials are excluded.
          </small>
        </>
      )}
    </div>
  )
}
function Performance() {
  const { state } = useApp(),
    [model, M] = useState('')
  const used = state.routes
    .filter((r) => state.stats[r.id])
    .sort((a, b) => (state.stats[b.id]?.speed || 0) - (state.stats[a.id]?.speed || 0))
  const providers = state.providers
    .map((p) => ({
      name: p.name,
      id: p.id,
      speed: avg(
        used
          .filter((r) => r.pid === p.id && state.stats[r.id]?.speed != null)
          .map((r) => state.stats[r.id].speed!),
      ),
    }))
    .filter((p) => p.speed != null)
    .sort((a, b) => b.speed! - a.speed!)
  if (!used.length && !state.reports.length)
    return (
      <Empty
        icon={<ChartNoAxesCombined />}
        head="No measurements yet"
        body="Send a message, generate media or choose Test in the model selector."
      />
    )
  return (
    <div className="stack">
      {providers.length > 0 && (
        <>
          <div className="label">Fastest providers · mean of model speeds</div>
          <div className="list">
            {providers.map((p) => (
              <div key={p.id} className="entry row">
                <strong className="grow">{p.name}</strong>
                <div className="bar">
                  <i style={{ width: `${(100 * p.speed!) / providers[0].speed!}%` }} />
                </div>
                <code>{number(p.speed, 1)} tok/s</code>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="row">
        <div className="label grow">Model leaderboard</div>
        <Select
          value={model}
          onChange={M}
          items={[['', 'All models'], ...Array.from(new Map(used.map((r) => [r.key, r.name])).entries())]}
        />
      </div>
      <div className="list">
        {used
          .filter((r) => !model || r.key === model)
          .map((r) => {
            const x = state.stats[r.id]
            return (
              <details key={r.id}>
                <summary className="row">
                  <BrandIcon route={r} provider={state.providers.find((p) => p.id === r.pid)} />
                  <div className="grow">
                    <strong>{r.name}</strong>
                    <small>
                      {nameOf(state, r)} · {x.status} · {x.success}/{x.count} successful
                    </small>
                  </div>
                  <Indicators r={r} />
                  <code>{number(x.speed, 1)} tok/s</code>
                  <code>{number(x.latency)} ms</code>
                </summary>
                <small>
                  Last success {date(x.last)} · {x.samples.length}/5 measurable streams · mean TTFT{' '}
                  {number(x.latency)} ms
                </small>
                {x.until && <p>Retry after {date(x.until)}</p>}
                {x.samples.map((v, i) => (
                  <div key={i} className="log">
                    <small>{date(v.end)}</small>
                    {number(v.tps, 1)} tok/s · {number(v.ttft)} ms TTFT · {number(v.ms)} ms · {v.tokens}{' '}
                    tokens {v.estimated ? '(estimated)' : '(reported)'}
                  </div>
                ))}
              </details>
            )
          })}
      </div>
      {state.reports.length > 0 && (
        <>
          <div className="label">Media latency · comparable workloads</div>
          {state.reports.map((x) => (
            <div key={x.rid + x.work} className="entry card">
              <b>
                {state.routes.find((r) => r.id === x.rid)?.name || 'Disconnected'} · {number(x.avg / 1000, 1)}
                s
              </b>
              <small>
                {x.work} · {x.count}/5 measurements
              </small>
            </div>
          ))}
        </>
      )}
    </div>
  )
}
export function Pages() {
  const { state, page, review } = useApp()
  return (
    <section className={'scroll page ' + (['Models', 'Favorites'].includes(page) ? 'modelpage' : '')}>
      <div>
        <h2>{page}</h2>
        {page === 'Providers' ? (
          <Providers />
        ) : page === 'Settings' ? (
          <Preferences />
        ) : page === 'Performance' ? (
          <Performance />
        ) : page === 'History' ? (
          state.jobs.length ? (
            <div className="list">
              {state.jobs.map((j) => (
                <div key={j.id} className="row entry">
                  <button className="plain grow left" onClick={() => review(j)}>
                    <span className="clip">
                      {j.prompt || j.options.audio}
                      <small>
                        {j.kind} · {j.name} · {date(j.at)} · {j.state}
                        {j.ms ? ' · ' + number(j.ms / 1000, 1) + 's' : ''}
                      </small>
                    </span>
                  </button>
                  <button className="icon" data-tip="Reuse prompt" onClick={() => review(j, true)}>
                    <RotateCcw />
                  </button>
                  {j.file && (
                    <button className="icon" data-tip="Export" onClick={() => act('save', j.id)}>
                      <Download />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <Empty
              icon={<History />}
              head="Your generation history is empty"
              body="Jobs and their outputs appear here across both studios."
            />
          )
        ) : page === 'Diagnostics' ? (
          <div className="stack">
            <div className="row note">
              <ShieldCheck />
              SQLite · OpenCode 2.5.1 {state.engine} · Windows DPAPI
            </div>
            <Activity />
          </div>
        ) : (
          <ModelList favorites={page === 'Favorites'} />
        )}
      </div>
    </section>
  )
}
