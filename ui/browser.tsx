import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ExternalLink, Globe, LoaderCircle, RotateCw, X } from 'lucide-react'
import { act } from './common'

type Tab = { id: string; url: string; title: string }
type State = {
  open: boolean
  activeId?: string
  loading: boolean
  canBack: boolean
  canForward: boolean
  tabs: Tab[]
}

export function BrowserPanel({ close }: { close: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<State>()
  const [address, setAddress] = useState('')
  useEffect(() => {
    const el = box.current
    if (!el) return
    const report = () => {
      const r = el.getBoundingClientRect()
      void act('browser', {
        rect: {
          x: Math.round(r.left),
          y: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        },
      })
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(el)
    window.addEventListener('resize', report)
    const off = window.station.listen((k, v) => {
      if (k === 'browser') {
        setState(v)
        if (v.activeId) {
          const tab = v.tabs.find((t: Tab) => t.id === v.activeId)
          if (tab) setAddress(tab.url)
        }
      }
    })
    act('browser', { op: 'tabs' }).then((v) => v && setState(v))
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', report)
      off()
      void act('browser', { rect: null })
    }
  }, [])
  const active = state?.tabs.find((t) => t.id === state.activeId)
  return (
    <section className="browserpanel" aria-label="Built-in browser">
      <div className="row tight browsertabs">
        <Globe />
        <span className="clip grow">{active?.title || 'Browser'}</span>
        {state?.loading && <LoaderCircle className="spin accent" />}
        <button
          className="icon"
          aria-label="Open in system browser"
          data-tip="Open in system browser"
          onClick={() => active?.url && act('external', active.url)}
          disabled={!active?.url || active.url.startsWith('data:')}
        >
          <ExternalLink />
        </button>
        <button className="icon" aria-label="Close browser" data-tip="Close browser" onClick={close}>
          <X />
        </button>
      </div>
      <div className="row tight browserbar">
        <button
          className="icon"
          aria-label="Back"
          disabled={!state?.canBack}
          onClick={() => act('browser', { op: 'nav', action: 'back' })}
        >
          <ArrowLeft />
        </button>
        <button
          className="icon"
          aria-label="Forward"
          disabled={!state?.canForward}
          onClick={() => act('browser', { op: 'nav', action: 'forward' })}
        >
          <ArrowRight />
        </button>
        <button
          className="icon"
          aria-label="Reload"
          onClick={() => act('browser', { op: 'nav', action: 'reload' })}
        >
          <RotateCw />
        </button>
        <form
          className="search grow"
          onSubmit={(e) => {
            e.preventDefault()
            void act('browser', { op: 'nav', action: 'navigate', args: { url: address } })
          }}
        >
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Enter a URL"
            aria-label="Address"
          />
        </form>
      </div>
      <div className="row tight browsertabs">
        {state?.tabs.map((t) => (
          <button
            key={t.id}
            className={t.id === state.activeId ? 'chosen' : ''}
            onClick={() => void act('browser', { op: 'activate', args: { tabId: t.id } })}
          >
            <span className="clip">{t.title || 'New tab'}</span>
          </button>
        ))}
        <button
          className="icon"
          aria-label="New tab"
          data-tip="New tab"
          onClick={() => void act('browser', { op: 'open', args: {} })}
        >
          +
        </button>
      </div>
      <div ref={box} className="browserview" />
    </section>
  )
}
