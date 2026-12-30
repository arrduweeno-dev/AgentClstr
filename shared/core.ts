import releases from './releases.json' with { type: 'json' }
import additionalProviders from './providers.json' with { type: 'json' }
export const modes = ['Agent & Chat', 'Image & Video', 'TTS & Music'] as const
export const kinds = ['Chat', 'Image', 'Video', 'Speech', 'Music', 'Transcribe', 'Other'] as const
export type Kind = (typeof kinds)[number]
export const policies = [
  'Free only',
  'Manual',
  'Free first',
  'Fastest',
  'Lowest latency',
  'Cheapest',
  'Auto fallback',
] as const
export type Policy = (typeof policies)[number]
export const speedNames = ['Painfully slow', 'Slow', 'Normal', 'Fast', 'Ultrafast', 'Unknown', 'Dead']
export const benchmarkPrompt = 'write a single sentence about tokens'
export type TestResult = { id: string; status: string; speed?: number; latency?: number; estimated?: boolean }
export type TestRun = {
  active: boolean
  total: number
  current?: string
  cancelled: boolean
  results: TestResult[]
}
export function testBlock(r: Route, p: Provider | undefined, s: Settings, stat?: Stat) {
  if (!p || r.missing || r.kind !== 'Chat' || !p.base.startsWith('http') || p.id === 'claude-web')
    return 'API chat only'
  if (r.thinking === 'required') return 'Reasoning required'
  if (p.retry! > Date.now() || stat?.until! > Date.now()) return 'Retry later'
  if (!r.free && (!s.paid || s.policy === 'Free only')) return 'Blocked by routing'
  return ''
}
export const defaults = {
  onboarded: false,
  policy: 'Free only' as Policy,
  paid: false,
  fullAccess: false,
  limits: [10, 30, 80, 150],
  font: 'Inter',
  density: 'Comfortable',
  shell: 'Ask',
  reads: 'Allow',
  system: '',
  customName: 'Specialist',
  autoRefresh: true,
  assets: '',
  collapsed: false,
  preferred: '',
  favorites: [] as string[],
  workspace: '',
  selections: {} as Record<string, { key: string; pin: string }>,
  workspaces: [] as string[],
}
export type Settings = typeof defaults
export type Provider = {
  id: string
  name: string
  adapter: string
  base: string
  ref?: string
  mask?: string
  last?: number
  error?: string
  quota?: string
  voices?: { name: string; id: string; preview?: string }[]
  retry?: number
  upscalers?: string[]
  music?: boolean
  declaredFree?: boolean
}
export type Route = {
  id: string
  pid: string
  model: string
  name: string
  originalName?: string
  billingRequired?: boolean
  thinking?: 'none' | 'disabled' | 'required' | 'optional'
  key: string
  family: string
  kind: Kind
  context?: number
  input?: string[]
  output?: string[]
  price?: number
  outputPrice?: number
  referencePrice?: boolean
  free: boolean
  catalogFree?: boolean
  freeBasis?: 'model name' | 'provider catalog' | 'user declaration'
  source: string
  checked: number
  missing?: boolean
  tools?: boolean
  reasoning?: string[]
  released?: number
  controls?: string[]
  voices?: string[]
  note?: string
  summary?: string
}
export type Sample = {
  start: number
  first?: number
  end: number
  tokens?: number
  estimated?: boolean
  tps?: number
  ttft?: number
  ms: number
  work: string
}
export type Stat = {
  samples: Sample[]
  speed?: number
  latency?: number
  latencyCount?: number
  count: number
  success: number
  last?: number
  status?: string
  until?: number
  used?: number
  details?: string
}
export type Job = {
  id: string
  rid: string
  kind: Kind
  name: string
  at: number
  prompt: string
  options: Record<string, any>
  state: string
  progress?: number
  error?: string
  file?: string
  text?: string
  ms?: number
  work: string
}
export type Thread = {
  id: string
  title: string
  path: string
  updated: number
  rid: string
  agent: string
  preview?: string
  context?: number
  summaries?: Record<string, string>
}
export type Snapshot = {
  settings: Settings
  providers: Provider[]
  routes: Route[]
  stats: Record<string, Stat>
  jobs: Job[]
  threads: Thread[]
  activity: { at: number; line: string }[]
  busy: string[]
  root: string
  config: string
  engine: string
  reports: { rid: string; work: string; avg: number; count: number }[]
}
export function avg(xs: number[]) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined
}
export function measure(
  start: number,
  first: number | undefined,
  end: number,
  tokens?: number,
  estimated = false,
  work = 'Chat',
): Sample {
  const ttft = first != null && first >= start ? first - start : undefined
  const tps =
    first != null && tokens && tokens > 1 && end > first ? ((tokens - 1) * 1000) / (end - first) : undefined
  return { start, first, end, tokens, estimated, tps, ttft, ms: end - start, work }
}
export function grade(s: Stat | undefined, limits: number[]) {
  if (s?.status === 'Model removed' || s?.status === 'Endpoint discontinued') return 6
  if (s?.speed == null) return 5
  const i = limits.findIndex((n) => s.speed! < n)
  return i < 0 ? 4 : i
}
export function classify(code: number, reason = '') {
  if (code === 429) return 'Rate limited'
  if (code === 401 || code === 403) return 'Authentication failed'
  if (code === 402 || reason === 'insufficient_quota') return 'Insufficient credits'
  if (code === 410) return reason === 'model_removed' ? 'Model removed' : 'Endpoint discontinued'
  if (code === 404 && reason === 'model_discontinued') return 'Model removed'
  if (code === 0) return 'Network failure'
  if (code === 415) return 'Unsupported media type'
  if (code === 400 || code === 422) return 'Invalid request'
  if (code >= 500 || code === 408) return 'Temporarily unavailable'
  return 'Invalid configuration'
}
export function rateUntil(value: string | null, now = Date.now()) {
  if (!value) return undefined
  const t = /^\d+(\.\d+)?$/.test(value) ? now + Math.ceil(Number(value) * 1000) : Date.parse(value)
  return Number.isFinite(t) && t > now ? t : undefined
}
export function hasFreeLabel(id: string, name: string) {
  return /(?:^|[^\p{L}\p{N}])free(?:$|[^\p{L}\p{N}])/iu.test(`${id} ${name}`)
}
export type MediaClass = { kind: Kind; controls?: string[]; input?: string[]; output?: string[] }
const imageControls = (id: string) =>
  /gpt-image|edit|fill|inpaint/.test(id)
    ? ['size', 'reference', 'mask', 'outpaint', 'batch']
    : ['size', 'reference', 'batch']
export function classifyMedia(
  model: string,
  name = '',
  input?: string[],
  output?: string[],
  raw?: any,
): MediaClass {
  const id = model.toLowerCase()
  const text = `${id} ${name}`.toLowerCase()
  const declared = String(raw?.kind ?? raw?.type ?? raw?.category ?? '').toLowerCase()
  if (/^(embedding|rerank|moderation|decision|realtime|other|3d)$/.test(declared)) return { kind: 'Other' }
  if (declared === 'image') return { kind: 'Image', controls: imageControls(id) }
  if (declared === 'video')
    return { kind: 'Video', controls: ['videoSize', 'seconds', 'ratio', 'resolution', 'reference'] }
  if (declared === 'speech' || declared === 'tts')
    return { kind: 'Speech', controls: ['voice', 'speed', 'language'] }
  if (declared === 'music') return { kind: 'Music', controls: ['music', 'duration', 'seed'] }
  if (declared === 'transcription') return { kind: 'Transcribe', controls: ['audio', 'language'] }
  if (declared === 'chat' && !/(embed|rerank|moderation|guard|decision|realtime)/.test(text))
    return { kind: 'Chat' }
  const bare = id.replace(/:(batch|tee|e2ee|free|paid|nitro|flex|priority|fast|ultrafast)$/, '')
  if (
    /(embed|embedding|rerank|moderation|guard|shieldgemma|prompt.?shield|decision|jev-|classif\w*|sentiment|toxicity|content.?filter|computer-use|search-preview)/.test(
      text,
    ) ||
    /(^|\/)realtime(\/|$)/.test(id) ||
    /^(?:bge|e5|nomic-embed|text-embedding|embed-)/.test(bare.split('/').pop() || bare)
  )
    return { kind: 'Other' }
  if (
    /(whisper|transcri|scribe|speech-to-text|speech2text|audio-to-text)/.test(text) ||
    (/\basr\b/.test(text) && output?.includes('text'))
  )
    return {
      kind: 'Transcribe',
      controls: ['audio', 'language'],
      input: input ?? ['audio'],
      output: output ?? ['text'],
    }
  if (
    /(^|\b)(music|suno|udio|lyria|song-generation|musical)(_|-|$|\b)/.test(text) ||
    /^music_/.test(id) ||
    id.includes('music-v')
  )
    return {
      kind: 'Music',
      controls: ['music', 'duration', 'seed'],
      input: input ?? ['text'],
      output: output ?? ['audio'],
    }
  if (
    input?.includes('audio') &&
    !input.includes('text') &&
    !input.includes('image') &&
    !input.includes('video') &&
    output?.includes('text') &&
    !output.includes('audio')
  )
    return { kind: 'Transcribe', controls: ['audio', 'language'], input, output }
  if (
    /(image-to-video|text-to-video|img2vid|txt2vid)/.test(text) ||
    /(?:^|[/_-])(sora|veo|kling|pika|ltx)(?:[/._-]|[0-9]|$)|wan[\d.-]|runway|hailuo|seedance|cosmos-predict|mochi|hunyuan.*video|dreamina|moviegen|imagine-video|video.*generat/.test(
      text,
    ) ||
    (output?.includes('video') && !output.includes('text'))
  )
    return {
      kind: 'Video',
      controls: ['videoSize', 'seconds', 'ratio', 'resolution', 'reference'],
      input: input ?? ['text'],
      output: output ?? ['video'],
    }
  if (
    /(gpt-image|dall[- ]?e|imagen|flux|stable-diffusion|sdxl|midjourney|ideogram|recraft|seedream|nano-banana|grok-imagine-image|text-to-image|txt2img|kolors|lumina|phoenix|image-\d)/.test(
      text,
    ) ||
    (/image/.test(text) && /(generat|creat|edit)/.test(text)) ||
    (output?.includes('image') && !output.includes('text'))
  )
    return {
      kind: 'Image',
      controls: imageControls(id),
      input: input ?? ['text'],
      output: output ?? ['image'],
    }
  if (
    /(tts|text-to-speech|speech-to-text|speech-synthesis|cosyvoice|f5-tts|kokoro|eleven)/.test(text) ||
    (output?.includes('audio') && input?.includes('text') && !input.includes('audio'))
  )
    return {
      kind: 'Speech',
      controls: ['voice', 'speed', 'language', ...(id.includes('gpt-4o-mini-tts') ? ['emotion'] : [])],
      input: input ?? ['text'],
      output: output ?? ['audio'],
    }
  if (output?.length && !output.includes('text') && !output.includes('image')) {
    if (output.includes('audio'))
      return {
        kind: input?.includes('audio') ? 'Transcribe' : 'Speech',
        controls: input?.includes('audio') ? ['audio', 'language'] : ['voice', 'speed', 'language'],
      }
    return { kind: 'Other' }
  }
  return { kind: 'Chat' }
}
export function applyFreeRouting(routes: Route[], providers: Provider[]) {
  const declared = new Set(providers.filter((p) => p.declaredFree).map((p) => p.id))
  const labeled = new Set(
    routes.filter((r) => !r.missing && r.kind !== 'Other' && hasFreeLabel(r.model, r.name)).map((r) => r.pid),
  )
  return routes.map((r) => {
    if (r.billingRequired) return { ...r, free: false, freeBasis: undefined }
    if (hasFreeLabel(r.model, r.name)) return { ...r, free: true, freeBasis: 'model name' as const }
    if (r.catalogFree) return { ...r, free: true, freeBasis: 'provider catalog' as const }
    if (!declared.has(r.pid)) return r
    const eligible =
      !labeled.has(r.pid) && (r.referencePrice === true || !(r.price! > 0 || r.outputPrice! > 0))
    return { ...r, free: eligible, freeBasis: eligible ? ('user declaration' as const) : undefined }
  })
}
export function rank(routes: Route[], s: Settings, stats: Record<string, Stat>, pin = '', now = Date.now()) {
  const paid = s.paid && s.policy !== 'Free only'
  const choices = routes.filter(
    (r) =>
      !r.missing &&
      (!pin || r.id === pin) &&
      (r.free || paid) &&
      !(stats[r.id]?.until! > now) &&
      (pin || grade(stats[r.id], s.limits) !== 6),
  )
  const score = (r: Route) => {
    const t = stats[r.id]
    const speed = t?.speed ?? 0,
      delay = t?.latency ?? 1e6
    const cost = r.free ? 0 : r.price != null && r.outputPrice != null ? r.price + r.outputPrice : 1e9
    const health = t?.status && t.status !== 'Ready' && (!t.until || t.until > now) ? 1 : 0
    const blended = delay / 1000 + 100 / (speed || 0.001)
    const primary =
      s.policy === 'Fastest'
        ? -speed
        : s.policy === 'Lowest latency'
          ? delay
          : s.policy === 'Cheapest'
            ? cost
            : s.policy === 'Free first'
              ? Number(!r.free)
              : 0
    return [primary, health, Number(s.preferred !== r.pid), blended, cost]
  }
  return choices.sort((a, b) => {
    const A = score(a),
      B = score(b)
    for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) return A[i] - B[i]
    return a.id.localeCompare(b.id)
  })
}
const labRules: [RegExp, string][] = [
  [/claude|anthropic/, 'Anthropic'],
  [/gpt[- ]|chatgpt|codex|whisper|sora|dall-e|\bo[134]\b/, 'OpenAI'],
  [/gemini|gemma|imagen|veo|nano[- ]banana/, 'Google'],
  [/deepseek/, 'DeepSeek'],
  [/grok/, 'xAI'],
  [/llama|meta-llama/, 'Meta'],
  [/glm|zhipu/, 'Zhipu AI'],
  [/mistral|ministral|mixtral|codestral|devstral|magistral/, 'Mistral'],
  [/qwen|qwq|tongyi|\bwan[- .\d]|happywan/, 'Alibaba'],
  [/command|cohere/, 'Cohere'],
  [/nemotron/, 'NVIDIA'],
  [/phi-\d/, 'Microsoft'],
  [/kimi|moonshot/, 'Moonshot'],
  [/minimax|abab/, 'MiniMax'],
  [/sonar|perplexity/, 'Perplexity'],
  [/flux|black.forest/, 'Black Forest Labs'],
  [/stable-diffusion|sdxl/, 'Stability AI'],
  [/eleven|\bscribe\b|^scribe_/, 'ElevenLabs'],
  [/lyria/, 'Google'],
  [/seedance|seedream|seed-tts|bytedance/, 'ByteDance'],
  [/\bkling/, 'Kuaishou'],
  [/hailuo/, 'MiniMax'],
  [/recraft/, 'Recraft'],
  [/voxtral/, 'Mistral'],
  [/orpheus/, 'Canopy Labs'],
  [/assemblyai/, 'AssemblyAI'],
  [/windows speech|system\.speech/, 'Microsoft'],
  [/inkling/, 'Thinking Machines'],
  [/stepfun|step[- ]\d/, 'StepFun'],
  [/ernie/, 'Baidu'],
  [/muse-ember|muse-voice/, 'Meta'],
]
export function labOf(r: Route, provider?: Provider) {
  const text = `${r.model.split('/').pop()} ${r.name}`.toLowerCase()
  for (const [re, lab] of labRules) if (re.test(text)) return lab
  return (
    (
      {
        Gemini: 'Google',
        Qwen: 'Alibaba',
        Zai: 'Zhipu AI',
        OpenAI: 'OpenAI',
        Anthropic: 'Anthropic',
        DeepSeek: 'DeepSeek',
        Mistral: 'Mistral',
        ElevenLabs: 'ElevenLabs',
        xAI: 'xAI',
      } as Record<string, string>
    )[provider?.adapter ?? ''] || 'Other'
  )
}
function releaseID(r: Route) {
  return r.model
    .toLowerCase()
    .split('/')
    .at(-1)!
    .replace(/(?:[:_-]free|:tee|:fast|:nitro)$/, '')
}
export function recencyScore(r: Route, now = Date.now()) {
  const id = releaseID(r)
  const date = id.match(/(?:^|-)(20\d\d)-?(\d\d)-?(\d\d)(?:$|-)/)
  const iso = date ? `${date[1]}-${date[2]}-${date[3]}` : ''
  const times = [r.released, Date.parse((releases as Record<string, string>)[id]), Date.parse(iso)]
  return (
    times.find((t): t is number => !!t && Number.isFinite(t) && t <= now && t >= Date.UTC(2016, 0, 1)) ?? 0
  )
}
function generation(r: Route) {
  const id = releaseID(r)
  const v = id.match(/(?:^|[a-z -])(?:v|k|m)?(\d{1,2})(?:[.-](\d{1,2}))?(?=$|[-. ])/)
  const build = id.match(/-(\d{4})$/)
  return [Number(v?.[1] || 0), Number(v?.[2] || 0), Number(build?.[1] || 0)]
}
export function recommendedRoutes(
  state: { routes: Route[]; providers: Provider[]; stats: Record<string, Stat>; settings: Settings },
  kind: Kind,
  now = Date.now(),
): Route[] {
  const providers = new Map(state.providers.map((p) => [p.id, p]))
  const source = groups(
    state.routes.filter((r) => {
      const p = providers.get(r.pid),
        stat = state.stats[r.id]
      if (!r.free || r.billingRequired || r.missing || r.kind !== kind || !p || p.error || p.retry! > now)
        return false
      if (stat?.status && stat.status !== 'Ready' && !(stat.until && stat.until <= now)) return false
      if (
        kind === 'Chat' &&
        (/decid|decision|guard|moderation|embed|rerank|ocr|toolcall|classifier|safety|reward|lora|legacy|deprecated|realtime|transcrib|tts|image-gen/i.test(
          r.model + ' ' + r.name,
        ) ||
          (r.output?.length && !r.output.includes('text')))
      )
        return false
      return true
    }),
  )
    .map((list) => rank(list, state.settings, state.stats, '', now)[0])
    .filter(Boolean)
  const byLab = new Map<string, Route[]>()
  for (const r of source) {
    const lab = labOf(r, providers.get(r.pid))
    if (lab === 'Other') continue
    if (!byLab.has(lab)) byLab.set(lab, [])
    byLab.get(lab)!.push(r)
  }
  const quality = (a: Route, b: Route) =>
    (state.stats[b.id]?.speed ?? -1) - (state.stats[a.id]?.speed ?? -1) ||
    (state.stats[a.id]?.latency ?? Infinity) - (state.stats[b.id]?.latency ?? Infinity) ||
    (b.context ?? 0) - (a.context ?? 0) ||
    a.name.localeCompare(b.name)
  const recent = (a: Route, b: Route) => recencyScore(b, now) - recencyScore(a, now)
  const reps = [...byLab.values()]
    .map(
      (list) =>
        list.sort((a, b) => {
          const x = generation(a),
            y = generation(b)
          const versions = y[0] - x[0] || y[1] - x[1] || y[2] - x[2]
          const series = (r: Route) =>
            releaseID(r)
              .split(/\d/)[0]
              .replace(/[. -]+$/, '')
          if (
            x[0] &&
            y[0] &&
            series(a) === series(b) &&
            (!recencyScore(a, now) || !recencyScore(b, now)) &&
            versions
          )
            return versions
          return recent(a, b) || versions || quality(a, b)
        })[0],
    )
    .sort((a, b) => recent(a, b) || quality(a, b))
  if (reps.length <= 3) return reps
  const rest = reps
    .slice(1, 6)
    .filter((r, i) => i < 2 || recencyScore(reps[0], now) - recencyScore(r, now) <= 90 * 86400000)
  const offset = Math.floor(now / 60000) % rest.length
  return [reps[0], rest[offset], rest[(offset + 1) % rest.length]]
}
export function fuzzy(q: string, s: string) {
  let n = 0
  q = q.toLowerCase().replace(/\s/g, '')
  for (const ch of s.toLowerCase()) if (ch === q[n]) n++
  return n === q.length
}
export function groups(routes: Route[]) {
  const m = new Map<string, Route[]>()
  for (const r of routes) {
    if (!m.has(r.key)) m.set(r.key, [])
    m.get(r.key)!.push(r)
  }
  return [...m.values()]
}
export const webSites: Record<string, string> = {
  ChatGPT: 'https://chatgpt.com/',
  Claude: 'https://claude.ai/',
  Gemini: 'https://gemini.google.com/',
  Suno: 'https://suno.com/',
  Udio: 'https://www.udio.com/',
}
export const adapters: Record<
  string,
  {
    base: string
    docs: string
    auth?: string
    local?: boolean
    catalog?: string
    publicList?: boolean
  }
> = {
  OpenAI: { base: 'https://api.openai.com/v1', docs: 'https://developers.openai.com/api/docs/models' },
  Anthropic: {
    base: 'https://api.anthropic.com/v1',
    docs: 'https://platform.claude.com/docs/en/about-claude/models/overview',
    auth: 'x-api-key',
  },
  Gemini: {
    base: 'https://generativelanguage.googleapis.com/v1beta',
    docs: 'https://ai.google.dev/gemini-api/docs/pricing',
    auth: 'x-goog-api-key',
  },
  OpenRouter: {
    base: 'https://openrouter.ai/api/v1',
    docs: 'https://openrouter.ai/docs/guides/routing/model-variants/free',
  },
  DeepSeek: { base: 'https://api.deepseek.com', docs: 'https://api-docs.deepseek.com/quick_start/pricing' },
  Groq: { base: 'https://api.groq.com/openai/v1', docs: 'https://console.groq.com/docs/models' },
  xAI: { base: 'https://api.x.ai/v1', docs: 'https://docs.x.ai/developers/models' },
  Qwen: {
    base: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    docs: 'https://www.alibabacloud.com/help/en/model-studio/models',
  },
  Mistral: { base: 'https://api.mistral.ai/v1', docs: 'https://docs.mistral.ai/models/' },
  NVIDIA: { base: 'https://integrate.api.nvidia.com/v1', docs: 'https://build.nvidia.com/models' },
  'Hugging Face': {
    base: 'https://router.huggingface.co/v1',
    docs: 'https://huggingface.co/docs/inference-providers/pricing',
  },
  Cerebras: {
    base: 'https://api.cerebras.ai/v1',
    docs: 'https://inference-docs.cerebras.ai/resources/openai',
  },
  'Cloudflare Workers AI': {
    base: 'https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1',
    docs: 'https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/',
  },
  Zai: { base: 'https://api.z.ai/api/paas/v4', docs: 'https://docs.z.ai/guides/develop/openai/python' },
  Cohere: {
    base: 'https://api.cohere.ai/compatibility/v1',
    docs: 'https://docs.cohere.com/docs/compatibility-api',
  },
  Kilo: { base: 'https://ai-gateway.kilo.ai/api/v1', docs: 'https://kilo.ai/docs/gateway/api-reference' },
  Pollinations: { base: 'https://gen.pollinations.ai/v1', docs: 'https://gen.pollinations.ai/docs' },
  ChatAnywhere: { base: 'https://api.chatanywhere.tech/v1', docs: 'https://docs.chatanywhere.tech/' },
  OrcaRouter: {
    base: 'https://api.orcarouter.ai/v1',
    docs: 'https://docs.orcarouter.ai/getting-started/quickstart',
  },
  UnoRouter: {
    base: 'https://api.unorouter.com/v1',
    docs: 'https://unorouter.com/en/docs/platform/quickstart',
  },
  AgentRouter: { base: 'https://agentrouter.org/v1', docs: 'https://agentrouter.org/docs/opencode.html' },
  FreeModel: { base: 'https://freemodel.in/v1', docs: 'https://freemodel.in/docs/getting-started' },
  'Free GPT API': { base: 'https://free.v36.cm/v1', docs: 'https://github.com/yawumi/free-gpt-api' },
  SilvrAI: { base: 'https://api.silvrai.net/v1', docs: 'https://silvrai.net/' },
  'Relay.fast': { base: 'https://relay.fast/v1', docs: 'https://relay.fast/docs' },
  Coarena: { base: 'https://coarena.ai/api/v1', docs: 'https://coarena.ai/docs' },
  Numes: { base: 'https://api.numes.ai/api/v1', docs: 'https://numes.ai/docs/integrations/overview' },
  Puter: {
    base: 'https://api.puter.com/puterai/openai/v1',
    docs: 'https://developer.puter.com/tutorials/use-openai-sdk-with-puter',
  },
  '100millionseek': { base: 'https://100milionseek.top/v1', docs: 'https://100milionseek.top/docs' },
  BlazeAPI: { base: 'https://api.blazeapi.org/paid/v1', docs: 'https://blazeapi.org/docs' },
  ElevenLabs: {
    base: 'https://api.elevenlabs.io/v1',
    auth: 'xi-api-key',
    docs: 'https://elevenlabs.io/docs/api-reference/music/compose',
  },
  Ollama: { base: 'http://127.0.0.1:11434/v1', local: true, docs: 'https://docs.ollama.com/api/' },
  'LM Studio': {
    base: 'http://127.0.0.1:1234/v1',
    local: true,
    docs: 'https://lmstudio.ai/docs/developer/openai-compat',
  },
  'Stable Diffusion WebUI': {
    base: 'http://127.0.0.1:7860/sdapi/v1',
    local: true,
    docs: 'https://github.com/AUTOMATIC1111/stable-diffusion-webui/wiki/API',
  },
  'Local server': {
    base: 'http://127.0.0.1:8080/v1',
    local: true,
    docs: 'https://github.com/ggml-org/llama.cpp',
  },
  ...additionalProviders,
  'Custom gateway': { base: '', docs: '' },
}
