import { randomUUID, createHash } from 'node:crypto'
import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  adapters,
  classify,
  classifyMedia,
  hasFreeLabel,
  rateUntil,
  rank,
  type Provider,
  type Route,
  type Kind,
} from '../shared/core'
import type { Store } from './store'
import { accountModels, accountName, claudeName } from './account'
import { listVoices } from './speech'

export const uid = () => randomUUID()
export type Vault = { seal: (text: string) => Promise<Buffer>; open: (b: Buffer) => Promise<string> }
export function verify_gateway(adapter: string, value?: string) {
  if (!Object.hasOwn(adapters, adapter)) throw Error('Choose a known provider or custom gateway.')
  const a = adapters[adapter],
    url = new URL(value || a.base)
  const loop = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^https?:$/.test(url.protocol) ||
    (!loop && url.protocol !== 'https:') ||
    (a.local && !loop)
  )
    throw Error('Use a clean HTTPS API base URL, or a loopback address for a local service.')
  const base = url.href.replace(/\/+$/, '')
  if (adapter === 'Cloudflare Workers AI') {
    if (!/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/ai\/v1$/i.test(base))
      throw Error('Replace YOUR_ACCOUNT_ID with your 32-character Cloudflare account ID.')
    return base
  }
  if (a.base && !a.local && base !== a.base)
    throw Error('Provider address mismatch. Add a custom gateway separately.')
  return base
}
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[_ .\/()-]/g, '')
    .replace(/(apikey|token|key)$/, '')
export function identify_provider(s: string, key: string) {
  if (s) {
    if (['google', 'googleai'].includes(norm(s))) return 'Gemini'
    if (norm(s) === 'hf') return 'Hugging Face'
    return Object.keys(adapters).find(
      (a) => norm(a) === norm(s) || (adapters[a].catalog && norm(adapters[a].catalog!) === norm(s)),
    )
  }
  return key.startsWith('sk-ant-')
    ? 'Anthropic'
    : key.startsWith('sk-orca-')
      ? 'OrcaRouter'
      : key.startsWith('sk-numes-')
        ? 'Numes'
        : key.startsWith('sk-or-')
          ? 'OpenRouter'
          : key.startsWith('gsk_')
            ? 'Groq'
            : key.startsWith('csk-')
              ? 'Cerebras'
              : key.startsWith('mstrl_')
                ? 'Mistral'
                : key.startsWith('cfut_')
                  ? 'Cloudflare Workers AI'
                  : key.startsWith('coa_')
                    ? 'Coarena'
                    : key.startsWith('fm_live_') || key.startsWith('fm_')
                      ? 'FreeModel'
                      : key.startsWith('hms-')
                        ? '100millionseek'
                        : key.startsWith('blaze-')
                          ? 'BlazeAPI'
                          : key.startsWith('msk_')
                            ? 'Pollinations'
                            : key.startsWith('AQ.')
                              ? 'Gemini'
                              : key.startsWith('sk-proj-')
                                ? 'OpenAI'
                                : key.startsWith('hf_')
                                  ? 'Hugging Face'
                                  : key.startsWith('xai-')
                                    ? 'xAI'
                                    : undefined
}
export function parseImport(raw: string) {
  const list: { hint: string; key: string }[] = []
  function add(hint: string, value: unknown) {
    if (typeof value !== 'string' || !value.trim()) return
    if (/base[_-]?url|endpoint|host|model/i.test(hint) && !identify_provider(hint, '')) return
    const key = value.trim().replace(/^['"]|['"]$/g, '')
    if (key && !/\s|:\/\//.test(key)) list.push({ hint, key })
  }
  function visit(o: any, hint = '') {
    if (Array.isArray(o)) return o.forEach((x) => visit(x, hint))
    if (typeof o === 'string') return add(hint, o)
    if (!o || typeof o !== 'object') return
    const key = o.apiKey ?? o.api_key ?? o.key ?? o.token
    if (key) return add(String(o.provider ?? o.name ?? hint), key)
    for (const [k, v] of Object.entries(o)) visit(v, k)
  }
  if (/^[\[{]/.test(raw.trim())) {
    try {
      visit(JSON.parse(raw))
    } catch {
      throw Error('Invalid JSON. Use an object of provider names and API keys.')
    }
  } else
    for (let line of raw.split(/\r?\n/)) {
      line = line
        .trim()
        .replace(/^export\s+/, '')
        .replace(/\s+#.*$/, '')
      if (!line || line.startsWith('#')) continue
      const m = line.match(/^([\w .\/()-]+?)\s*[:=]\s*(.+)$/) ?? line.match(/^(\S+)\s+(\S+)$/)
      add(m?.[1] ?? '', m?.[2] ?? line)
    }
  if (!list.length) throw Error('No credentials recognized. Try PROVIDER_API_KEY=value.')
  return list.map(({ key, hint }) => ({ adapter: identify_provider(hint, key), key }))
}
const mask = (key: string) => (key.length > 8 ? '••••' + key.slice(-4) : '••••')
export function modelKey(adapter: string, id: string, base: string) {
  // Only group exact versioned upstream IDs or the very same endpoint and model.
  const pair = adapter === 'OpenRouter' ? id : `${adapter.toLowerCase()}/${id}`
  if (/^(openai\/gpt-[a-z\d.-]+-\d{4}-\d\d-\d\d|anthropic\/claude-[a-z\d.-]+-\d{8})$/i.test(pair)) return pair
  return `${base}::${id}`
}
const nums = (v: any) => (v !== '' && v != null && Number.isFinite(+v) && +v >= 0 ? +v : undefined)
const strings = (v: any) =>
  Array.isArray(v) && v.length ? v.filter((x) => typeof x === 'string') : undefined
function formats(value: unknown) {
  const entries = typeof value === 'string' ? value.split(/[+,|]/) : strings(value)
  const result = new Set<string>()
  for (const item of entries ?? []) {
    const type = item
      .trim()
      .toLowerCase()
      .split('/')[0]
      .replace(/_(input|output)$/, '')
    if (!type || type === 'unknown') continue
    result.add(
      ({ images: 'image', vision: 'image', speech: 'audio', document: 'pdf' } as Record<string, string>)[
        type
      ] || type,
    )
  }
  return result.size ? [...result] : undefined
}
export function modalities(x: any) {
  const cap = x.capabilities ?? {}
  const [left, right] = String(x.architecture?.modality ?? x.modality ?? '').split(/\s*(?:->|→)\s*/)
  let input = formats(
    x.architecture?.input_modalities ??
      x.input_modalities ??
      x.inputModalities ??
      x.modalities?.input ??
      cap.input_modalities ??
      cap.input ??
      left,
  )
  let output = formats(
    x.architecture?.output_modalities ??
      x.output_modalities ??
      x.outputModalities ??
      x.modalities?.output ??
      cap.output_modalities ??
      cap.output ??
      right,
  )
  const vision = cap.image_input?.supported ?? cap.vision ?? x.vision ?? x.supports_vision
  const chat =
    ['chat', 'text', 'text-generation', 'text generation'].includes(
      String(x.category ?? x.kind ?? x.type ?? x.task?.name).toLowerCase(),
    ) ||
    x.endpoints?.includes?.('chat') ||
    x.endpoint_capabilities?.includes?.('chat_completions') ||
    x.supported_endpoints?.includes?.('/v1/chat/completions')
  if (chat || typeof vision === 'boolean' || left === 'text') output ??= ['text']
  if (!input && typeof vision === 'boolean') input = vision ? ['text', 'image'] : ['text']
  if (!input && chat && x.multimodal === false) input = ['text']
  if (!input && Array.isArray(x.modalities)) input = formats(x.modalities)
  return { input, output }
}
const catalogNames: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(adapters).flatMap(([name, a]) => (a.catalog ? [[name, a.catalog]] : [])),
  ),
  OpenAI: 'openai',
  Gemini: 'google',
  Anthropic: 'anthropic',
  Groq: 'groq',
  Mistral: 'mistral',
  DeepSeek: 'deepseek',
  xAI: 'xai',
  NVIDIA: 'nvidia',
  OpenRouter: 'openrouter',
  Qwen: 'alibaba',
  'Hugging Face': 'huggingface',
  Cerebras: 'cerebras',
  Cohere: 'cohere',
  Zai: 'zai',
  Kilo: 'kilo',
  OrcaRouter: 'orcarouter',
  UnoRouter: 'unorouter',
  'Cloudflare Workers AI': 'cloudflare-workers-ai',
  AgentRouter: 'agentrouter',
}
let catalog: Promise<any> | undefined,
  expires = 0
async function catalogFor(adapter: string) {
  if (!catalogNames[adapter]) return
  if (!catalog || expires < Date.now()) {
    expires = Date.now() + 86400000
    // Static URL; never attach a provider identifier, key, or usage information.
    catalog = fetch('https://models.dev/api.json', { redirect: 'error', signal: AbortSignal.timeout(10000) })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
  }
  return (await catalog)?.[catalogNames[adapter]]?.models
}
export function enrich(r: Route, model: any, adapter: string) {
  if (!model || model.id !== r.model || !catalogNames[adapter]) return r
  const c = nums(model.limit?.context),
    cost = model.cost
  if (typeof model.release_date === 'string') {
    const t = Date.parse(model.release_date)
    if (!Number.isNaN(t)) r.released = t
  }
  if (!r.context && c) r.context = c
  r.input ??= formats(model.modalities?.input)
  r.output ??= formats(model.modalities?.output)
  if (r.tools == null && typeof model.tool_call === 'boolean') r.tools = model.tool_call
  if (r.name === r.model && typeof model.name === 'string') r.name = model.name
  if (typeof model.family === 'string') r.family = model.family
  if (
    r.kind === 'Chat' &&
    ((model.type && model.type !== 'chat') || (r.output?.length && !r.output.includes('text')))
  )
    r.kind = 'Other'
  if (
    r.kind === 'Chat' &&
    nums(cost?.input) != null &&
    nums(cost?.output) != null &&
    cost.input + cost.output > 0
  ) {
    if (r.price == null && r.outputPrice == null) r.referencePrice = true
    r.price ??= cost.input
    r.outputPrice ??= cost.output
  }
  if (adapter === 'OpenAI' && r.kind === 'Chat') {
    const efforts = model.reasoning_options?.find?.((x: any) => x.type === 'effort')?.values
    if (Array.isArray(efforts))
      r.reasoning = efforts.filter((x) =>
        ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(x),
      )
  }
  if (model.type === 'transcription' && adapter === 'Groq' && /^whisper-large-v3(-turbo)?$/.test(r.model)) {
    r.kind = 'Transcribe'
    r.controls = ['audio', 'language']
    r.input = ['audio']
    r.output = ['text']
  }
  const canonical = model.canonical_model_id
  if (
    typeof canonical === 'string' &&
    canonical.includes('/') &&
    !/latest|preview|:|auto|router/i.test(canonical)
  ) {
    const suffix = canonical.substring(canonical.indexOf('/') + 1)
    if (r.model === canonical || (r.model === suffix && canonical.startsWith(catalogNames[adapter] + '/')))
      r.key = 'canonical:' + canonical
  }
  r.source += ' · https://models.dev/api.json (' + catalogNames[adapter] + ')'
  return r
}
export function describe(p: Provider, x: any): Route | undefined {
  const a = p.adapter
  const rawId = String(x.id ?? x.model_id ?? x.model ?? x.name ?? '')
  const id = a === 'Gemini' ? rawId.replace(/^models\//, '') : rawId
  if (!id || /[\s{}#\x00-\x1f\\]/.test(id) || id.length > 240) return
  const { input, output } = modalities(x)
  const pr = nums(x.pricing?.prompt),
    co = nums(x.pricing?.completion)
  const name = String(x.displayName || x.display_name || x.title || x.name || id).replace(/^models\//, '')
  const catalogFree =
    (!!adapters[a]?.local && !/(:|-|\/)cloud\b/i.test(id) && !x.remote_model) ||
    x.isFree === true ||
    x.is_free === true
  const r: Route = {
    id: createHash('sha256')
      .update(p.id + '\0' + id)
      .digest('hex')
      .slice(0, 24),
    pid: p.id,
    model: id,
    name,
    key: modelKey(a, id, p.base),
    family:
      String(
        x.family ??
          id
            .split('/')
            .pop()
            ?.split(/[-.:0-9]/)[0] ??
          a,
      ) || a,
    kind: 'Chat',
    context: nums(
      x.context_length ??
        x.context_window ??
        x.context ??
        x.limit?.context ??
        x.limits?.max_context_length ??
        x.inputTokenLimit ??
        x.max_context_length ??
        x.max_input_tokens ??
        x.max_model_len ??
        x.meta?.n_ctx,
    ),
    input,
    output,
    free: catalogFree || hasFreeLabel(id, name),
    catalogFree,
    billingRequired: a === 'Puter' || x.paid_only === true || id.endsWith(':paid'),
    thinking:
      x.reasoning?.required === true || x.requires_reasoning === true
        ? 'required'
        : x.reasoning?.efforts?.includes?.('none') || x.reasoning_efforts?.includes?.('none')
          ? 'none'
          : x.supports_thinking === true || x.supported_parameters?.includes?.('enable_thinking')
            ? 'disabled'
            : undefined,
    checked: Date.now(),
    // Gateway `created` often records catalog insertion, not the model release.
    released: Date.parse(x.release_date ?? x.releaseDate ?? x.released_at ?? '') || undefined,
    source: p.base + '/models',
    tools:
      x.capabilities?.function_calling ??
      x.tool_call ??
      (typeof x.tools === 'boolean' ? x.tools : undefined) ??
      (Array.isArray(x.supported_parameters) ? x.supported_parameters.includes('tools') : undefined),
    price: pr == null ? nums(x.pricing?.input_per_million_usd) : pr * 1e6,
    outputPrice: co == null ? nums(x.pricing?.output_per_million_usd) : co * 1e6,
  }
  function media(kind: Kind, controls: string[], input: string[], output: string[]) {
    Object.assign(r, { kind, controls, input: r.input ?? input, output: r.output ?? output })
  }
  if (a === 'Windows Speech') {
    media('Speech', ['voice', 'rate'], ['text'], ['audio'])
    r.free = true
    r.source = 'System.Speech · installed desktop voices'
  }
  if (a === 'Stable Diffusion WebUI') {
    media(
      'Image',
      [
        'reference',
        'mask',
        'outpaint',
        'diffuse',
        'negative',
        'seed',
        'batch',
        ...(p.upscalers?.length ? ['upscale'] : []),
      ],
      ['text', 'image'],
      ['image'],
    )
    r.source = p.base + '/sd-models'
  }
  if (a === accountName)
    return {
      ...r,
      input: ['text'],
      output: ['text'],
      source: 'https://opencode.ai/docs/providers/',
      note: 'OpenCode OAuth · text only, single response, quoted history. No privileged system messages. Account eligibility and quota vary.',
    }
  if (
    /embed|moderation|rerank|realtime|dall-e|image-|tts|transcribe|whisper|sora|imagen|veo-|audio|search-preview|computer-use|^music_|flux|stable-diffusion/i.test(
      id,
    ) ||
    (output && !output.includes('text')) ||
    /^(?:embedding|rerank|image|audio|speech|music|video|transcription|moderation|decision|3d|realtime|other)$/.test(
      x.kind ?? x.type ?? x.category,
    ) ||
    /:(batch|e2ee)$/.test(id) ||
    /^jev-/.test(id) ||
    x.max_tokens === 0 ||
    x.available_for_account === false
  )
    r.kind = 'Other'
  if (a === 'Gemini' && !x.supportedGenerationMethods?.includes('generateContent')) r.kind = 'Other'
  if (
    ['OpenAI', 'Custom gateway', 'Local server', 'FreeModel', 'ChatAnywhere', 'SilvrAI', 'BlazeAPI'].includes(
      a,
    )
  ) {
    if (/^gpt-image-(1|1-mini|1\.5|2|2\.5-(sunburst|flare))($|-20)/.test(id))
      media('Image', ['size', 'reference', 'mask', 'outpaint', 'batch'], ['text', 'image'], ['image'])
    if (/^sora-2(-pro)?$/.test(id))
      media(
        'Video',
        ['videoSize', 'seconds', 'reference', 'remix'],
        ['text', 'image', 'video'],
        ['video', 'audio'],
      )
    if (/^(tts-1(-hd)?|gpt-4o-mini-tts(-\d{4}-\d\d-\d\d)?)$/.test(id))
      media('Speech', ['voice', 'speed', ...(id.startsWith('gpt') ? ['emotion'] : [])], ['text'], ['audio'])
    if (/^(whisper-1|gpt-4o-(mini-)?transcribe)$/.test(id))
      media('Transcribe', ['audio', 'language'], ['audio'], ['text'])
    if (a === 'OpenAI' && id === 'gpt-6-luna')
      Object.assign(r, {
        context: r.context ?? 1050000,
        input: r.input ?? ['text', 'image'],
        output: r.output ?? ['text'],
        price: 0.1,
        outputPrice: 0.5,
        tools: true,
        source: 'https://developers.openai.com/api/docs/models/gpt-6-luna',
        reasoning: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        note: 'Standard API base price up to 272K input. Long context and regional rates may differ.',
      })
  }
  if (a === 'ElevenLabs') {
    r.kind = 'Other'
    if (x.can_do_text_to_speech) media('Speech', ['voice', 'speed', 'language'], ['text'], ['audio'])
    if (/^music_v(1|2|2_5)$/.test(id)) {
      media('Music', ['music', 'duration', 'seed'], ['text'], ['audio'])
      if (x.manual) {
        r.note = 'Enabled manually. Your plan must include Music API access.'
        r.source = adapters.ElevenLabs.docs
      }
    }
    if (/^scribe_v[12]$/.test(id)) media('Transcribe', ['audio', 'language'], ['audio'], ['text'])
  }
  if (a === 'xAI' && /^grok-imagine-video(-1\.5(-lite)?)?$/.test(id))
    media('Video', ['ratio', 'resolution', 'duration', 'reference'], ['text', 'image'], ['video'])
  if (a === 'xAI' && /^grok-imagine-image(-pro)?$/.test(id))
    media('Image', ['ratio', 'reference'], ['text', 'image'], ['image'])
  if (a === 'Anthropic' && r.kind === 'Chat') {
    r.tools = true
    r.output = ['text']
    if (x.capabilities?.image_input?.supported) r.input ??= ['text', 'image']
  }
  if (a === 'Puter') {
    r.source = 'https://api.puter.com/puterai/chat/models/details'
    r.note = 'Public Puter chat catalog. The OpenAI-compatible endpoint requires a paid Puter plan.'
  }
  if (a !== 'Stable Diffusion WebUI' && a !== 'Windows Speech' && a !== 'ElevenLabs') {
    const cls = classifyMedia(id, name, r.input, r.output, x)
    if (
      cls.kind === 'Image' ||
      cls.kind === 'Video' ||
      cls.kind === 'Speech' ||
      cls.kind === 'Music' ||
      cls.kind === 'Transcribe'
    )
      media(cls.kind, cls.controls!, cls.input!, cls.output!)
    else if (cls.kind === 'Other') r.kind = 'Other'
  }
  return r
}
export class HTTPFailure extends Error {
  constructor(
    public status: string,
    public until?: number,
    public code?: number,
    public detail?: string,
  ) {
    super(
      `${status}${code ? ' · HTTP ' + code : ''}${until ? ' · retry after ' + new Date(until).toLocaleTimeString() : ''}${detail ? ' · ' + detail : ''}`,
    )
  }
}
export function connectionFailure(error: unknown, signal?: AbortSignal, streaming = false) {
  const err = error as { name?: string; cause?: { code?: string } } | null
  const reason = signal?.reason as { name?: string } | undefined
  const code = err?.cause?.code
  if (err?.name === 'TimeoutError' || reason?.name === 'TimeoutError' || /_TIMEOUT$/.test(code || ''))
    return new HTTPFailure('Connection timed out')
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN')
    return new HTTPFailure('Network failure', undefined, undefined, 'DNS lookup failed')
  if (code && /^(CERT_|ERR_TLS_|UNABLE_TO_|SELF_SIGNED_CERT_|DEPTH_ZERO_SELF_SIGNED_CERT)/.test(code))
    return new HTTPFailure('Network failure', undefined, undefined, 'TLS certificate validation failed')
  return new HTTPFailure(streaming ? 'Connection dropped during response' : 'Network failure')
}
export async function checked(res: Response) {
  if (res.ok) return res
  let reason = ''
  let detail = ''
  try {
    const text = await res.text()
    try {
      const parsed = JSON.parse(text) as any
      reason = parsed.error?.code || parsed.code || ''
      detail = String(parsed.error?.message || parsed.message || '')
    } catch {
      detail = text
    }
  } catch {}
  detail = detail
    .replace(/[\s\x00-\x1f]+/g, ' ')
    .trim()
    .slice(0, 220)
  if (detail === '[object Object]') detail = ''
  throw new HTTPFailure(
    classify(res.status, reason),
    rateUntil(res.headers.get('retry-after')),
    res.status,
    detail || undefined,
  )
}
// Never pass a server-supplied URL to the credentialed request method.
function nextModelPage(p: Provider, path: string, headers: Headers, info: any, list: any[]): string {
  const url = new URL(p.base + path)
  const page = info.pagination ?? info.meta?.pagination ?? info
  const next =
    page.next_url ??
    page.links?.next ??
    page.next ??
    headers.get('link')?.match(/<([^>]+)>\s*;\s*rel="?next"?(?:\s*[,;]|$)/i)?.[1]
  if (typeof next === 'string' && /^(https?:|\/|\?)/i.test(next)) {
    const target = new URL(next, url)
    if (
      target.origin !== url.origin ||
      target.pathname !== url.pathname ||
      target.username ||
      target.password ||
      target.hash
    )
      throw new HTTPFailure('Invalid model pagination link')
    return '/models' + target.search
  }
  const params = url.searchParams
  if (page.nextPageToken) params.set('pageToken', page.nextPageToken)
  else if (page.next_page_token) params.set('page_token', page.next_page_token)
  else if (page.next_cursor || page.nextCursor) params.set('cursor', page.next_cursor || page.nextCursor)
  else if (page.next_page || page.nextPage) params.set('page', page.next_page || page.nextPage)
  else if (
    Number(page.total_pages ?? page.totalPages ?? page.last_page) >
    Number(page.current_page ?? page.page ?? params.get('page') ?? 1)
  )
    params.set('page', String(Number(page.current_page ?? page.page ?? params.get('page') ?? 1) + 1))
  else if (page.has_more || page.hasMore) {
    const last = page.last_id ?? list.at(-1)?.id
    if (!last || !list.length) throw new HTTPFailure('Incomplete model list')
    params.set(p.adapter === 'Anthropic' ? 'after_id' : 'after', last)
  } else return ''
  return '/models?' + params.toString()
}

export class Registry {
  pending = new Map<string, { key: string; adapter?: string; expires: number }>()
  active = new Set<string>()
  constructor(
    public db: Store,
    private vault: Vault,
    public change: () => void,
  ) {
    mkdirSync(join(db.root, 'vault'), { recursive: true })
  }
  file(ref: string) {
    if (!/^[\da-f-]{36}$/.test(ref)) throw Error('Invalid vault reference')
    return join(this.db.root, 'vault', ref)
  }
  async secret(p: Provider) {
    if (!p.ref) return ''
    try {
      const v = JSON.parse(await this.vault.open(readFileSync(this.file(p.ref))))
      if (
        v.base !== p.base ||
        v.pid !== p.id ||
        v.adapter !== p.adapter ||
        typeof v.key !== 'string' ||
        !v.key
      )
        throw Error('Invalid vault record')
      return v.key as string
    } catch {
      throw new HTTPFailure(
        'Credential unavailable',
        undefined,
        undefined,
        'Reconnect with your API key in Providers',
      )
    }
  }
  stage(text: string) {
    this.pending.clear()
    return parseImport(text).map((x) => {
      const ref = uid()
      this.pending.set(ref, { ...x, expires: Date.now() + 600000 })
      return { ref, mask: mask(x.key), adapter: x.adapter || '' }
    })
  }
  async register_provider(
    adapter: string,
    base: string,
    key: string,
    name: string,
    ref?: string,
    declaredFree = false,
  ) {
    const item = ref ? this.pending.get(ref) : null
    if (ref && (!item || item.expires < Date.now())) throw Error('Import expired. Reopen your file.')
    if (item) key = item.key
    base = verify_gateway(adapter, base)
    key = key.trim()
    if (adapter === 'OpenRouter') key = key.replace(/^Sk-or-v1-/, 'sk-or-v1-')
    if (!adapters[adapter].local && !key && adapter !== 'Custom gateway')
      throw Error('An API key is required.')
    if (key && /[\s\x00-\x1f]/.test(key)) throw Error('Check the key for whitespace.')
    const id = uid(),
      p: Provider = {
        id,
        adapter,
        base,
        name: name.trim() || adapter,
        ...(declaredFree ? { declaredFree: true } : {}),
      }
    if (key) {
      p.ref = uid()
      p.mask = mask(key)
      writeFileSync(this.file(p.ref), await this.vault.seal(JSON.stringify({ pid: id, base, adapter, key })))
    }
    if (ref) this.pending.delete(ref)
    this.db.put('providers', id, p)
    this.db.log(`Registered ${p.name} · ${p.mask || 'no key'}`)
    this.change()
    await this.refresh(id)
  }
  remove(id: string) {
    if (this.active.has(id)) throw Error('Wait for discovery to finish.')
    const p: Provider = this.db.get('providers', id)
    if (p?.ref) rmSync(this.file(p.ref), { force: true })
    this.db.run('DELETE FROM providers WHERE id=?', id)
    this.db.run("DELETE FROM routes WHERE json_extract(json,'$.pid')=?", id)
    this.db.log(`Disconnected ${p.name}`)
  }
  // Rotate the local record without changing its identity, history or remote API key.
  async rebind(id: string, adapter: string, base: string) {
    const old: Provider = this.db.get('providers', id)
    if (!old?.ref || this.active.has(id)) throw Error('Unavailable credential')
    base = verify_gateway(adapter, base)
    const sameOrigin = new URL(old.base).origin === new URL(base).origin
    if (!sameOrigin || (old.adapter !== adapter && old.adapter !== 'Custom gateway'))
      throw Error('Credential destination mismatch')
    const key = await this.secret(old)
    const next: Provider = {
      ...old,
      adapter,
      base,
      ref: uid(),
      mask: mask(key),
      name: old.adapter === 'Custom gateway' ? adapter : old.name,
    }
    const file = this.file(next.ref!)
    writeFileSync(file, await this.vault.seal(JSON.stringify({ pid: id, adapter, base, key })), {
      flag: 'wx',
    })
    try {
      if ((await this.secret(next)) !== key) throw Error('Vault verification failed')
      this.db.db.exec('BEGIN IMMEDIATE')
      try {
        if (this.db.get('providers', id)?.ref !== old.ref) throw Error('Connection changed during rebuild.')
        this.db.run('DELETE FROM providers WHERE id=?', id)
        this.db.put('providers', id, next)
        this.db.db.exec('COMMIT')
      } catch (e) {
        this.db.db.exec('ROLLBACK')
        throw e
      }
    } catch (e) {
      rmSync(file, { force: true })
      throw e
    }
    rmSync(this.file(old.ref), { force: true })
  }
  async request(p: Provider, path: string, init: RequestInit = {}) {
    try {
      verify_gateway(p.adapter, p.base)
      if (!path.startsWith('/') || path.includes('..')) throw Error('Invalid API path')
    } catch {
      throw new HTTPFailure('Invalid configuration', undefined, undefined, 'Check the API base URL')
    }
    const key = await this.secret(p),
      headers = new Headers(init.headers),
      auth = p.adapter === 'Gemini' && path.startsWith('/openai/') ? undefined : adapters[p.adapter].auth
    if (key) headers.set(auth || 'Authorization', auth ? key : `Bearer ${key}`)
    if (p.adapter === 'Anthropic') headers.set('anthropic-version', '2023-06-01')
    if (typeof init.body === 'string') headers.set('Content-Type', 'application/json')
    let res: Response
    const signal = init.signal || AbortSignal.timeout(25000)
    try {
      res = await fetch(p.base + path, {
        ...init,
        headers,
        redirect: 'manual',
        signal,
      })
    } catch (e) {
      if (init.signal?.aborted && init.signal.reason?.name !== 'TimeoutError') throw e
      throw connectionFailure(e, signal)
    }
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel()
      throw new HTTPFailure('API redirected the request', undefined, res.status, 'Check the API base URL')
    }
    const quota = [
      'x-ratelimit-remaining-requests',
      'x-ratelimit-remaining-tokens',
      'x-ratelimit-reset-requests',
      'anthropic-ratelimit-requests-remaining',
      'anthropic-ratelimit-requests-reset',
    ]
      .map((k) => (res.headers.has(k) ? `${k}: ${res.headers.get(k)}` : ''))
      .filter(Boolean)
    if (quota.length) {
      p.quota = quota.join(' · ')
      const current = this.db.get('providers', p.id)
      if (current) this.db.put('providers', p.id, { ...current, quota: p.quota })
    }
    return checked(res)
  }
  async validate_credentials(p: Provider) {
    if (p.adapter === claudeName)
      return [
        {
          ...describe(p, { id: 'web-session', name: claudeName })!,
          free: true,
          tools: true,
          input: ['text'],
          output: ['text'],
          source: 'https://claude.ai/',
          note: 'User-declared Free account. Website selects the model. Experimental visible composer bridge; usage and quota are not verified.',
        },
      ]
    if (p.adapter === 'Windows Speech') {
      p.voices = await listVoices()
      if (!p.voices?.length) throw Error('No installed voices.')
      return [describe(p, { id: 'System.Speech', name: 'Windows Speech' })!]
    }
    if (p.adapter === accountName)
      return (await accountModels()).map((m: any) => describe(p, m)).filter(Boolean) as Route[]
    if (p.adapter === 'OpenRouter') await this.request(p, '/key')
    return this.fetch_models(p)
  }
  async fetch_models(p: Provider) {
    const rows: any[] = [],
      a = p.adapter
    verify_gateway(a, p.base)
    if (a === 'Puter') {
      const res = await checked(
        await fetch('https://api.puter.com/puterai/chat/models/details', {
          redirect: 'error',
          signal: AbortSignal.timeout(20000),
        }),
      )
      const info: any = await res.json()
      return (info.models ?? info.data ?? info).map((x: any) => describe(p, x)).filter(Boolean) as Route[]
    }
    if (a === 'Stable Diffusion WebUI') {
      const list: any = await (await this.request(p, '/sd-models')).json()
      const ups: any = await (await this.request(p, '/upscalers')).json()
      p.upscalers = ups.map((x: any) => x.name).filter((x: string) => x && x !== 'None')
      return list
        .map((x: any) => describe(p, { id: encodeURIComponent(x.title), name: x.title }))
        .filter(Boolean) as Route[]
    }
    if (a === 'Cloudflare Workers AI') {
      const key = await this.secret(p),
        account = p.base.match(/accounts\/([^/]+)/)?.[1]
      if (!account) throw Error('Cloudflare account ID missing from the base URL.')
      const found: Route[] = []
      for (let page = 1; ; page++) {
        if (page > 500) throw new HTTPFailure('Incomplete model list')
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${account}/ai/models/search?task=Text%20Generation&per_page=100&page=${page}`,
          {
            headers: { authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(25000),
            redirect: 'error',
          },
        )
        await checked(res)
        const info: any = await res.json()
        for (const m of info.result ?? []) {
          const r = describe(p, { ...m, id: m.name, name: m.name })
          if (r) found.push(r)
        }
        if (page >= (info.result_info?.total_pages ?? 1)) break
      }
      const extra = await catalogFor(a)
      return found.map((r) => enrich(r, extra?.[r.model], a))
    }
    if (a === 'Cohere') {
      const key = await this.secret(p),
        found: any[] = []
      let token = ''
      const pages = new Set<string>()
      while (true) {
        if (pages.has(token) || pages.size >= 500) throw new HTTPFailure('Incomplete model list')
        pages.add(token)
        const url = `https://api.cohere.com/v1/models?page_size=1000&endpoint=chat${token ? '&page_token=' + encodeURIComponent(token) : ''}`
        const res = await fetch(url, {
          headers: { authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(25000),
          redirect: 'error',
        })
        await checked(res)
        const info: any = await res.json()
        found.push(...(info.models ?? []))
        token = info.next_page_token ?? ''
        if (!token) break
      }
      const extra = await catalogFor(a)
      return found
        .filter((x) => !x.is_deprecated)
        .map((x) => describe(p, x))
        .filter((x): x is Route => !!x)
        .map((r) => enrich(r, extra?.[r.model], a))
    }
    let path = a === 'Gemini' ? '/models?pageSize=1000' : a === 'Anthropic' ? '/models?limit=100' : '/models'
    const pages = new Set<string>()
    while (path) {
      if (pages.has(path) || pages.size >= 500) throw new HTTPFailure('Incomplete model list')
      pages.add(path)
      const response = await this.request(p, path)
      const info: any = await response.json()
      const list = Array.isArray(info)
        ? info
        : (info.data?.models ?? info.data ?? info.models ?? info.results)
      if (!Array.isArray(list)) throw Error('Invalid model list. Check the API base URL.')
      for (const item of list) {
        if (typeof item === 'string') rows.push({ id: item })
        else if (item && typeof item === 'object') rows.push(item)
      }
      path = nextModelPage(p, path, response.headers, info, list)
    }
    if (a === 'ElevenLabs') {
      const v: any = await this.request(p, '/voices')
        .then((r) => r.json())
        .catch(() => ({}))
      p.voices = v.voices?.map((x: any) => ({ name: x.name, id: x.voice_id, preview: x.preview_url }))
      if (p.music)
        for (const id of ['music_v1', 'music_v2', 'music_v2_5'])
          if (!rows.some((x) => x.model_id === id)) rows.push({ model_id: id, manual: true })
    }
    if (a === 'Cerebras') {
      const details: any = await fetch('https://api.cerebras.ai/public/v1/models', {
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
      for (const r of rows) {
        const m = details?.data?.find((x: any) => x.id === r.id)
        if (m) {
          r.architecture ??= m.architecture
          r.capabilities ??= m.capabilities
          r.limits ??= m.limits
        }
      }
    }
    const extra = await catalogFor(a)
    const unique = new Map<string, Route>()
    for (const x of rows) {
      const route = describe(p, x)
      if (route && !unique.has(route.id)) unique.set(route.id, enrich(route, extra?.[route.model], a))
    }
    if (rows.length && !unique.size) throw new HTTPFailure('No valid model IDs in catalog')
    return [...unique.values()]
  }
  update_registry(p: Provider, rows: Route[]) {
    const old = this.db.list('routes').filter((r: Route) => r.pid === p.id) as Route[],
      ids = new Set(rows.map((x) => x.id)),
      known = new Map(old.map((r) => [r.id, r]))
    const missing = old.filter((x) => !ids.has(x.id))
    this.db.db.exec('BEGIN')
    try {
      for (const r of missing) this.db.put('routes', r.id, { ...r, missing: true })
      for (const r of rows) {
        const previous = known.get(r.id)
        if (previous?.key.startsWith('canonical:') && !r.key.startsWith('canonical:')) r.key = previous.key
        this.db.put('routes', r.id, r)
      }
      p.last = Date.now()
      delete p.error
      delete p.retry
      this.db.put('providers', p.id, p)
      this.db.log(
        `${p.name} · ${ids.size} models · ${rows.filter((x) => !known.has(x.id)).length} new · ${missing.length} no longer listed`,
      )
      this.db.db.exec('COMMIT')
    } catch (e) {
      this.db.db.exec('ROLLBACK')
      throw e
    }
  }
  async refresh(id: string) {
    const p: Provider = this.db.get('providers', id)
    if (!p || this.active.has(id) || p.retry! > Date.now()) return
    this.active.add(id)
    this.db.log(`Discovering ${p.name} · ${new URL(p.base).host}`)
    this.change()
    try {
      this.update_registry(p, await this.validate_credentials(p))
    } catch (e) {
      p.error =
        e instanceof HTTPFailure ||
        ([accountName, 'Windows Speech'].includes(p.adapter) && e instanceof Error)
          ? e.message
          : 'Unable to list models. Verify API base, vault access and model-list permissions.'
      p.retry = e instanceof HTTPFailure ? e.until : undefined
      this.db.log(`${p.name} · ${p.error}`)
      this.db.put('providers', id, p)
    } finally {
      this.active.delete(id)
      this.change()
    }
  }
  async connectAccount() {
    const p = { id: 'chatgpt-account', name: accountName, adapter: accountName, base: 'opencode://openai' }
    this.db.put('providers', p.id, p)
    await this.refresh(p.id)
  }
  async connectClaude() {
    const p = { id: 'claude-web', name: claudeName, adapter: claudeName, base: 'https://claude.ai' }
    this.update_registry(p, await this.validate_credentials(p))
    const r = this.db.routes().find((r) => r.pid === p.id)!
    this.db.save({ selections: { ...this.db.settings.selections, Chat: { key: r.key, pin: r.id } } })
  }
  async connectSpeech() {
    const p = {
      id: 'windows-speech',
      name: 'Windows Speech',
      adapter: 'Windows Speech',
      base: 'local://speech',
    }
    this.db.put('providers', p.id, p)
    await this.refresh(p.id)
  }
  select(key: string, pin: string, kind: Kind) {
    const { settings } = this.db
    if (settings.policy === 'Manual' && !pin)
      throw Error('Manual routing requires a specific provider. Open the model selector.')
    const same = this.db.routes().filter((r) => r.key === key && r.kind === kind)
    const candidates = rank(same, settings, this.db.stats(), pin)
    if (!candidates.length)
      throw Error('No eligible route. Check free-only routing, provider availability and retry times.')
    return candidates
  }
}
