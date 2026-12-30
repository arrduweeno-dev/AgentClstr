import type { Route } from './core'

// A display identity is not a wire ID. Preserve the latter for transport, timings and pins.
const familyNames: Record<string, string> = {
  deepseek: 'DeepSeek',
  gpt: 'GPT',
  claude: 'Claude',
  gemini: 'Gemini',
  gemma: 'Gemma',
  qwen: 'Qwen',
  llama: 'Llama',
  grok: 'Grok',
  mistral: 'Mistral',
  ministral: 'Ministral',
  mixtral: 'Mixtral',
  glm: 'GLM',
  kimi: 'Kimi',
  minimax: 'MiniMax',
  nemotron: 'Nemotron',
  phi: 'Phi',
  command: 'Command',
  codestral: 'Codestral',
  devstral: 'Devstral',
  oss: 'OSS',
  ernie: 'ERNIE',
  whisper: 'Whisper',
  flux: 'FLUX',
  imagen: 'Imagen',
  sora: 'Sora',
  veo: 'Veo',
  step: 'Step',
  nova: 'Nova',
  granite: 'Granite',
  yi: 'Yi',
  olmo: 'OLMo',
  ling: 'Ling',
  seedance: 'Seedance',
}
const brands = new RegExp(`^(${Object.keys(familyNames).join('|')})(?=$|[\\s._-]|v?\\d)`, 'i')
const namespace =
  /^(?:@cf|community\/[^/]+|models|paid|free|openai|anthropic|deepseek-ai|deepseek|google|meta-llama|meta|mistralai|x-ai|xai|nvidia|qwen|alibaba|cohere|moonshotai|z-ai|zhipuai|minimax|amazon|microsoft)\//i
const pretty = (s: string) =>
  familyNames[s] ?? (/^(?:v?\d|k\d|o\d|r\d)/.test(s) ? s : s[0]?.toUpperCase() + s.slice(1))

export function modelIdentity(route: Route) {
  const { model, kind } = route
  if (kind !== 'Chat' || model === 'web-session') return route
  let id = model.toLowerCase().normalize('NFKC').trim()
  if (route.pid && route.source === 'https://api.puter.com/puterai/chat/models/details')
    id = id.replace(/^[\w-]+:(?=[^/]+\/)/, '')
  id = id.replace(/^or-(?=deepseek|gpt|claude|gemini|qwen)/, '')
  while (namespace.test(id)) id = id.replace(namespace, '')
  // Don't turn a private fine-tune or an unrelated gateway's "auto" into another model.
  if (id.includes('/') && brands.test(id.split('/').at(-1)!)) {
    const [owner, ...parts] = id.split('/')
    if (parts.length === 1 && parts[0].startsWith(owner + '-')) id = parts[0]
  }
  id = id
    .replace(/:(free|paid|nitro|tee|batch|exacto|floor|online|fast|ultrafast|flex|priority)$/i, '')
    .replace(/^(deepseek-v4[.-]1-flash(?:-\d{4})?)-(?:fast|ultrafast|spot)$/, '$1')
    .replace(/(?:^|[\s:._-]+)\(?free\)?(?=$|[\s:._-])/gi, ' ')
    .replace(/[\s_-]+/g, ' ')
    .trim()
  if (
    !id ||
    id.includes('/') ||
    /^(auto|default|latest|free|small|medium|large|test|chat|router|custom)( |$)/.test(id)
  )
    return route
  const family = brands.exec(id)?.[1]
  if (!family && !/\d/.test(id)) return route
  if (family) id = family + ' ' + id.slice(family.length).trim()
  if (id === 'deepseek flash' && /^deepseek[ -]v4\.1[ -]flash$/i.test(route.name)) id = 'deepseek v4.1 flash'
  // Fold version punctuation only for a one-digit minor; leave 1017, 1214 and full dates intact.
  id = id
    .replace(/^([a-z]+) (v?\d{1,2}) (\d)(?= |$)/, '$1 $2.$3')
    .replace(/^claude (opus|sonnet|haiku|fable|mythos) (\d) (\d)(?= |$)/, 'claude $1 $2.$3')
    .replace(/^deepseek (v?)4\.1(?= |$)/, 'deepseek v4.1')
    .replace(/^deepseek v4\.1(?=$| \d{4}(?: |$))/, 'deepseek v4.1 flash')
    .replace(/^gpt ([0-9]+)o\b/, 'gpt $1o')
    .replace(/\s+/g, ' ')
    .trim()
  if (!id) return route
  // A display name can contain a build that a short service alias omits.
  const build = route.name.match(
    /(?:^|[^\d])((?:20\d\d[-.]\d\d[-.]\d\d)|(?:20\d{6})|(?:0[1-9]|1[012])(?:0[1-9]|[12]\d|3[01]))(?:$|[^\d])/,
  )
  if (build && !id.replace(/[. ]/g, '').includes(build[1].replace(/[.-]/g, '')))
    id += ' ' + build[1].replace(/[.-]/g, ' ')
  const key = `alias:${kind}:${id}`
  const name = id
    .split(' ')
    .map(pretty)
    .join(' ')
    .replace(/^GPT (?=\d)/, 'GPT-')
  return {
    ...route,
    key,
    name,
    family: family ? familyNames[family] : route.family,
    originalName: route.originalName || route.name,
  }
}
