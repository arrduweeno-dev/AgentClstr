export type ToolPart = {
  type: 'tool'
  id: string
  name: string
  executed?: boolean
  state: any
  time?: any
}
export type Segment =
  { type: 'user' | 'assistant' | 'compaction'; msg: any } | { type: 'tools'; tools: ToolPart[]; key: string }

const names: Record<string, string> = {
  read: 'Read',
  glob: 'Glob',
  grep: 'Grep',
  edit: 'Edit',
  write: 'Write',
  patch: 'Patch',
  shell: 'Shell',
  bash: 'Shell',
  webfetch: 'Webfetch',
  websearch: 'Websearch',
  skill: 'Skill',
  subagent: 'Subagent',
  task: 'Subagent',
  execute: 'Execute',
  question: 'Question',
  generate_image: 'Generate image',
  todowrite: 'Todo',
  todoread: 'Todo',
  list_mcp_resources: 'MCP resources',
  read_mcp_resource: 'MCP resource',
  opencode_session_rename: 'Rename session',
  opencode_session_move: 'Move session',
}
export const toolLabel = (name: string) =>
  names[name] || name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
const text = (v: any, max = 240) => {
  const s = String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}
const lines = (s: any) => (typeof s === 'string' && s ? s.replace(/\n$/, '').split('\n').length : 0)
function diffCounts(part: ToolPart) {
  const input = part.state?.input ?? {}
  if (part.name === 'write' && typeof input.content === 'string') return { add: lines(input.content), del: 0 }
  if (part.name === 'edit') return { add: lines(input.newString), del: lines(input.oldString) }
  if (part.name === 'patch' && typeof input.patchText === 'string') {
    let add = 0,
      del = 0
    for (const line of input.patchText.split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) add++
      else if (line.startsWith('-') && !line.startsWith('---')) del++
    }
    return { add, del }
  }
  return { add: 0, del: 0 }
}
function fileStatus(part: ToolPart): string {
  const metadata = part.state?.metadata ?? {}
  const status = String(metadata.status ?? metadata.fileStatus ?? '').toLowerCase()
  if (status === 'added' || status === 'created') return 'Created'
  if (status === 'deleted') return 'Deleted'
  const input = part.state?.input ?? {}
  if (part.name === 'patch' && typeof input.patchText === 'string') {
    if (input.patchText.includes('*** Delete File')) return 'Deleted'
    if (input.patchText.includes('*** Add File')) return 'Created'
  }
  if (part.name === 'write' && metadata.created === true) return 'Created'
  const { add, del } = diffCounts(part)
  if (add || del) return [add ? `+${add}` : '', del ? `−${del}` : ''].filter(Boolean).join(' ')
  return part.state?.status === 'error' ? 'Failed' : ''
}
export function toolOutput(part: ToolPart) {
  const content = part.state?.content
  if (Array.isArray(content))
    return content
      .map((c: any) => (typeof c?.text === 'string' ? c.text : c?.data ? '[file content]' : ''))
      .filter(Boolean)
      .join('\n')
      .slice(0, 8000)
  const error = part.state?.error
  return error ? String(error.message || JSON.stringify(error)).slice(0, 8000) : ''
}
export function toolSummary(part: ToolPart): {
  label: string
  detail: string
  path?: string
  status: string
} {
  const input = part.state?.input ?? {}
  const status = part.state?.status === 'error' ? 'Failed' : fileStatus(part)
  let path =
    typeof input.path === 'string'
      ? input.path
      : typeof input.filePath === 'string'
        ? input.filePath
        : undefined
  if (!path && part.name === 'patch' && typeof input.patchText === 'string')
    path = input.patchText.match(/\*\*\* (?:Add|Update|Delete) File: (.+)/)?.[1]?.trim()
  let detail = ''
  switch (part.name) {
    case 'shell':
    case 'bash':
      detail = text(input.command, 400)
      break
    case 'grep':
      detail = text(input.pattern, 240)
      break
    case 'glob':
      detail = text(input.pattern, 240)
      break
    case 'read':
      detail = text(path, 240)
      break
    case 'websearch':
      detail = text(input.query, 240)
      break
    case 'webfetch':
      detail = text(input.url, 240)
      break
    case 'skill':
      detail = text(input.id, 120)
      break
    case 'subagent':
    case 'task':
      detail = text(input.description || input.agent || input.subagent_type, 200)
      break
    case 'question':
      detail = text(
        Array.isArray(input.questions)
          ? input.questions.map((q: any) => q.header || q.question).join(' · ')
          : input.question,
        240,
      )
      break
    case 'generate_image':
      detail = text(input.prompt, 240)
      break
    case 'execute':
      detail = text(input.code, 300)
      break
    default:
      if (part.name === 'patch') detail = text(path, 240)
      else if (path) detail = text(path, 240)
      else detail = text(input.description || input.query || input.url || '', 240)
  }
  return { label: toolLabel(part.name), detail, path, status }
}
export function segmentMessages(messages: any[]): Segment[] {
  const out: Segment[] = []
  let pending: ToolPart[] = []
  const flush = () => {
    if (pending.length) out.push({ type: 'tools', tools: pending, key: 'tools-' + pending[0].id })
    pending = []
  }
  for (const msg of messages) {
    if (msg.type !== 'assistant') {
      flush()
      out.push({ type: msg.type === 'compaction' ? 'compaction' : 'user', msg })
      continue
    }
    const tools = (msg.content ?? []).filter((c: any) => c.type === 'tool') as ToolPart[]
    const textPart = (msg.content ?? []).some((c: any) => c.type === 'text' && String(c.text || '').trim())
    if (tools.length && !textPart) {
      pending.push(...tools)
      continue
    }
    if (tools.length) pending.push(...tools)
    flush()
    out.push({ type: 'assistant', msg })
  }
  flush()
  return out
}
export function fileBadge(path: string) {
  const ext = path.split('.').pop()?.toLowerCase() || ''
  const map: Record<string, [string, string]> = {
    js: ['JS', '#e8c832'],
    ts: ['TS', '#4d9de0'],
    tsx: ['TS', '#4d9de0'],
    jsx: ['JS', '#e8c832'],
    json: ['{}', '#a8a29e'],
    md: ['MD', '#60a5fa'],
    py: ['PY', '#4ade80'],
    rs: ['RS', '#f59e0b'],
    html: ['<>', '#f97316'],
    css: ['#', '#818cf8'],
    png: ['IMG', '#38bdf8'],
    jpg: ['IMG', '#38bdf8'],
    txt: ['TXT', '#a8a29e'],
    toml: ['TOML', '#a8a29e'],
    yml: ['YML', '#a8a29e'],
    yaml: ['YML', '#a8a29e'],
  }
  return map[ext] || ['TXT', '#78716c']
}
