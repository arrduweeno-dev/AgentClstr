import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import {
  applyFreeRouting,
  classify,
  classifyMedia,
  defaults,
  labOf,
  grade,
  measure,
  rank,
  recommendedRoutes,
  rateUntil,
  type Route,
} from '../shared/core'
import { Store } from '../desktop/store'
import {
  describe,
  connectionFailure,
  enrich,
  identify_provider,
  parseImport,
  verify_gateway,
  Registry,
  modelKey,
} from '../desktop/providers'
import { structured } from '../desktop/account'
import { Queue } from '../desktop/media'
import { Harness } from '../desktop/harness'
import { Benchmarks, probeRequest } from '../desktop/benchmark'
import { segmentMessages, toolSummary } from '../shared/activity'
import { brandSlug } from '../ui/brand'
import { benchmarkPrompt, groups } from '../shared/core'
import { modelIdentity } from '../shared/identity'
import { modalities } from '../desktop/providers'
const root = () => mkdtempSync(join(tmpdir(), 'station-test-'))
const vault = { seal: async (t: string) => Buffer.from(t), open: async (t: Buffer) => t.toString() }
test('key identification is conservative and exact destinations are enforced', () => {
  assert.deepEqual(
    parseImport('export OPENAI_API_KEY=one\nHF_TOKEN=two\nsk-unknown\n#ignored').map((x) => x.adapter),
    ['OpenAI', 'Hugging Face', undefined],
  )
  assert.deepEqual(parseImport('{"providers":[{"provider":"Anthropic","key":"private"}]}'), [
    { key: 'private', adapter: 'Anthropic' },
  ])
  for (const url of [
    'http://example.org',
    'https://user:key@example.org',
    'https://api.openai.com.evil.org/v1',
    'https://api.openai.com/v1?key=bad',
  ])
    assert.throws(() => verify_gateway('OpenAI', url))
  assert.throws(() => verify_gateway('Local server', 'https://example.org'))
  assert.throws(() => verify_gateway('Custom gateway', 'http://untrusted'))
  assert.notEqual(
    modelKey('Custom gateway', 'abc', 'https://one'),
    modelKey('Custom gateway', 'abc', 'https://two'),
  )
  assert.equal(
    modelKey('OpenAI', 'gpt-4o-2024-08-06', 'a'),
    modelKey('OpenRouter', 'openai/gpt-4o-2024-08-06', 'b'),
  )
})
test('rolling measurements are isolated, persist, omit unmeasurable requests and recover after rate limits', () => {
  const folder = root(),
    db = new Store(folder)
  for (let i = 1; i <= 7; i++) db.record('A', measure(i, i + i, i * 2 + 1000, i + 1))
  db.record('A', measure(100, undefined, 200))
  db.record('B', measure(0, 100, 1100, 301))
  db.event('A', classify(429, 'model_discontinued'), Date.now() + 30000)
  db.db.close()
  const next = new Store(folder),
    s = next.stats()
  assert.equal(s.A.speed, 5)
  assert.equal(s.A.latency, 5)
  assert.equal(s.A.samples.length, 5)
  assert.equal(s.B.speed, 300)
  assert.equal(s.B.samples.length, 1)
  assert.equal(s.A.status, 'Rate limited')
  assert.equal(grade(s.A, defaults.limits), 0)
  assert.equal(rateUntil('12', 1000), 13000)
  assert.equal(classify(404), 'Invalid configuration')
  next.event('B', classify(410, 'model_removed'))
  assert.equal(grade(next.stats().B, defaults.limits), 6)
  next.record('B', measure(1000, 1100, 2100, 151))
  assert.equal(grade(next.stats().B, defaults.limits), 4)
  next.db.close()
})
test('paid gating, cooldowns and temporary failures cannot promote an unpriced model in free-only', () => {
  const a = { id: 'a', pid: 'a', free: false } as Route,
    b = { ...a, id: 'b', free: true }
  assert.deepEqual(rank([a, b], { ...defaults, paid: true }, {}), [b])
  assert.deepEqual(rank([a, b], defaults, {}, 'a'), [])
  assert.deepEqual(rank([a, b], { ...defaults, policy: 'Fastest' }, {}), [b])
  assert.deepEqual(
    rank([a, b], { ...defaults, policy: 'Fastest', paid: true }, { b: { until: Date.now() + 10000 } as any }),
    [a],
  )
  assert.deepEqual(
    [9, 10, 29.99, 30, 79, 80, 149, 150].map((speed) => grade({ speed } as any, defaults.limits)),
    [0, 1, 1, 2, 2, 3, 3, 4],
  )
})
test('endpoint limits take priority over directory metadata; zero directory prices are not free eligibility', () => {
  const p = { id: 'o', name: 'api', adapter: 'OpenAI', base: 'https://api.openai.com/v1' }
  const r = describe(p, { id: 'catalog-test', context_length: 32000 })!
  enrich(
    r,
    {
      id: r.model,
      limit: { context: 128000 },
      modalities: { input: ['text', 'image'], output: ['text'] },
      cost: { input: 0, output: 0 },
    },
    p.adapter,
  )
  assert.equal(r.context, 32000)
  assert.equal(r.kind, 'Chat')
  assert.equal(r.free, false)
  assert.deepEqual(r.output, ['text'])
})
test('free labels in IDs and display names take priority over provider declarations', () => {
  const base = { id: 'p1', name: 'GW', adapter: 'Custom gateway', base: 'https://gw.example/v1' }
  const unmarked = { ...describe(base, { id: 'some-model' })!, free: true } // Existing imported row.
  const paid = { ...describe(base, { id: 'freestyle', pricing: { prompt: '0.001' } })!, free: true }
  const free = ['test:free', 'test-FREE', 'test_free', 'free/test'].map((id) => describe(base, { id })!)
  free.push(describe(base, { id: 'another-id', name: 'Model (Free)' })!)
  const declared = [{ ...base, declaredFree: true }]
  const available = applyFreeRouting([unmarked, paid, ...free], declared)
  assert.deepEqual(
    rank(available, defaults, {})
      .map((route) => route.id)
      .sort(),
    free.map((r) => r.id).sort(),
  )
  assert.deepEqual(
    applyFreeRouting([unmarked, paid], declared).map((r) => r.free),
    [true, false],
  )
  assert.equal(applyFreeRouting([{ ...unmarked, free: false }], [base])[0].free, false)
  assert.equal(describe(base, { id: 'freestyle' })!.free, false)
  assert.equal(describe(base, { id: 'marked-by-catalog', isFree: true })!.catalogFree, true)
  const blaze = { id: 'p2', name: 'BlazeAPI', adapter: 'BlazeAPI', base: 'https://api.blazeapi.org/paid/v1' }
  assert.equal(describe(blaze, { id: 'free/deepseek-ocr' })!.free, true)
  assert.equal(
    verify_gateway(
      'Cloudflare Workers AI',
      'https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1',
    ),
    'https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1',
  )
  assert.throws(() => verify_gateway('Cloudflare Workers AI', adaptersBase('Cloudflare Workers AI')))
  assert.equal(identify_provider('', 'csk-test'), 'Cerebras')
  assert.equal(identify_provider('', 'AQ.test'), 'Gemini')
  assert.equal(identify_provider('', 'fm_live_test'), 'FreeModel')
})
test('failed vault lookup is distinguished from network failure and does not make a request', async () => {
  const db = new Store(root())
  try {
    const registry = new Registry(db, vault, () => {})
    await assert.rejects(
      registry.request(
        {
          id: 'missing-key',
          name: 'Cerebras',
          adapter: 'Cerebras',
          base: 'https://api.cerebras.ai/v1',
          ref: 'a'.repeat(36),
        },
        '/models',
      ),
      { status: 'Credential unavailable' },
    )
    assert.match(
      connectionFailure(new Error('fetch failed', { cause: { code: 'ENOTFOUND' } })).message,
      /DNS/,
    )
    assert.equal(
      connectionFailure(new DOMException('expired', 'TimeoutError')).status,
      'Connection timed out',
    )
  } finally {
    db.db.close()
  }
})
test('a redirected provider call is reported without forwarding its key', async (t) => {
  let redirected = false
  const target = createServer((_req, res) => {
    redirected = true
    res.end()
  }).listen(0, '127.0.0.1')
  await once(target, 'listening')
  t.after(() => {
    target.closeAllConnections()
    target.close()
  })
  const { reg, db } = await fixture(t, (_body, res) => {
    const address = target.address()
    assert.ok(address && typeof address === 'object')
    res.writeHead(307, { location: `http://127.0.0.1:${address.port}/chat/completions` }).end()
  })
  await assert.rejects(reg.request(db.providers()[0], '/chat/completions', { method: 'POST', body: '{}' }), {
    status: 'API redirected the request',
    code: 307,
  })
  assert.equal(redirected, false)
})
function adaptersBase(name: string) {
  return { 'Cloudflare Workers AI': 'https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1' }[
    name
  ]!
}
test('text bridge validates tool names and input schemas', () => {
  const tools = [
    {
      type: 'function',
      function: {
        name: 'read',
        parameters: {
          type: 'object',
          required: ['path'],
          properties: { path: { type: 'string' } },
          additionalProperties: false,
        },
      },
    },
  ]
  assert.equal(structured('{"station_tool":"read","arguments":{"path":"a"}}', tools)?.function.name, 'read')
  assert.throws(() => structured('{"station_tool":"read","arguments":{"path":12}}', tools))
  assert.throws(() => structured('{"station_tool":"write","arguments":{}}', tools))
  assert.equal(structured('normal text', tools), undefined)
})
function json(res: ServerResponse, data: unknown) {
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(data))
}
async function fixture(
  t: any,
  handle: (body: any, res: ServerResponse, url: string, token: string, headers: any) => void,
) {
  const server = createServer(async (q, res) => {
    if (q.url === '/v1/models')
      return json(res, {
        data: [
          { id: 'test-text', context_length: 64000 },
          { id: 'gpt-image-1' },
          { id: 'tts-1' },
          { id: 'whisper-1' },
          { id: 'sora-2' },
          { id: 'seedance-2-0-mini' },
        ],
      })
    let raw = ''
    for await (const chunk of q) raw += chunk
    handle(raw.startsWith('{') ? JSON.parse(raw) : raw, res, q.url!, q.headers.authorization || '', q.headers)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${(server.address() as any).port}/v1`
  const db = new Store(root()),
    reg = new Registry(db, vault, () => {})
  await reg.register_provider('Local server', base, 'fixture-a', 'Fixture')
  const r = db.routes().find((x) => x.kind === 'Chat')!
  t.after(() => {
    server.closeAllConnections()
    server.close()
    db.db.close()
  })
  return { db, reg, r, base }
}
const exe = resolve('node_modules/@opencode/cli-windows-x64/bin/opencode.exe')
test('catalog grouping preserves wire IDs, variants, provider selection and dated builds', () => {
  const ids = [
    'free/deepseekv4.1 flash:free',
    'deepseek-v4-1-flash',
    'deepseekv4.1:free',
    'deepseek/deepseek-v4.1-flash-free',
    '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
    'free/deepseek-v4.1-flash-1017',
    'deepseek-v4.1-flash-1214',
    'deepseek-v4.1-pro',
    'openai/gpt-6-luna',
    'gpt-6-luna:free',
    'gpt-6-luna-2026-05-10',
    'gpt-6-luna-2026-05-11',
    'anthropic/claude-sonnet-4.5',
    'claude-sonnet-4-5',
    'claude-sonnet-4-5-20250929',
  ]
  const rows = ids.map((model, i) =>
    modelIdentity({ id: `r${i}`, pid: `p${i}`, model, name: model, kind: 'Chat', key: model } as Route),
  )
  assert.deepEqual(
    groups(rows).map((list) => list.length),
    [4, 2, 1, 1, 2, 1, 1, 2, 1],
  )
  assert.equal(rows[0].name, 'DeepSeek v4.1 Flash')
  assert.equal(rows[4].name, 'DeepSeek v4.1 Flash 1017')
  assert.deepEqual(
    rows.map((r) => r.model),
    ids,
  )
})
test('heavy agent work groups consecutive tools and summarizes files, shell and diffs', () => {
  const tool = (
    id: string,
    name: string,
    input: any,
    state: any = { status: 'completed', input, content: [{ type: 'text', text: 'ok' }] },
  ) => ({
    type: 'assistant',
    id: 'm-' + id,
    content: [{ type: 'tool', id, name, state }],
  })
  const segments = segmentMessages([
    { type: 'user', id: 'u1', text: 'work' },
    tool('a', 'patch', { patchText: '*** Add File: x.ts\n+one\n+two\n*** Update File: y.ts\n-old\n+new\n' }),
    tool('b', 'shell', { command: 'npm run build' }),
    tool('c', 'read', { path: 'README.md' }),
    { type: 'assistant', id: 'm-final', content: [{ type: 'text', text: 'Done.' }] },
    tool('d', 'grep', { pattern: 'TODO' }),
  ])
  assert.deepEqual(
    segments.map((s) => s.type),
    ['user', 'tools', 'assistant', 'tools'],
  )
  const group = segments[1] as any
  assert.equal(group.tools.length, 3)
  assert.deepEqual(toolSummary(group.tools[0]), {
    label: 'Patch',
    detail: 'x.ts',
    path: 'x.ts',
    status: 'Created',
  })
  assert.equal(toolSummary(group.tools[1]).detail, 'npm run build')
  assert.equal(
    toolSummary({
      ...group.tools[2],
      name: 'write',
      state: { status: 'completed', input: { path: 'a.ts', content: 'one\ntwo\n' } },
    }).status,
    '+2',
  )
})
test('brand icons follow model family first, then provider', () => {
  const route = (model: string, pid = 'x') => ({ id: 'r', pid, model, name: model, key: model }) as Route
  const provider = (adapter: string) => ({ id: 'x', name: adapter, adapter, base: 'https://example.com/v1' })
  assert.equal(brandSlug(route('anthropic/claude-sonnet-5-5'), provider('OpenRouter')), 'anthropic')
  assert.equal(brandSlug(route('openai/gpt-6-luna'), provider('OpenRouter')), 'openai')
  assert.equal(brandSlug(route('deepseek/deepseek-v4.1-flash-free'), provider('OrcaRouter')), 'deepseek')
  assert.equal(brandSlug(route('meta-llama/llama-3.3-70b-instruct'), provider('Groq')), 'meta')
  assert.equal(brandSlug(route('some-unknown-model'), provider('Cerebras')), 'cerebras')
})
test('media classification recognizes gateway image, video, speech and music models', () => {
  const cases: [string, string][] = [
    ['gpt-image-1', 'Image'],
    ['black-forest-labs/flux.1-schnell', 'Image'],
    ['openai/gpt-5.4-image-2', 'Image'],
    ['sora-2', 'Video'],
    ['google/veo-3.1-generate-preview', 'Video'],
    ['kling/kling-v3-omni', 'Video'],
    ['grok-imagine-video', 'Video'],
    ['tts-1', 'Speech'],
    ['eleven_multilingual_v2', 'Speech'],
    ['gpt-4o-mini-tts', 'Speech'],
    ['whisper-1', 'Transcribe'],
    ['scribe_v2', 'Transcribe'],
    ['music_v1', 'Music'],
    ['text-embedding-3-small', 'Other'],
    ['llama-guard-3-8b', 'Other'],
    ['prompt-guard-2', 'Other'],
    ['jev-1.13-free', 'Other'],
    ['some-decision-model', 'Other'],
    ['gpt-6-luna', 'Chat'],
    ['deepseek-v4.1-flash', 'Chat'],
  ]
  for (const [model, kind] of cases) assert.equal(classifyMedia(model, model).kind, kind, model)
  assert.equal(classifyMedia('custom-model', 'Custom Model', ['text'], ['image']).kind, 'Image')
  assert.equal(classifyMedia('custom-model', 'Custom Model', ['text'], ['audio']).kind, 'Speech')
  assert.equal(classifyMedia('custom-model', 'Custom Model', ['audio'], ['text']).kind, 'Transcribe')
})
test('stored routes are reclassified on read without a catalog refresh', () => {
  const db = new Store(root())
  try {
    const base = { pid: 'p', key: 'k', family: 'x', checked: 1, source: 's', free: true }
    db.put('providers', 'p', {
      id: 'p',
      name: 'GW',
      adapter: 'BlazeAPI',
      base: 'https://api.blazeapi.org/paid/v1',
    })
    db.put('routes', 'img', { ...base, id: 'img', model: 'flux-pro', name: 'FLUX Pro', kind: 'Other' })
    db.put('routes', 'guard', {
      ...base,
      id: 'guard',
      model: 'llama-guard-3',
      name: 'Llama Guard 3',
      kind: 'Chat',
    })
    db.put('routes', 'vid', { ...base, id: 'vid', model: 'kling-v3', name: 'Kling v3', kind: 'Chat' })
    const byId = new Map(db.routes().map((r) => [r.id, r]))
    assert.equal(byId.get('img')!.kind, 'Image')
    assert.ok(byId.get('img')!.controls?.includes('size'))
    assert.equal(byId.get('guard')!.kind, 'Other')
    assert.equal(byId.get('vid')!.kind, 'Video')
  } finally {
    db.db.close()
  }
})
test('recommendations show the newest model from three different labs and rotate', () => {
  const mk = (id: string, pid: string, model: string, free = true) =>
    ({ id, pid, model, name: model, key: 'k-' + id, kind: 'Chat', free, checked: 1, source: 's' }) as Route
  const providers = [
    { id: 'groq', name: 'Groq', adapter: 'Groq', base: 'https://api.groq.com/openai/v1' },
    { id: 'or', name: 'OpenRouter', adapter: 'OpenRouter', base: 'https://openrouter.ai/api/v1' },
    { id: 'anth', name: 'Anthropic', adapter: 'Anthropic', base: 'https://api.anthropic.com/v1' },
    {
      id: 'goog',
      name: 'Gemini',
      adapter: 'Gemini',
      base: 'https://generativelanguage.googleapis.com/v1beta',
    },
    { id: 'ds', name: 'DeepSeek', adapter: 'DeepSeek', base: 'https://api.deepseek.com' },
  ] as any
  const routes = [
    mk('groq-oss', 'groq', 'openai/gpt-oss-120b'),
    mk('gpt6', 'or', 'openai/gpt-6-luna'),
    mk('claude-old', 'anth', 'anthropic/claude-sonnet-4-5'),
    mk('claude-new', 'anth', 'anthropic/claude-sonnet-5-5'),
    mk('gemini-old', 'goog', 'google/gemini-2.5-flash'),
    mk('gemini-new', 'goog', 'google/gemini-3.5-flash'),
    mk('ds-old', 'ds', 'deepseek/deepseek-v3.2'),
    mk('ds-new', 'ds', 'deepseek/deepseek-v4.1-flash-1214'),
    mk('paid', 'or', 'openai/gpt-9-ultra', false),
  ]
  const state: any = { routes, providers, stats: {}, settings: { ...defaults } }
  const first = recommendedRoutes(state, 'Chat', 0)
  const later = recommendedRoutes(state, 'Chat', 60000)
  assert.equal(first.length, 3)
  assert.equal(
    new Set(
      first.map((r) =>
        labOf(
          r,
          providers.find((p: any) => p.id === r.pid),
        ),
      ),
    ).size,
    3,
  )
  assert.ok(!first.some((r) => ['claude-old', 'gemini-old', 'ds-old', 'paid'].includes(r.id)))
  assert.ok(!later.some((r) => ['claude-old', 'gemini-old', 'ds-old', 'paid'].includes(r.id)))
  assert.notDeepEqual(
    first.map((r) => r.id),
    later.map((r) => r.id),
  )
})
test('a shared gateway is not a lab and free suggestions never backfill with paid or unavailable models', () => {
  const provider = {
    id: 'or',
    adapter: 'OpenRouter',
    name: 'OpenRouter',
    base: 'https://openrouter.ai/api/v1',
  }
  const routes = [
    'openai/gpt-oss-120b',
    'openai/gpt-6.3-astra',
    'google/gemini-4-neon',
    'deepseek/deepseek-v4.1-flash-1214',
    'openai/gpt-9',
    'mistral-ocr',
    'unknown-v5',
  ].map(
    (model, i) =>
      ({ id: String(i), pid: 'or', name: model, key: model, model, free: i !== 4, kind: 'Chat' }) as Route,
  )
  const state = { providers: [provider], routes, settings: defaults, stats: {} }
  const now = Date.UTC(2026, 11, 17)
  const picks = recommendedRoutes(state, 'Chat', now)
  assert.deepEqual(
    picks.map((r) => r.id),
    ['3', '1', '2'],
  )
  assert.equal(
    recommendedRoutes({ ...state, routes: routes.map((r) => ({ ...r, free: false })) }, 'Chat', now).length,
    0,
  )
  assert.equal(
    recommendedRoutes({ ...state, providers: [{ ...provider, retry: now + 5000 }] }, 'Chat', now).length,
    0,
  )
})
test('capabilities come from provider fields without promoting image input to output', () => {
  assert.deepEqual(modalities({ architecture: { modality: 'text+image->text' } }), {
    input: ['text', 'image'],
    output: ['text'],
  })
  assert.deepEqual(modalities({ vision: true }), { input: ['text', 'image'], output: ['text'] })
  assert.deepEqual(modalities({ modalities: { input: ['TEXT', 'images', 'audio'], output: ['video'] } }), {
    input: ['text', 'image', 'audio'],
    output: ['video'],
  })
  assert.deepEqual(modalities({}), { input: undefined, output: undefined })
})
test('test queue deduplicates routes, measures SSE, skips blocked requests, and respects a 429', async (t) => {
  const seen: string[] = []
  let active = 0,
    peak = 0
  const { db, reg, r } = await fixture(t, (b, res) => {
    seen.push(b.model)
    assert.deepEqual(b.messages, [{ role: 'user', content: benchmarkPrompt }])
    assert.equal(b.tools, undefined)
    assert.equal(b.stream, true)
    peak = Math.max(++active, peak)
    res.on('finish', () => active--)
    if (b.model === 'throttle') {
      res.writeHead(429, { 'retry-after': '120' }).end('{}')
      return
    }
    if (b.model === 'buffered') {
      json(res, { choices: [{ message: { content: 'A test sentence.' } }] })
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"choices":[{"delta":{"content":"A "}}]}\n\n')
    setTimeout(
      () =>
        res.end(
          'data: {"choices":[{"delta":{"content":"token."},"finish_reason":"stop"}],"usage":{"completion_tokens":4}}\n\ndata: [DONE]\n\n',
        ),
      30,
    )
  })
  const queue = new Benchmarks(reg, () => {})
  const extra = ['paid', 'required', 'buffered', 'throttle', 'after']
  for (const id of extra)
    db.put('routes', id, {
      ...r,
      id,
      model: id,
      free: id !== 'paid',
      catalogFree: id !== 'paid',
      thinking: id === 'required' ? 'required' : undefined,
    })
  assert.equal(
    (probeRequest(db.providers()[0], { ...r, thinking: 'none' }).body as any).reasoning_effort,
    'none',
  )
  await queue.start([r.id, r.id, ...extra])
  assert.deepEqual(seen, ['test-text', 'buffered', 'throttle'])
  assert.equal(peak, 1)
  assert.equal(queue.state.results.length, 6)
  assert.equal(db.stats()[r.id].samples[0].tokens, 4)
  assert.ok(db.stats()[r.id].speed! > 0)
  assert.equal(db.stats().buffered.speed, undefined)
  assert.equal(db.stats().throttle.status, 'Rate limited')
  assert.ok(db.stats().throttle.until! > Date.now())
  assert.equal(db.threads().length, 0)
})
test('test cancellation stops the active request and remaining queue', async (t) => {
  let calls = 0
  let ready!: () => void
  const started = new Promise<void>((r) => (ready = r))
  const { db, reg, r } = await fixture(t, (_b, res) => {
    calls++
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"choices":[{"delta":{"content":"A "}}]}\n\n')
    ready()
  })
  db.put('routes', 'second', { ...r, id: 'second' })
  const queue = new Benchmarks(reg, () => {})
  const done = queue.start([r.id, 'second'])
  await started
  queue.cancel()
  await done
  assert.equal(queue.state.cancelled, true)
  assert.equal(calls, 1)
  assert.equal(db.stats()[r.id], undefined)
})
test('rebinding preserves route IDs and rejects cross-origin credential moves', async (t) => {
  const { db, reg, base, r } = await fixture(t, () => {})
  const old = db.providers()[0]
  await assert.rejects(reg.rebind(old.id, 'Local server', 'http://localhost:5555/v1'))
  assert.equal(await reg.secret(old), 'fixture-a')
  await reg.rebind(old.id, 'Local server', base)
  const next = db.providers()[0]
  assert.notEqual(old.ref, next.ref)
  assert.equal(existsSync(reg.file(old.ref!)), false)
  assert.equal(await reg.secret(next), 'fixture-a')
  assert.equal(db.get('routes', r.id).pid, next.id)
})
function stream(res: ServerResponse, delta: any, finish_reason = 'stop') {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const frame = (delta: any, finish_reason: string | null) =>
    `data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', model: 'test-text', choices: [{ index: 0, delta, finish_reason }] })}\n\n`
  res.end(frame({ role: 'assistant', ...delta }, null) + frame({}, finish_reason) + 'data: [DONE]\n\n')
}
test('provider 429: switches to separately authorized same model once, respects retry time, no dead classification', async (t) => {
  const seen: string[] = []
  const { db, reg, r, base } = await fixture(t, (_, res, _url, auth) => {
    seen.push(auth)
    if (auth === 'Bearer fixture-a') {
      res.writeHead(429, { 'retry-after': '20' })
      res.end('{}')
    } else stream(res, { content: 'Accepted on B.' })
  })
  await reg.register_provider('Local server', base, 'fixture-b', 'Second')
  db.save({ policy: 'Auto fallback', preferred: r.pid })
  let finished!: () => void
  const done = new Promise<void>((resolve) => (finished = resolve))
  const h = new Harness(reg, exe, (k) => {
    if (k === 'done') finished()
  })
  try {
    const id = await h.send({
      key: r.key,
      pin: '',
      agent: 'chat',
      path: db.settings.workspace,
      text: 'One turn',
      files: [],
    })
    await done
    assert.deepEqual(seen, ['Bearer fixture-a', 'Bearer fixture-b'])
    assert.match(JSON.stringify(await h.view(id)), /Accepted on B/)
    assert.equal(db.stats()[r.id].status, 'Rate limited')
    assert.ok(db.stats()[r.id].until! > Date.now())
    assert.notEqual(reg.select(r.key, '', 'Chat')[0].pid, r.pid)
  } finally {
    await h.close()
  }
})
for (const adapter of ['OpenAI', 'Anthropic'])
  test(adapter + ' native OpenCode transport chooses the matching upstream API', async (t) => {
    const { db, reg, r } = await fixture(t, () => {})
    const p = db.get('providers', r.pid)
    db.put('providers', r.pid, { ...p, adapter })
    const paths: string[] = []
    reg.request = async (_p, path) => {
      paths.push(path)
      const events =
        adapter === 'OpenAI'
          ? [
              {
                type: 'response.created',
                response: {
                  id: 'resp_test',
                  object: 'response',
                  created_at: 1,
                  status: 'in_progress',
                  model: 'test-text',
                  output: [],
                },
              },
              {
                type: 'response.output_item.added',
                output_index: 0,
                item: { type: 'message', id: 'msg_1', status: 'in_progress', role: 'assistant', content: [] },
              },
              {
                type: 'response.content_part.added',
                item_id: 'msg_1',
                output_index: 0,
                content_index: 0,
                part: { type: 'output_text', text: '', annotations: [] },
              },
              {
                type: 'response.output_text.delta',
                item_id: 'msg_1',
                output_index: 0,
                content_index: 0,
                delta: 'Accepted.',
              },
              {
                type: 'response.output_text.done',
                item_id: 'msg_1',
                output_index: 0,
                content_index: 0,
                text: 'Accepted.',
              },
              {
                type: 'response.output_item.done',
                output_index: 0,
                item: {
                  id: 'msg_1',
                  type: 'message',
                  role: 'assistant',
                  content: [{ type: 'output_text', text: 'Accepted.', annotations: [], logprobs: [] }],
                  status: 'completed',
                },
              },
              {
                type: 'response.completed',
                response: {
                  id: 'resp_test',
                  object: 'response',
                  model: 'test-text',
                  status: 'completed',
                  created_at: 1,
                  output: [],
                  usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 },
                },
              },
            ]
          : [
              {
                type: 'message_start',
                message: {
                  id: 'msg_test',
                  type: 'message',
                  role: 'assistant',
                  content: [],
                  model: 'test-text',
                  stop_reason: null,
                  stop_sequence: null,
                  usage: { input_tokens: 3, output_tokens: 0 },
                },
              },
              { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
              { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Accepted.' } },
              { type: 'content_block_stop', index: 0 },
              {
                type: 'message_delta',
                delta: { stop_reason: 'end_turn', stop_sequence: null },
                usage: { output_tokens: 2 },
              },
              { type: 'message_stop' },
            ]
      return new Response(
        events
          .map((d, i) => `event: ${d.type}\ndata: ${JSON.stringify({ ...d, sequence_number: i })}\n\n`)
          .join(''),
        { headers: { 'content-type': 'text/event-stream' } },
      )
    }
    let finish!: () => void
    const done = new Promise<void>((resolve) => (finish = resolve))
    const h = new Harness(reg, exe, (k) => {
      if (k === 'done') finish()
    })
    try {
      const id = await h.send({
        key: r.key,
        pin: r.id,
        agent: 'chat',
        path: db.settings.workspace,
        text: 'Hi',
        files: [],
      })
      await done
      const v = await h.view(id)
      assert.deepEqual(
        paths,
        [adapter === 'OpenAI' ? '/responses' : '/messages'],
        JSON.stringify(v).slice(0, 840),
      )
      assert.match(JSON.stringify(v), /Accepted\./)
    } finally {
      await h.close()
    }
  })
test('media queue saves batches, persists workload latency, cancels requests without replay', async (t) => {
  let count = 0
  let jsonVideo = false
  let portNum = ''
  const { db, reg } = await fixture(t, (body, res, url, _token, headers) => {
    count++
    if (body.prompt === 'hold') return
    if (url.startsWith('/v1/files/')) return res.end('fixture-mp4')
    if (url === '/v1/videos/vid_json')
      return json(res, {
        id: 'vid_json',
        status: 'completed',
        data: [{ url: `http://127.0.0.1:${portNum}/v1/files/vid.mp4` }],
      })
    if (url === '/v1/videos' && body.model === 'seedance-2-0-mini') {
      jsonVideo = String(headers?.['content-type'] || '').includes('application/json')
      return json(res, { id: 'vid_json', status: 'queued' })
    }
    if (url.endsWith('videos/generations')) return json(res, { id: 'vid_fixture', status: 'completed' })
    if (url.endsWith('images/generations'))
      json(res, { data: [{ b64_json: 'iVBORw==' }, { b64_json: 'iVBORw==' }] })
    else if (url.endsWith('audio/transcriptions')) json(res, { text: 'Test transcript' })
    else if (url.endsWith('videos')) json(res, { id: 'vid_fixture', status: 'completed' })
    else res.end('fixture-payload')
  })
  portNum = new URL(db.providers()[0].base).port
  const q = new Queue(reg, () => {}),
    r = db.routes().find((x) => x.kind === 'Image')!
  q.add(r.key, '', 'Image', 'test', { size: '1024x1024', batch: '2' }, {})
  for (const kind of ['Video', 'Speech', 'Transcribe'] as const) {
    const route = db.routes().find((r) => r.kind === kind)!
    q.add(
      route.key,
      '',
      kind,
      'test',
      { voice: 'alloy' },
      { audio: { id: 'a', mime: 'audio/wav', name: 'input.wav', bytes: Buffer.from('fixture') } },
    )
  }
  const seed = db.routes().find((x) => x.model === 'seedance-2-0-mini')!
  assert.equal(seed.kind, 'Video')
  q.add(
    seed.key,
    '',
    'Video',
    'seedance test',
    { seconds: '5', videoSize: '1280x720', resolution: '720p', ratio: '16:9' },
    {},
  )
  const held = q.add(r.key, '', 'Image', 'hold', {}, {})
  for (let i = 0; i < 400 && count < 9; i++) await delay(25)
  q.cancel(held)
  while (q.active) await delay(10)
  assert.equal(jsonVideo, true)
  assert.equal(db.jobs().filter((j) => j.file && existsSync(j.file)).length, 6)
  assert.equal(db.reports().length, 5)
  assert.equal(db.get('jobs', held).state, 'Cancelled')
  assert.equal(count, 9)
})
for (const fullAccess of [false, true])
  test(
    `OpenCode Build ${fullAccess ? 'runs a file edit in full access without prompting' : 'requires approval before editing'}, can branch and restore after restart`,
    { timeout: 35000 },
    async (t) => {
      let request = 0,
        offered: string[] = [],
        failed = ''
      const { db, reg, r } = await fixture(t, (b, res) => {
        request++
        if (request > 1) return stream(res, { content: 'Finished.' })
        offered = b.tools?.map((x: any) => x.function.name) ?? []
        const tool = b.tools?.find((x: any) => ['write', 'patch'].includes(x.function.name))
        if (!tool) return stream(res, { content: 'No write tool.' })
        const input =
          tool.function.name === 'write'
            ? { path: 'created.txt', content: 'hello' }
            : { patchText: '*** Begin Patch\n*** Add File: created.txt\n+hello\n*** End Patch' }
        stream(
          res,
          {
            tool_calls: [
              {
                index: 0,
                id: 'call_write',
                type: 'function',
                function: { name: tool.function.name, arguments: JSON.stringify(input) },
              },
            ],
          },
          'tool_calls',
        )
      })
      db.save({ fullAccess })
      let finished = false
      const h = new Harness(reg, exe, (k, v) => {
        if (k === 'done') finished = true
        if (k === 'error') failed = v
      })
      try {
        const id = await h.send({
          key: r.key,
          pin: '',
          agent: 'build',
          path: db.settings.workspace,
          text: 'Write hello to created.txt',
          files: [],
        })
        const file = join(db.settings.workspace, 'created.txt')
        let approved = false
        for (let i = 0; i < 180 && !finished; i++) {
          await delay(100)
          const { permissions } = await h.view(id)
          for (const p of permissions) {
            if (p.action === 'edit') {
              assert.ok(!existsSync(file))
              approved = true
            }
            await h.action(id, 'approve', { id: p.id, allow: true })
          }
        }
        if (!approved && !fullAccess)
          console.log('offered', offered, failed, JSON.stringify((await h.view(id)).messages).slice(0, 1600))
        assert.equal(approved, !fullAccess)
        assert.equal(readFileSync(file, 'utf8').trim(), 'hello')
        assert.ok(finished)
        const fork = await h.action(id, 'fork', null)
        await h.close()
        await h.ensure()
        assert.match(JSON.stringify(await h.view(fork)), /Finished/)
        const first = (await h.view(id)).messages[0]
        await h.action(id, 'undo', first.id)
        assert.doesNotMatch(JSON.stringify(await h.view(id)), /Finished/)
      } finally {
        await h.close()
      }
    },
  )
test(
  'interruption cancels a streaming HTTP turn and excludes partial output from stats',
  { timeout: 20000 },
  async (t) => {
    let see!: () => void, stop!: () => void
    const started = new Promise<void>((r) => (see = r)),
      closed = new Promise<void>((r) => (stop = r))
    const { reg, r, db } = await fixture(t, (_, res) => {
      res.on('close', stop)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: {"choices":[{"index":0,"delta":{"content":"start"}}]}\n\n')
      see()
    })
    const h = new Harness(reg, exe, () => {})
    try {
      const id = await h.send({
        key: r.key,
        pin: '',
        agent: 'chat',
        path: db.settings.workspace,
        text: 'Wait',
        files: [],
      })
      await started
      await h.action(id, 'stop', null)
      await closed
      assert.equal(db.stats()[r.id]?.speed, undefined)
    } finally {
      await h.close()
    }
  },
)
