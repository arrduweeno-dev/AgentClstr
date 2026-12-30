import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { measure, type Job, type Kind, type Route, type Provider } from '../shared/core'
import { Registry, HTTPFailure, uid, checked } from './providers'
import { speak } from './speech'

export type Attachment = { id: string; name: string; mime: string; bytes: Buffer }
type Options = Record<string, any>
const flags = ['reference', 'mask', 'audio']
export function workload(r: Route, o: Options) {
  return [
    r.kind,
    o.upscale ? 'upscale' : o.remix ? 'remix' : o.mask ? 'mask' : o.reference ? 'reference' : 'prompt',
    o.size || o.videoSize || o.diffuse,
    o.resolution,
    o.ratio,
    o.upscale,
    o.steps,
    o.seconds || o.duration ? `${o.seconds || o.duration}s` : '',
    o.batch ? `×${o.batch}` : '',
    o.length,
  ]
    .filter(Boolean)
    .join(' · ')
}
function blob(f: Attachment) {
  return new Blob([new Uint8Array(f.bytes)], { type: f.mime })
}
function form(data: Options) {
  const b = new FormData()
  for (const [k, v] of Object.entries(data))
    if (v != null && v !== '') {
      if (v.bytes) b.set(k, blob(v), v.name)
      else b.set(k, String(v))
    }
  return b
}
function uri(f: Attachment) {
  return `data:${f.mime};base64,${f.bytes.toString('base64')}`
}
export class Queue {
  jobs = new Map<string, { c: AbortController; files: Record<string, Attachment> }>()
  active = false
  constructor(
    public reg: Registry,
    public change: () => void,
  ) {}
  add(
    key: string,
    pin: string,
    kind: Kind,
    prompt: string,
    options: Options,
    files: Record<string, Attachment>,
  ) {
    const r = this.reg.select(key, pin, kind)[0]
    if (!r.controls || kind === 'Chat' || (!prompt.trim() && kind !== 'Transcribe' && !options.upscale))
      throw Error('Enter a prompt and select a studio model.')
    const o: Options = {}
    for (const k of r.controls)
      if (!flags.includes(k) && options[k] != null && options[k] !== '') o[k] = options[k]
    if (o.diffuse) {
      o.steps = Number(options.steps)
      o.strength = Number(options.strength)
      o.cfg = Number(options.cfg)
    }
    if (o.batch != null && !['1', '2', '3', '4'].includes(String(o.batch)))
      throw Error('Select a batch size between 1 and 4.')
    if (
      o.duration != null &&
      (!Number.isInteger(+o.duration) ||
        +o.duration < (kind === 'Music' ? 3 : 1) ||
        +o.duration > (kind === 'Music' ? 600 : 15))
    )
      throw Error('Duration is outside the supported range.')
    if (
      o.seconds != null &&
      (!Number.isInteger(+o.seconds) || +o.seconds < 1 || +o.seconds > 30)
    )
      throw Error('Invalid video duration.')
    if (
      o.diffuse &&
      (!Number.isInteger(o.steps) ||
        o.steps < 1 ||
        o.steps > 150 ||
        !(o.cfg >= 1 && o.cfg <= 30) ||
        !(o.strength >= 0 && o.strength <= 1))
    )
      throw Error('Check steps, guidance and denoise strength.')
    if (o.upscale) {
      delete o.batch
      delete o.steps
      delete o.diffuse
    }
    if (o.upscale && !files.reference) throw Error('Upscaling requires a reference image.')
    if (kind === 'Music')
      for (const k of ['style', 'genre', 'lyrics', 'instrumental']) if (options[k]) o[k] = options[k]
    for (const k of flags) if (files[k] && r.controls.includes(k)) o[k] = files[k].name
    if (kind === 'Transcribe' && !files.audio) throw Error('Select a recording to transcribe.')
    if (o.mask && !o.reference) throw Error('A mask requires a reference image.')
    if (o.remix && !/^[a-zA-Z0-9_-]+$/.test(o.remix)) throw Error('Invalid source video ID.')
    if (kind === 'Speech' && !o.voice) throw Error('Choose a voice or enter its ID.')
    if (kind === 'Speech') o.length = `${Math.ceil(prompt.length / 100) * 100} chars bucket`
    if (kind === 'Transcribe') o.length = `${Math.ceil(files.audio.bytes.length / 100000)}00 KB bucket`
    const id = uid()
    const j: Job = {
      id,
      rid: r.id,
      name: r.name,
      kind,
      at: Date.now(),
      prompt,
      options: o,
      state: 'Queued',
      work: workload(r, o),
    }
    this.jobs.set(id, { c: new AbortController(), files })
    this.reg.db.put('jobs', id, j)
    this.change()
    void this.pump()
    return id
  }
  cancel(id: string) {
    const task = this.jobs.get(id)
    task?.c.abort()
    const j = this.reg.db.get('jobs', id)
    if (j?.state === 'Queued') {
      j.state = 'Cancelled'
      this.reg.db.put('jobs', id, j)
      this.jobs.delete(id)
      this.change()
    }
  }
  async pump() {
    if (this.active) return
    this.active = true
    const db = this.reg.db
    try {
      while (this.jobs.size) {
        const [id, task] = this.jobs.entries().next().value!
        const j: Job = db.get('jobs', id)
        const start = Date.now(),
          signal = task.c.signal
        const update = () => {
          db.put('jobs', id, j)
          this.change()
        }
        try {
          const route: Route = db.get('routes', j.rid)
          if (!route) throw Error('Provider disconnected.')
          const r = this.reg.select(route.key, route.id, j.kind)[0]
          const p: Provider = db.get('providers', r.pid)
          j.state = 'Running'
          update()
          const result = await this.generate(p, r, j, task.files, signal, update)
          signal.throwIfAborted()
          j.ms = Date.now() - start
          if (!result.length) throw Error('No output was returned.')
          mkdirSync(db.settings.assets, { recursive: true })
          result.forEach((out, i) => {
            if (!out.data.length) throw Error('The provider returned an empty file.')
            const item = { ...j, id: i ? uid() : id, state: 'Completed', progress: 100 }
            item.file = join(db.settings.assets, `${j.kind}-${item.id}.${out.ext}`)
            writeFileSync(item.file, out.data, { flag: 'wx' })
            if (out.ext === 'txt') item.text = out.data.toString()
            db.put('jobs', item.id, item)
          })
          db.record(r.id, measure(start, undefined, start + j.ms, undefined, false, j.work))
          db.log(`${j.kind} ready · ${p.name} · ${(j.ms / 1000).toFixed(1)}s`)
        } catch (e) {
          j.state = signal.aborted ? 'Cancelled' : 'Failed'
          j.error = signal.aborted
            ? 'Local request cancelled. Remote work may still complete.'
            : e instanceof Error
              ? e.message
              : 'Generation failed'
          if (!signal.aborted)
            db.event(
              j.rid,
              e instanceof HTTPFailure ? e.status : 'Generation failed',
              e instanceof HTTPFailure ? e.until : undefined,
            )
          db.log(`${j.kind} · ${j.error}`)
          update()
        } finally {
          this.jobs.delete(id)
          this.change()
        }
      }
    } finally {
      this.active = false
    }
  }
  async generate(
    p: Provider,
    r: Route,
    j: Job,
    f: Record<string, Attachment>,
    stop: AbortSignal,
    update: () => void,
  ): Promise<{ data: Buffer; ext: string }[]> {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(30 * 60000)])
    const o = j.options,
      prompt = j.prompt,
      model = r.model,
      el = p.adapter === 'ElevenLabs',
      xai = p.adapter === 'xAI'
    const api = (path: string, body?: any) =>
      this.reg.request(p, path, {
        signal,
        method: body ? 'POST' : 'GET',
        body: body instanceof FormData ? body : JSON.stringify(body),
      })
    const json = async (path: string, body?: any): Promise<any> => (await api(path, body)).json()
    const binary = async (res: Response, ext: string) => ({ data: Buffer.from(await res.arrayBuffer()), ext })
    async function download(u: string, ext: string) {
      const url = new URL(u)
      const sameOrigin = url.origin === new URL(p.base).origin
      const host = url.hostname.toLowerCase()
      const priv = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[::1\])/.test(host)
      if ((url.protocol !== 'https:' && !sameOrigin) || (priv && !sameOrigin))
        throw Error('Unrecognized asset host. Check the provider library.')
      return binary(await checked(await fetch(url, { signal, redirect: 'error' })), ext)
    }
    if (j.kind === 'Image') {
      const edit = !!o.reference
      if (p.adapter === 'Stable Diffusion WebUI') {
        if (o.upscale) {
          const x = await json('/extra-single-image', {
            image: f.reference.bytes.toString('base64'),
            upscaler_1: o.upscale,
            upscaling_resize: 2,
          })
          return [{ data: Buffer.from(x.image, 'base64'), ext: 'png' }]
        }
        const [width, height] = o.diffuse.split('x').map(Number)
        const x = await json(edit ? '/img2img' : '/txt2img', {
          prompt,
          negative_prompt: o.negative || '',
          seed: Number(o.seed ?? -1),
          steps: o.steps,
          width,
          height,
          cfg_scale: o.cfg,
          batch_size: Number(o.batch),
          override_settings: { sd_model_checkpoint: r.name },
          override_settings_restore_afterwards: true,
          ...(edit
            ? {
                init_images: [f.reference.bytes.toString('base64')],
                denoising_strength: o.strength,
                ...(o.mask ? { mask: f.mask.bytes.toString('base64'), inpainting_fill: 2 } : {}),
              }
            : {}),
        })
        return x.images.map((v: string) => ({ data: Buffer.from(v, 'base64'), ext: 'png' }))
      }
      const data = xai
        ? {
            model,
            prompt,
            response_format: 'b64_json',
            ...(edit ? { image: { url: uri(f.reference), type: 'image_url' } } : { aspect_ratio: o.ratio }),
          }
        : {
            model,
            prompt,
            size: o.size,
            n: Number(o.batch || 1),
            ...(edit ? { image: f.reference, mask: f.mask } : {}),
          }
      const info = await json(
        edit ? '/images/edits' : '/images/generations',
        edit && !xai ? form(data) : data,
      )
      if (!Array.isArray(info.data)) throw Error('Expected an image response.')
      return Promise.all(
        info.data.map(async (v: any) => {
          if (!v.b64_json && xai) return download(v.url, 'jpg')
          if (!v.b64_json) throw Error('This adapter requires base64 image output.')
          const data = Buffer.from(v.b64_json, 'base64')
          return {
            data,
            ext: data[0] === 255 ? 'jpg' : data.toString('ascii', 0, 4) === 'RIFF' ? 'webp' : 'png',
          }
        }),
      )
    }
    if (j.kind === 'Video') {
      if (!xai && !o.remix && p.adapter !== 'OpenAI') {
        const secs = Number(o.seconds || o.duration || 5)
        const payload = {
          model,
          prompt,
          seconds: secs,
          duration: secs,
          size: o.videoSize,
          resolution: o.resolution,
          aspect_ratio: o.ratio,
          ...(o.reference ? { image_url: uri(f.reference) } : {}),
        }
        // Gateways differ: SilvrAI-style APIs create at POST /videos and poll
        // GET /videos/{id}; others use /videos/generations for both.
        let video: any
        let usedPath = '/videos'
        for (const candidate of ['/videos', '/videos/generations']) {
          try {
            video = await json(candidate, payload)
            usedPath = candidate
            break
          } catch (e) {
            if (e instanceof HTTPFailure && [404, 405].includes(e.code ?? 0) && candidate === '/videos') continue
            throw e
          }
        }
        const unwrap = (v: any) =>
          v?.data && !Array.isArray(v.data) && typeof v.data === 'object' ? v.data : v
        let cur: any = unwrap(video)
        const rid = encodeURIComponent(cur.request_id || cur.id || video.request_id || video.id || '')
        if (!rid) throw Error('No video job ID returned.')
        j.options.remoteId = rid
        update()
        const done = ['completed', 'done', 'succeeded', 'success']
        while (!done.includes(cur.status)) {
          if (['failed', 'expired', 'cancelled', 'error'].includes(cur.status))
            throw Error('Video job ' + cur.status)
          if (typeof cur.progress === 'number') {
            j.progress = cur.progress
            update()
          }
          await delay(5000, undefined, { signal })
          try {
            video = await json(usedPath + '/' + rid)
          } catch (e) {
            if (e instanceof HTTPFailure && [404, 405].includes(e.code ?? 0))
              video = await json((usedPath === '/videos' ? '/videos/generations/' : '/videos/') + rid)
            else throw e
          }
          cur = unwrap(video)
        }
        const url = cur.data?.[0]?.url || cur.video?.url || cur.url || cur.output?.url || cur.video_url
        if (url) return [await download(url, 'mp4')]
        return [await binary(await api(`/videos/${rid}/content`), 'mp4')]
      }
      let video = xai
        ? await json('/videos/generations', {
            model,
            prompt,
            duration: Number(o.duration),
            resolution: o.resolution,
            aspect_ratio: o.ratio,
            ...(o.reference ? { image: { url: uri(f.reference) } } : {}),
          })
        : o.remix
          ? await json(`/videos/${o.remix}/remix`, { prompt })
          : await json(
              '/videos',
              form({ model, prompt, size: o.videoSize, seconds: o.seconds, input_reference: f.reference }),
            )
      const rid = encodeURIComponent(video.request_id || video.id || '')
      if (!rid) throw Error('No video job ID returned.')
      j.options.remoteId = rid
      update()
      while (!['completed', 'done', 'succeeded', 'success'].includes(video.status)) {
        if (['failed', 'expired', 'cancelled', 'error'].includes(video.status))
          throw Error('Video job ' + video.status)
        if (typeof video.progress === 'number') {
          j.progress = video.progress
          update()
        }
        await delay(5000, undefined, { signal })
        video = await json('/videos/' + rid)
      }
      return [
        xai
          ? await download(video.video.url, 'mp4')
          : await binary(await api(`/videos/${rid}/content`), 'mp4'),
      ]
    }
    if (j.kind === 'Speech') {
      if (p.adapter === 'Windows Speech')
        return [{ data: await speak(prompt, o.voice, Number(o.rate), signal), ext: 'wav' }]
      const res = el
        ? await api(`/text-to-speech/${encodeURIComponent(o.voice)}`, {
            text: prompt,
            model_id: model,
            language_code: o.language || undefined,
            voice_settings: { speed: Number(o.speed || 1) },
          })
        : await api('/audio/speech', {
            input: prompt,
            model,
            voice: o.voice,
            speed: Number(o.speed || 1),
            instructions: o.emotion || undefined,
          })
      return [await binary(res, 'mp3')]
    }
    if (j.kind === 'Music') {
      const body = {
        model_id: model,
        prompt: [prompt, o.genre, o.style, !o.instrumental && o.lyrics ? `Original lyrics:\n${o.lyrics}` : '']
          .filter(Boolean)
          .join('\n'),
        force_instrumental: !!o.instrumental,
        music_length_ms: Number(o.duration) * 1000,
        seed: o.seed == null ? undefined : Number(o.seed),
      }
      return [await binary(await api('/music', body), 'mp3')]
    }
    if (j.kind === 'Transcribe') {
      const v = await json(
        el ? '/speech-to-text' : '/audio/transcriptions',
        form({
          file: f.audio,
          ...(el ? { model_id: model, language_code: o.language } : { model, language: o.language }),
        }),
      )
      if (typeof v.text !== 'string') throw Error('No transcript returned.')
      return [{ data: Buffer.from(v.text), ext: 'txt' }]
    }
    throw Error('Unsupported output type.')
  }
}
