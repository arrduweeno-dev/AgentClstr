import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import extra from '../shared/providers.json' with { type: 'json' }
import { adapters } from '../shared/core'
import { Registry, parseImport, verify_gateway } from '../desktop/providers'
import { Store } from '../desktop/store'

function fixture() {
  const db = new Store(mkdtempSync(join(tmpdir(), 'agentclstr-catalog-')))
  const reg = new Registry(
    db,
    { seal: async (s) => Buffer.from(s), open: async (b) => b.toString() },
    () => {},
  )
  const p = { id: 'mock', adapter: 'Custom gateway', name: 'Test', base: 'https://example.org/v1' }
  return { db, reg, p }
}

test('new adapters bind unique HTTPS destinations and recognize explicit key imports', () => {
  const hosts = new Set<string>()
  for (const [name, config] of Object.entries(extra)) {
    assert.equal(verify_gateway(name), config.base)
    assert.equal(new URL(config.base).protocol, 'https:')
    assert.equal(new URL(config.docs).protocol, 'https:')
    assert.throws(() => verify_gateway(name, 'https://example.org/v1'))
    hosts.add(new URL(config.base).hostname)
    assert.equal(parseImport(config.catalog + '_API_KEY=dummy')[0].adapter, name)
    assert.equal(parseImport(JSON.stringify({ [name]: 'dummy' }))[0].adapter, name)
    assert.equal(adapters[name].catalog, config.catalog)
  }
  assert.ok(hosts.size >= 80)
})

test('all new presets discover multi-page catalogs and retain exact identifiers', async (t) => {
  const { db, reg, p } = fixture()
  t.after(() => db.db.close())
  const paths: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === 'https://models.dev/api.json') return Response.json({})
    assert.equal(init.redirect, 'manual')
    assert.equal(new Headers(init.headers).has('Authorization'), false)
    paths.push(url)
    return url.endsWith('/models')
      ? Response.json({ data: [{ id: 'models/special' }, 'alpha'], next_cursor: 'a&b' })
      : Response.json({ models: ['alpha', { id: 'omega' }] })
  })
  for (const [adapter, { base }] of Object.entries(extra)) {
    const routes = await reg.fetch_models({ ...p, adapter, base })
    assert.deepEqual(paths.splice(0), [base + '/models', base + '/models?cursor=a%26b'])
    assert.deepEqual(
      routes.map((r) => r.model),
      ['models/special', 'alpha', 'omega'],
    )
  }
})

test('long catalogs continue past 50 pages and incomplete refreshes preserve previous routes', async (t) => {
  const { db, reg, p } = fixture()
  t.after(() => db.db.close())
  db.put('providers', p.id, p)
  let mode = 'valid'
  reg.request = async (_, path) => {
    if (mode === 'loop') return Response.json({ data: ['partial'], next_cursor: 'same' })
    if (mode === 'external')
      return Response.json({ data: ['partial'], next: 'https://example.net/v1/models?page=2' })
    const page = Number(new URL(p.base + path).searchParams.get('page') || 1)
    return Response.json({ data: ['model-' + page], pagination: { page, total_pages: 55 } })
  }
  await reg.refresh(p.id)
  assert.equal(db.routes().length, 55)
  for (mode of ['loop', 'external']) {
    await reg.refresh(p.id)
    assert.match(db.providers()[0].error!, /Incomplete|Invalid/)
    assert.equal(db.routes().filter((r) => !r.missing).length, 55)
  }
})

test('same-endpoint Link headers, page tokens and after cursors are followed', async (t) => {
  const { db, reg, p } = fixture()
  t.after(() => db.db.close())
  const pages = new Map([
    [
      '/models',
      Response.json(
        { data: ['a'] },
        { headers: { Link: '<https://example.org/v1/models?page=2>; rel="next"' } },
      ),
    ],
    ['/models?page=2', Response.json({ results: ['b'], next_page_token: 'ab/12' })],
    ['/models?page=2&page_token=ab%2F12', Response.json({ data: [{ id: 'c' }], has_more: true })],
    ['/models?page=2&page_token=ab%2F12&after=c', Response.json(['d'])],
  ])
  reg.request = async (_, path) => pages.get(path)!
  assert.deepEqual(
    (await reg.fetch_models(p)).map((r) => r.model),
    ['a', 'b', 'c', 'd'],
  )
})
