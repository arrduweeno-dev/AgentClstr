import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { modelIdentity } from '../shared/identity'
import {
  applyFreeRouting,
  classifyMedia,
  avg,
  defaults,
  type Settings,
  type Route,
  type Provider,
  type Sample,
  type Stat,
  type Job,
  type Thread,
} from '../shared/core'

export class Store {
  db: DatabaseSync
  settings: Settings
  constructor(
    public root: string,
    recoverJobs = true,
  ) {
    mkdirSync(root, { recursive: true })
    const path = join(root, 'station.sqlite')
    this.db = new DatabaseSync(path)
    try {
      if (this.db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
        throw Error('SQLite check failed')
      if (this.db.prepare('PRAGMA user_version').get()?.user_version === 0)
        this.db.exec(`
        BEGIN;
        CREATE TABLE settings (id TEXT PRIMARY KEY,json TEXT NOT NULL);
        CREATE TABLE providers (id TEXT PRIMARY KEY,json TEXT NOT NULL);
        CREATE TABLE routes (id TEXT PRIMARY KEY,json TEXT NOT NULL);
        CREATE TABLE threads (id TEXT PRIMARY KEY,json TEXT NOT NULL);
        CREATE TABLE jobs (id TEXT PRIMARY KEY,json TEXT NOT NULL);
        CREATE TABLE measurements (rid TEXT, work TEXT, start INTEGER, first INTEGER, end INTEGER, ms INTEGER, tokens INTEGER, estimated INTEGER, tps REAL, ttft REAL);
        CREATE INDEX recent ON measurements(rid,work,end DESC);
        CREATE TABLE events (rid TEXT, at INTEGER, status TEXT, until INTEGER, details TEXT);
        CREATE INDEX event_by_route ON events(rid,at DESC);
        CREATE TABLE activity (at INTEGER,line TEXT);
        PRAGMA user_version=1;
        COMMIT;`)
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;')
    } catch (e) {
      this.db.close()
      const tag = `.recovery-${Date.now()}`
      for (const ext of ['', '-wal', '-shm'])
        if (existsSync(path + ext)) copyFileSync(path + ext, path + tag + ext)
      throw Error(`Database check failed. Recovery copy in ${root}. Restore your backup before restarting.`)
    }
    const saved = this.get('settings', 'app') || {}
    delete saved.agentModel
    this.settings = {
      ...defaults,
      assets: join(root, 'outputs'),
      workspace: join(root, 'Workspace'),
      ...saved,
    }
    this.migrateSelections()
    mkdirSync(join(root, 'Workspace'), { recursive: true })
    if (recoverJobs)
      for (const j of this.jobs())
        if (['Queued', 'Running'].includes(j.state))
          this.put('jobs', j.id, {
            ...j,
            state: 'Interrupted',
            error: 'Station closed before completion. Check the provider before resubmitting.',
          })
  }
  all(sql: string, ...args: any[]): any[] {
    return this.db.prepare(sql).all(...args)
  }
  run(sql: string, ...args: any[]) {
    return this.db.prepare(sql).run(...args)
  }
  get(table: string, id: string) {
    const r = this.db.prepare(`SELECT json FROM ${table} WHERE id=?`).get(id)
    return r ? JSON.parse(String(r.json)) : undefined
  }
  put(table: string, id: string, value: any) {
    this.run(`INSERT OR REPLACE INTO ${table} VALUES(?,?)`, id, JSON.stringify(value))
  }
  list(table: string) {
    return this.all(`SELECT json FROM ${table}`).map((x) => JSON.parse(x.json))
  }
  routes(): Route[] {
    const routes: Route[] = this.list('routes')
    // Older caches include models.dev base rates on keys with separate account-tier allowances.
    for (const r of routes)
      if (
        r.referencePrice == null &&
        [
          'https://api.cerebras.ai/v1/models',
          'https://api.groq.com/openai/v1/models',
          'https://generativelanguage.googleapis.com/v1beta/models',
          'https://api.mistral.ai/v1/models',
          'https://api.cohere.ai/compatibility/v1/models',
          'https://api.z.ai/api/paas/v4/models',
        ].includes(r.source.split(' · ')[0]) &&
        r.source.includes('models.dev/')
      )
        r.referencePrice = true
    const providers = this.providers()
    const adapterOf = new Map(providers.map((p) => [p.id, p.adapter]))
    const reclassified = routes.map((r) => {
      if (r.model === 'web-session') return r
      const adapter = adapterOf.get(r.pid)
      if (adapter === 'Stable Diffusion WebUI' || adapter === 'Windows Speech') return r
      if (r.kind !== 'Chat' && r.kind !== 'Other' && r.controls?.length) return r
      const cls = classifyMedia(r.model, r.originalName || r.name, r.input, r.output)
      if (cls.kind === 'Image' || cls.kind === 'Video' || cls.kind === 'Speech' || cls.kind === 'Music' || cls.kind === 'Transcribe')
        return { ...r, kind: cls.kind, controls: r.controls?.length ? r.controls : cls.controls, input: r.input ?? cls.input, output: r.output ?? cls.output }
      if (cls.kind === 'Other') return { ...r, kind: 'Other' as const }
      return r
    })
    return applyFreeRouting(reclassified, providers).map(modelIdentity)
  }
  migrateSelections() {
    const raw: Route[] = this.list('routes')
    const keys = new Map(raw.map((r) => [r.key, modelIdentity(r).key]))
    for (const choice of Object.values(this.settings.selections)) {
      const pinned = raw.find((r) => r.id === choice.pin)
      choice.key = pinned ? modelIdentity(pinned).key : (keys.get(choice.key) ?? choice.key)
    }
    this.settings.favorites = [...new Set(this.settings.favorites.map((k) => keys.get(k) ?? k))]
  }
  providers(): Provider[] {
    return this.list('providers')
  }
  jobs(): Job[] {
    return this.list('jobs').sort((a, b) => b.at - a.at)
  }
  threads(): Thread[] {
    return this.list('threads').sort((a, b) => b.updated - a.updated)
  }
  save(s: Partial<Settings>) {
    this.settings = { ...this.settings, ...s }
    this.put('settings', 'app', this.settings)
  }
  log(line: string) {
    this.run('INSERT INTO activity VALUES(?,?)', Date.now(), line)
  }
  event(id: string, status: string, until?: number, details?: string) {
    this.run('INSERT INTO events VALUES(?,?,?,?,?)', id, Date.now(), status, until ?? null, details ?? null)
  }
  record(id: string, s: Sample) {
    this.run(
      'INSERT INTO measurements VALUES(?,?,?,?,?,?,?,?,?,?)',
      id,
      s.work,
      s.start,
      s.first ?? null,
      s.end,
      s.ms,
      s.tokens ?? null,
      Number(s.estimated),
      s.tps ?? null,
      s.ttft ?? null,
    )
    this.event(id, 'Ready')
  }
  reports() {
    return this.all(`SELECT rid,work,avg(ms) avg,count(*) count FROM
    (SELECT *,row_number() OVER (PARTITION BY rid,work ORDER BY end DESC,rowid DESC) n FROM measurements WHERE work!='Chat')
    WHERE n<=5 GROUP BY rid,work ORDER BY max(end) DESC`)
  }
  stats(): Record<string, Stat> {
    const map: Record<string, Stat> = {}
    for (const x of this.all(`SELECT rid,at used,status,until,details,count(*) OVER w count,
      sum(status='Ready') OVER w success,max(CASE WHEN status='Ready' THEN at END) OVER w last,
      row_number() OVER (PARTITION BY rid ORDER BY rowid DESC) n FROM events WINDOW w AS (PARTITION BY rid)`)) {
      if (x.n === 1) map[x.rid] = { ...x, samples: [] }
    }
    for (const x of this
      .all(`SELECT * FROM (SELECT *,row_number() OVER (PARTITION BY rid ORDER BY end DESC,rowid DESC) n
      FROM measurements WHERE tps IS NOT NULL AND work='Chat') WHERE n<=5 ORDER BY n`))
      map[x.rid]?.samples.push(x)
    const ttfts = this.all(`SELECT rid,avg(ttft) latency,count(*) n FROM
      (SELECT rid,ttft,row_number() OVER (PARTITION BY rid ORDER BY end DESC,rowid DESC) n
       FROM measurements WHERE ttft IS NOT NULL AND work='Chat')
      WHERE n<=5 GROUP BY rid`)
    for (const row of ttfts)
      if (map[row.rid]) {
        map[row.rid].latency = row.latency
        map[row.rid].latencyCount = row.n
      }
    for (const x of Object.values(map)) {
      x.speed = avg(x.samples.map((s) => s.tps!))
    }
    return map
  }
}
