import { brandPaths } from './brand-paths'
import type { Provider, Route } from '../shared/core'

function lum(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
}

const family: [RegExp, string][] = [
  [/claude|anthropic/, 'anthropic'],
  [/gpt-|chatgpt|codex|dall-?e|whisper|sora|o1-|o3|o4-mini/, 'openai'],
  [/gemini|imagen|veo-|palm|bison/, 'googlegemini'],
  [/gemma/, 'google'],
  [/deepseek/, 'deepseek'],
  [/grok/, 'x'],
  [/llama|meta-llama|\bcodellama\b/, 'meta'],
  [/mistral|ministral|mixtral|codestral|devstral|magistral/, 'mistralai'],
  [/qwen|qwq|tongyi/, 'qwen'],
  [/\bcommand-[ar]|cohere/, 'cohere'],
  [/flux|black.forest/, 'flux'],
  [/stable-diffusion|\bsd3\b|\bsdxl\b|\bsd1\.\d|\bkandinsky\b/, 'stabilityai'],
  [/phi-\d|microsoft/, 'microsoft'],
  [/kimi|moonshot/, 'moonshotai'],
  [/minimax|abab/, 'minimax'],
  [/sonar|perplexity/, 'perplexity'],
  [/nemotron|nvidia/, 'nvidia'],
  [/eleven|scribe/, 'elevenlabs'],
]
const adapterBrand: Record<string, string> = {
  Anthropic: 'anthropic',
  OpenAI: 'openai',
  Gemini: 'googlegemini',
  DeepSeek: 'deepseek',
  xAI: 'x',
  Qwen: 'qwen',
  Mistral: 'mistralai',
  NVIDIA: 'nvidia',
  Cohere: 'cohere',
  Cerebras: 'cerebras',
  Groq: 'groq',
  Ollama: 'ollama',
  'LM Studio': 'lmstudio',
  'Hugging Face': 'huggingface',
  OpenRouter: 'openrouter',
  'Cloudflare Workers AI': 'cloudflare',
  ElevenLabs: 'elevenlabs',
  FreeModel: 'openai',
}
const hostBrand: [string, string][] = [
  ['anthropic.com', 'anthropic'],
  ['openai.com', 'openai'],
  ['generativelanguage.googleapis.com', 'googlegemini'],
  ['deepseek.com', 'deepseek'],
  ['api.groq.com', 'groq'],
  ['api.mistral.ai', 'mistralai'],
  ['api.x.ai', 'x'],
  ['api.cohere.ai', 'cohere'],
  ['cohere.com', 'cohere'],
  ['api.cerebras.ai', 'cerebras'],
  ['integrate.api.nvidia.com', 'nvidia'],
  ['router.huggingface.co', 'huggingface'],
  ['openrouter.ai', 'openrouter'],
  ['api.cloudflare.com', 'cloudflare'],
  ['api.elevenlabs.io', 'elevenlabs'],
  ['dashscope', 'qwen'],
]
export function brandSlug(r: Pick<Route, 'model' | 'name' | 'pid'>, provider?: Provider): string {
  const key = `${r.model} ${r.name}`.toLowerCase()
  for (const [re, slug] of family) if (re.test(key)) return slug
  if (provider?.adapter && adapterBrand[provider.adapter]) return adapterBrand[provider.adapter]
  const host = (() => {
    try {
      return new URL(provider?.base || '').hostname
    } catch {
      return ''
    }
  })()
  for (const [h, slug] of hostBrand) if (host.endsWith(h)) return slug
  return ''
}
export function brandLabel(slug: string, provider?: Provider) {
  return (
    (
      {
        anthropic: 'Anthropic / Claude',
        openai: 'OpenAI',
        googlegemini: 'Google Gemini',
        google: 'Google',
        deepseek: 'DeepSeek',
        x: 'xAI',
        meta: 'Meta',
        mistralai: 'Mistral',
        qwen: 'Qwen',
        cohere: 'Cohere',
        groq: 'Groq',
        cerebras: 'Cerebras',
        nvidia: 'NVIDIA',
        huggingface: 'Hugging Face',
        ollama: 'Ollama',
        lmstudio: 'LM Studio',
        openrouter: 'OpenRouter',
        cloudflare: 'Cloudflare',
        elevenlabs: 'ElevenLabs',
        flux: 'Black Forest Labs',
        stabilityai: 'Stability AI',
        microsoft: 'Microsoft',
        moonshotai: 'Moonshot',
        minimax: 'MiniMax',
        perplexity: 'Perplexity',
      } as Record<string, string>
    )[slug] ||
    provider?.name ||
    'Model'
  )
}

export function BrandIcon({
  route,
  provider,
  size = 16,
}: {
  route: Pick<Route, 'model' | 'name' | 'pid'>
  provider?: Provider
  size?: number
}) {
  const slug = brandSlug(route, provider)
  const glyph = brandPaths[slug]
  const label = brandLabel(slug, provider)
  if (glyph) {
    const color = lum(glyph.hex) < 0.38 ? '#EDEDF2' : glyph.hex
    return (
      <svg
        className="brandicon"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        role="img"
        aria-label={label}
        data-tip={label}
        style={{ color }}
      >
        <path d={glyph.d} fill="currentColor" />
      </svg>
    )
  }
  const letter = (provider?.name || slug || route.model || '?').replace(/^The /, '').charAt(0).toUpperCase()
  return (
    <span
      className="brandmono"
      style={{ width: size, height: size, fontSize: Math.max(8, size - 6) }}
      role="img"
      aria-label={label}
      data-tip={label}
    >
      {letter}
    </span>
  )
}
