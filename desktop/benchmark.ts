import {
  benchmarkPrompt,
  testBlock,
  measure,
  type TestRun,
  type TestResult,
  type Route,
  type Provider,
} from '../shared/core'
import { Registry, HTTPFailure, connectionFailure } from './providers'
import { Timing } from './harness'
import { countTokens } from 'gpt-tokenizer'

export function probeRequest(p: Provider, r: Route) {
  const model = r.model
  const messages = [{ role: 'user', content: benchmarkPrompt }]
  if (p.adapter === 'OpenAI')
    return {
      path: '/responses',
      body: {
        model,
        input: benchmarkPrompt,
        stream: true,
        store: false,
        max_output_tokens: 96,
        ...(r.reasoning?.includes('none') || r.thinking === 'none' ? { reasoning: { effort: 'none' } } : {}),
      },
    }
  if (p.adapter === 'Anthropic')
    return { path: '/messages', body: { model, messages, stream: true, max_tokens: 96 } }
  const body: Record<string, unknown> = { model, messages, stream: true, max_tokens: 96 }
  if (p.adapter === 'OpenRouter' || p.adapter === 'Kilo') body.reasoning = { enabled: false }
  else if (r.thinking === 'none') body.reasoning_effort = 'none'
  else if (p.adapter === 'Zai' || p.adapter === 'DeepSeek') body.thinking = { type: 'disabled' }
  else if (r.thinking === 'disabled') body.enable_thinking = false
  if (
    ['OpenRouter', 'Kilo', 'Groq', 'Cerebras', 'Local server', 'LM Studio', 'Ollama', 'OrcaRouter'].includes(
      p.adapter,
    )
  )
    body.stream_options = { include_usage: true }
  return { path: p.adapter === 'Gemini' ? '/openai/chat/completions' : '/chat/completions', body }
}
export class Benchmarks {
  state: TestRun = { active: false, cancelled: false, total: 0, results: [] }
  private control?: AbortController
  constructor(
    private reg: Registry,
    private notify: (run: TestRun) => void,
  ) {}
  cancel() {
    this.control?.abort()
  }
  start(ids: string[]) {
    if (this.state.active) throw Error('A test is already running.')
    if (!Array.isArray(ids) || !ids.length || !ids.every((id) => typeof id === 'string'))
      throw Error('Select models to test.')
    const db = this.reg.db
    const routes = new Map(db.routes().map((r) => [r.id, r]))
    const selected = Array.from(new Set(ids)).map((id) => routes.get(id))
    if (selected.some((r) => !r || r.missing || r.kind !== 'Chat'))
      throw Error('Catalog changed. Reopen the test selector.')
    this.control = new AbortController()
    this.state = { active: true, total: selected.length, cancelled: false, results: [] }
    return this.run(selected as Route[], this.control.signal)
  }
  private async run(selected: Route[], signal: AbortSignal) {
    const db = this.reg.db
    const cooldown = new Map<string, number>()
    try {
      for (const r of selected) {
        if (signal.aborted) break
        this.state.current = r.id
        this.notify(this.state)
        const p: Provider = db.get('providers', r.pid)
        const blocked = testBlock(r, p, db.settings, db.stats()[r.id])
        let result: TestResult
        if (blocked || cooldown.get(r.pid)! > Date.now())
          result = { id: r.id, status: blocked || 'Provider on cooldown' }
        else
          try {
            const s = await this.probe(p, r, signal)
            if (signal.aborted) break
            db.record(r.id, s)
            const avg = db.stats()[r.id]
            result = {
              id: r.id,
              status: s.tps == null ? 'Ready · no rate' : 'Ready',
              speed: avg.speed,
              latency: avg.latency,
              estimated: avg.samples.some((x) => x.estimated),
            }
          } catch (e) {
            if (signal.aborted) break
            const f = e instanceof HTTPFailure ? e : connectionFailure(e)
            db.event(r.id, f.status, f.until, f.message)
            if (f.until || f.code === 429 || f.code === 401) cooldown.set(p.id, f.until ?? Infinity)
            result = { id: r.id, status: f.message }
          }
        this.state.results.push(result)
      }
    } finally {
      this.state.active = false
      this.state.current = undefined
      this.state.cancelled = signal.aborted
      this.control = undefined
      db.log(
        `Model test ${signal.aborted ? 'stopped' : 'finished'} · ${this.state.results.length}/${selected.length}`,
      )
      this.notify(this.state)
      this.reg.change()
    }
  }
  private async probe(p: Provider, r: Route, stop: AbortSignal) {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(60000)])
    const { path, body } = probeRequest(p, r)
    const t = new Timing()
    const response = await this.reg.request(p, path, { method: 'POST', body: JSON.stringify(body), signal })
    if (response.headers.get('content-type')?.includes('application/json')) {
      const json: any = await response.json()
      const text =
        json?.choices?.[0]?.message?.content ??
        json?.content?.[0]?.text ??
        json?.output?.[0]?.content?.[0]?.text
      if (typeof text !== 'string' || !text.trim() || json.error) throw new HTTPFailure('No text returned')
      const n = json.usage?.completion_tokens ?? json.usage?.output_tokens
      return measure(t.start, undefined, Date.now(), n || countTokens(text), !n)
    }
    const decoder = new TextDecoder()
    for await (const chunk of response.body as any) {
      t.push(decoder.decode(chunk, { stream: true }))
      if (t.output.length + t.buffer.length > 256000) throw new HTTPFailure('Response too large')
    }
    t.push(decoder.decode() + '\n')
    if (t.failed || !t.done || !t.output.trim())
      throw new HTTPFailure(
        t.failed ? 'Provider stream error' : t.done ? 'No text returned' : 'Incomplete stream',
      )
    return t.sample()
  }
}
