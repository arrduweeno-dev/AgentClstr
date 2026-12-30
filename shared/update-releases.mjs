// Run manually with Node to update the offline metadata snapshot.
import { writeFileSync } from 'node:fs'
const res = await fetch('https://models.dev/api.json', { redirect: 'error' })
if (!res.ok) throw Error(`Catalog HTTP ${res.status}`)
const data = await res.json()
const dates = new Map()
for (const source of [
  'openai',
  'anthropic',
  'google',
  'xai',
  'deepseek',
  'moonshotai',
  'minimax',
  'zai',
  'mistral',
  'alibaba',
  'cohere',
  'openrouter',
]) {
  for (const x of Object.values(data[source]?.models ?? {})) {
    const id = x.id
      .toLowerCase()
      .split('/')
      .pop()
      .replace(/:free$/, '')
    if (
      !/^[\w.-]+$/.test(id) ||
      !/^\d{4}-\d\d-\d\d$/.test(x.release_date) ||
      Date.parse(x.release_date) > Date.now()
    )
      continue
    if (!dates.has(id)) dates.set(id, x.release_date)
  }
}
if (dates.size < 100) throw Error('Incomplete catalog')
writeFileSync(
  new URL('./releases.json', import.meta.url),
  JSON.stringify(Object.fromEntries([...dates].sort()), null, 2) + '\n',
)
console.log(dates.size, 'release dates')
