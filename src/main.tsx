import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bell,
  Plus,
  Columns2,
  Rows2,
  Maximize2,
  Minimize2,
  ExternalLink,
  Link2,
  Unlink,
  X,
  RefreshCw,
  Command,
  Search,
  ChevronDown,
  CornerDownLeft,
  CircleHelp,
  Settings2,
} from 'lucide-react'
import { type Fn, type View, views, type Feed, command, functions, stale, last, valid } from './model.ts'
import {
  Desk,
  type Context,
  type State,
  type Alert,
  api,
  useSaved,
  useDesk,
  flags,
  Empty,
  stamp,
} from './ui.tsx'
import { Connections, Dataset } from './datasets.tsx'
import { Discovery } from './discovery.tsx'
import { Chart } from './chart.tsx'
import { Monitor, Sectors, Alerts, Intelligence } from './market.tsx'
import { StrategyView } from './StrategyView.tsx'
import { DemoView } from './DemoView.tsx'
import { Portfolio } from './portfolio.tsx'
import { Trading, BrokerStatus } from './trading/Trading.tsx'
import { Research } from './research.tsx'
type Leaf = { id: string; fn: Fn; locked?: string }
type Tree = Leaf | { id: string; dir: 'x' | 'y'; ratio: number; a: Tree; b: Tree }
type Workspace = { name: string; symbol: string; tree: Tree }
const uid = () => crypto.randomUUID()
const pane = (fn: Fn): Leaf => ({ id: uid(), fn })
const split = (dir: 'x' | 'y', ratio: number, a: Tree, b: Tree): Tree => ({ dir, ratio, a, b, id: uid() })
const x = (r: number, a: Tree, b: Tree) => split('x', r, a, b),
  y = (r: number, a: Tree, b: Tree) => split('y', r, a, b)
const initial = (): Workspace[] => [
  {
    name: 'Markets',
    symbol: 'NVDA',
    tree: x(28, pane('WORLD'), y(60, pane('GP'), x(64, pane('NEWS'), pane('SECT')))),
  },
  {
    name: 'Research',
    symbol: 'NVDA',
    tree: x(37, y(53, pane('DES'), pane('NEWS')), y(51, pane('GP'), pane('FA'))),
  },
  {
    name: 'Execution',
    symbol: 'NVDA',
    tree: x(56, pane('TRADE'), y(63, pane('GP'), pane('NEWS'))),
  },
]
function leaves(t: Tree): Leaf[] {
  return 'fn' in t ? [t] : [...leaves(t.a), ...leaves(t.b)]
}
function mod(t: Tree, id: string, fn: (t: Tree) => Tree | null): Tree | null {
  if (t.id === id) return fn(t)
  if ('fn' in t) return t
  const a = mod(t.a, id, fn),
    b = mod(t.b, id, fn)
  return a && b ? { ...t, a, b } : a || b
}
const query = new URLSearchParams(location.search)
const single = query.get('fn') as Fn
const isolated = Object.hasOwn(functions, single)
const fnKeys = Object.keys(functions) as Fn[]
const starter = isolated
  ? [{ name: 'Window', symbol: query.get('s') || 'NVDA', tree: pane(single) }]
  : initial()
function Content({ fn, s, selectView }: { fn: Fn; s: string; selectView: (x: View) => void }) {
  const { feed, errors, run, need, state } = useDesk()
  if (['WORLD', 'MON', 'WEI', 'FX', 'EQS'].includes(fn)) return <Monitor fn={fn} s={s} />
  if (['ECO', 'ERN', 'RV', 'CORR'].includes(fn)) return <Discovery fn={fn} s={s} />
  if (['BOC', 'BLS', 'WB', 'COT', 'FRED', 'TAPE', 'FMP'].includes(fn)) return <Dataset fn={fn} s={s} />
  if (Object.hasOwn(views, fn)) return <StrategyView view={fn as View} select={selectView} />
  if (fn === 'DEMO') return <DemoView />
  if (fn === 'TRADE' || fn === 'PORT') return <Trading s={s} positions={fn === 'PORT'} />
  if (fn === 'SECT') return <Sectors />
  if (fn === 'GP' || fn === 'GIP') return <Chart s={s} intra={fn === 'GIP'} />
  if (fn === 'ALRT') return <Alerts />
  if (['FA', 'DES', 'NEWS', 'WIRE', 'YC', 'FIL', 'DVD', 'HP'].includes(fn))
    return <Intelligence fn={fn} s={s} />
  if (['RLY', 'SHIFT', 'LAB', 'EQ', 'FCST'].includes(fn)) return <Research fn={fn} s={s} />
  if (fn === 'DATA')
    return (
      <>
        <Connections />
        <div className="note">
          Yahoo Finance · daily bars · UTC timestamps · delay unknown · stale after 96 h or provider failure.
          Price actions refresh individually.
        </div>
        <table>
          <thead>
            <tr>
              {['Symbol', 'Venue', 'CCY', 'Observation', 'Retrieved', 'Status', ''].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...new Set([...Object.keys(errors), ...Object.keys(feed)])].sort().map((k) => {
              const q = feed[k]
              return (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{q?.exchange}</td>
                  <td>{q?.currency}</td>
                  <td>{q && stamp(q.asof)}</td>
                  <td>{q && stamp(q.fetched)}</td>
                  <td>{errors[k] || q?.error || (stale(q) ? 'STALE' : q?.partial ? 'PARTIAL' : 'DAILY')}</td>
                  <td>
                    <button onClick={() => need(k, true)}>Refresh</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </>
    )
  if (fn === 'HELP')
    return (
      <>
        <div className="note">
          Type a symbol and a function, e.g. NVDA US Equity GP. Press / or ⌘K to focus, arrows for history and
          completion, Enter to run, Shift+Enter to split. Esc restores expanded panels. Click a quote to link
          panels. Double-click to chart. Drag headers to exchange panes. Click a panel title to replace its
          function. Lock a link to pin an instrument. Use + to save a new desk. TRADE supports live orders
          with approval. Capital is at risk.
        </div>
        <div className="directory">
          {fnKeys.map((k) => (
            <button key={k} onClick={() => run(k)}>
              <b>{k}</b>
              {functions[k]}
            </button>
          ))}
        </div>
        <div className="note">
          Aliases CN → NEWS · G → GP · YCRV → YC. Data may be delayed or incomplete. TRADE opens the desktop
          broker ticket. TradingView Lightweight Charts™ v5.4.0 Copyright © 2026 TradingView, Inc.{' '}
          <a target="_blank" rel="noreferrer" href="https://www.tradingview.com/">
            TradingView ↗
          </a>
        </div>
      </>
    )
  return <Portfolio s={s} fn={fn} />
}
function Clock() {
  const [now, set] = useState(new Date())
  useEffect(() => {
    const i = setInterval(() => set(new Date()), 1000)
    return () => clearInterval(i)
  }, [])
  return (
    <div className="clock">
      {[
        ['NY', 'America/New_York'],
        ['LON', 'Europe/London'],
        ['TYO', 'Asia/Tokyo'],
      ].map(([k, zone]) => (
        <span key={k}>
          {k} <b>{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone })}</b>
        </span>
      ))}
    </div>
  )
}
function CommandBar({ s, history }: { s: string; history: string[] }) {
  const { run, feed, toast } = useDesk()
  const input = useRef<HTMLInputElement>(null)
  const [v, set] = useState(''),
    [focus, show] = useState(false),
    [index, choose] = useState(-1)
  const words = v.trim().toUpperCase().split(/\s+/),
    word = words.at(-1)!,
    prefix = words.slice(0, -1).join(' ')
  const [matches, suggest] = useState<any[]>([])
  useEffect(() => {
    suggest([])
    if (!focus || v.length < 2 || !valid(v) || Object.hasOwn(functions, v)) return
    let ok = true
    const t = setTimeout(
      () =>
        api('/data?kind=search&s=' + encodeURIComponent(v))
          .then((d) => {
            if (ok) suggest(d.matches.slice(0, 5))
          })
          .catch(() => {}),
      350,
    )
    return () => {
      ok = false
      clearTimeout(t)
    }
  }, [v, focus])
  const list = [
    ...new Set([
      ...history.filter((h) => h.startsWith(v.toUpperCase())),
      ...matches.map((m) => m.symbol + ' GP'),
      ...fnKeys
        .filter((k) => k.startsWith(word) || functions[k].toUpperCase().includes(word))
        .map((k) => (prefix + ' ' + k).trim()),
      ...Object.keys(feed)
        .filter((k) => k.startsWith(word) || feed[k]?.name.toUpperCase().includes(word))
        .map((k) => k + ' GP'),
    ]),
  ].slice(0, 9)
  function go(x: string, newTab = false) {
    try {
      command(x, s)
      run(x, newTab)
      input.current?.blur()
      set('')
      choose(-1)
    } catch (e: any) {
      toast(e.message)
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        ((e.metaKey || e.ctrlKey) && e.key === 'k') ||
        (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName))
      ) {
        e.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
      if (e.key === 'Escape') input.current?.blur()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  return (
    <div className="command">
      <div className="bar">
        <Search size={15} />
        <input
          autoComplete="off"
          autoCapitalize="characters"
          aria-label="Command"
          ref={input}
          value={v}
          placeholder="Ticker or function"
          onFocus={() => show(true)}
          onBlur={() => show(false)}
          onChange={(e) => {
            set(e.target.value.toUpperCase())
            choose(-1)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              go(index >= 0 && list[index] ? list[index] : v || s, e.shiftKey)
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              choose(
                (index < 0
                  ? e.key === 'ArrowUp'
                    ? list.length - 1
                    : 0
                  : index + (e.key === 'ArrowUp' ? -1 : 1) + list.length) % list.length,
              )
            }
          }}
        />
        <kbd>
          <Command size={11} /> K
        </kbd>
        {v && (
          <button title="Run command" onMouseDown={(e) => e.preventDefault()} onClick={() => go(v || s)}>
            <CornerDownLeft size={14} />
          </button>
        )}
        {focus && (
          <div className="suggest">
            {list.map((k, i) => (
              <button
                key={k}
                className={i === index ? 'chosen' : ''}
                onMouseDown={(e) => {
                  e.preventDefault()
                  go(k, e.shiftKey)
                }}
              >
                {k}
                <span>
                  {matches.find((m) => m.symbol + ' GP' === k)?.shortname ||
                    functions[k.split(' ').at(-1) as Fn] ||
                    'Chart'}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
function App() {
  const key = isolated ? 'window.' + uidWindow : 'main'
  const [workspaces, save] = useSaved(key + '.desks', starter),
    [idx, goTo] = useSaved(key + '.tab', 0)
  // Update only the old, unmodified default split. Custom desks stay intact.
  useEffect(() => {
    if (!isolated && !localStorage.getItem('gsa.layout.v3')) {
      save((prev) =>
        prev.map((w) => {
          const t = w.tree
          return w.name === 'Execution' &&
            'dir' in t &&
            t.dir === 'x' &&
            t.ratio === 62 &&
            'dir' in t.a &&
            'dir' in t.b &&
            t.a.ratio === 43 &&
            t.b.ratio === 59 &&
            leaves(t).every((n) => !n.locked) &&
            leaves(t)
              .map((n) => n.fn)
              .join() === 'PORT,ORD,MDT,EXEC'
            ? { ...w, tree: initial()[2].tree }
            : w
        }),
      )
      localStorage.setItem('gsa.layout.v3', '1')
    }
    if (!isolated && !localStorage.getItem('gsa.layout.v5')) {
      const index = workspaces.findIndex((w) => {
        const t = w.tree
        return (
          w.name === 'Portfolio' &&
          'dir' in t &&
          t.dir === 'y' &&
          t.ratio === 49 &&
          'dir' in t.a &&
          'dir' in t.b &&
          t.a.ratio === 57 &&
          t.b.ratio === 57 &&
          leaves(t).every((n) => !n.locked) &&
          leaves(t)
            .map((n) => n.fn)
            .join() === 'PORT,RISK,ALLOC,SCEN'
        )
      })
      if (index >= 0 && workspaces.length > 1) {
        save((prev) => prev.filter((_, i) => i !== index))
        goTo(idx === index ? 0 : idx > index ? idx - 1 : idx)
      }
      localStorage.setItem('gsa.layout.v5', '1')
    }
    const t = workspaces[0]?.tree
    if (
      !isolated &&
      !localStorage.getItem('gsa.layout.v2') &&
      t &&
      'dir' in t &&
      t.ratio === 35 &&
      'dir' in t.b &&
      t.b.ratio === 59 &&
      leaves(t)
        .map((n) => n.fn)
        .join() === 'WORLD,GP,NEWS,SECT'
    ) {
      save((prev) => prev.map((w, i) => (i === 0 ? { ...w, tree: { ...t, ratio: 28 } } : w)))
    }
    if (!isolated) localStorage.setItem('gsa.layout.v2', '1')
  }, [])
  const [history, remember] = useSaved<string[]>('history', []),
    [font, scale] = useSaved('font', 12),
    [dense, density] = useSaved('dense', false)
  const [watch, watchSet] = useSaved<string[]>('watch', ['NVDA', 'AAPL', 'MSFT', 'AMZN', 'SPY', 'QQQ']),
    [alerts, setAlerts] = useSaved<Alert[]>('alerts', [])
  const [account, selectBook] = useSaved(key + '.account', query.get('account') || '')
  const [state, sync] = useState<State>(),
    [online, connect] = useState(false)
  const [feed, update] = useState<Feed>({}),
    [errors, fail] = useState<Record<string, string>>({}),
    [epoch, refresh] = useState(0)
  const requested = useRef(new Set<string>()),
    running = useRef(new Set<string>())
  const [msg, notify] = useState(''),
    [settings, config] = useState(false),
    [newDesk, create] = useState(false)
  const [zoom, expand] = useState(''),
    [active, focus] = useState('')
  const desk = workspaces[idx] || workspaces[0],
    nodes = leaves(desk.tree),
    symbol = desk.symbol
  const b = state?.books.find((a) => a.id === account) ?? state?.books[0]
  function toast(x: string) {
    notify(x)
  }
  useEffect(() => {
    if (msg) {
      const t = setTimeout(() => notify(''), 5200)
      return () => clearTimeout(t)
    }
  }, [msg])
  async function status() {
    try {
      sync(await api('/state'))
      connect(true)
    } catch {
      connect(false)
    }
  }
  useEffect(() => {
    status()
    const timer = setInterval(status, 10000)
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        expand('')
        config(false)
        create(false)
        notify('')
      }
    }
    window.addEventListener('keydown', esc)
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', esc)
    }
  }, [])
  const act: Context['act'] = async (input) => {
    try {
      const id = uid(),
        data: State = await api('/act', { ...input, book: b!.id, rev: b!.rev, id })
      sync(data)
      connect(true)
      const log = data.events.find((e) => e.id === id)
      const order = log.payload.result?.order
      toast(
        order
          ? order.symbol + ' · ' + order.status + ' ' + order.reason
          : 'Recorded · ' + log.kind + ' #' + log.seq,
      )
      return true
    } catch (e: any) {
      toast(e.message)
      status()
      return false
    }
  }
  function changeDesk(d: Partial<Workspace>) {
    save((ws) => ws.map((w, i) => (i === idx ? { ...w, ...d } : w)))
  }
  function edit(id: string, f: (t: Tree) => Tree | null) {
    save((ws) => ws.map((w, i) => (i === idx ? { ...w, tree: mod(w.tree, id, f) || w.tree } : w)))
  }
  function need(s: string, force = false) {
    if (!valid(s) || running.current.has(s) || (!force && requested.current.has(s))) return
    requested.current.add(s)
    running.current.add(s)
    api('/data?kind=daily&s=' + encodeURIComponent(s) + (force ? '&refresh=1' : ''))
      .then((q) => {
        update((prev) => ({ ...prev, [s]: q }))
        fail((prev) => {
          const next = { ...prev }
          delete next[s]
          return next
        })
      })
      .catch((e) => fail((prev) => ({ ...prev, [s]: e.message })))
      .finally(() => running.current.delete(s))
  }
  function reload(force = true) {
    const all = [symbol, ...(b?.positions.map((p) => p.symbol) || []), ...requested.current]
    requested.current.clear()
    new Set(all).forEach((s) => need(s, force))
    refresh((v) => v + 1)
    status()
  }
  useEffect(() => {
    const i = setInterval(() => reload(false), 300000)
    return () => clearInterval(i)
  }, [symbol, b?.id])
  const pending =
    state?.events
      .filter((e) => e.kind === 'forecast' && !e.score)
      .map((e) => e.payload.input.report.symbol)
      .join(' ') || ''
  const holdings = b?.positions.map((p) => p.symbol).join(' ') || ''
  useEffect(() => {
    need(symbol)
    pending.split(' ').forEach((s) => need(s))
    holdings.split(' ').forEach((s) => need(s))
    alerts.forEach((a) => need(a.s))
    nodes.forEach((n) => {
      if (n.locked) need(n.locked)
    })
    if (b) need(b.rules.benchmark)
    if (nodes.some((n) => ['DNA', 'RLY', 'EQ', 'LAB'].includes(n.fn)))
      'SPY QQQ TLT GLD EFA XLK XLE IWM EURUSD=X ^N225'.split(' ').forEach((s) => need(s))
  }, [
    symbol,
    pending,
    holdings,
    alerts,
    b?.rules.benchmark,
    nodes.map((n) => n.fn + (n.locked || '')).join(),
  ])
  function pick(s: string) {
    changeDesk({ symbol: s })
    need(s)
  }
  function run(input: string, newTab = false) {
    try {
      const c = command(input, symbol)
      const same = nodes.find((n) => n.fn === c.fn && !n.locked)
      const target =
        nodes.find((n) => n.id === (zoom || active)) ?? nodes.find((n) => n.fn === 'GP') ?? nodes[0]
      const leaf = same && !newTab ? same : target
      if (c.symbol !== symbol) pick(c.symbol)
      if (newTab) {
        edit(leaf.id, (t) => x(50, t, pane(c.fn)))
        expand('')
      } else {
        if (!same) edit(leaf.id, (t) => ({ ...t, fn: c.fn, locked: undefined }))
        if (zoom) expand(leaf.id)
        focus(leaf.id)
        const element = document.getElementById(leaf.id)
        element?.scrollIntoView({ block: 'nearest' })
        element?.querySelector('.body')?.scrollTo(0, 0)
      }
      const key = (flags(c.fn) ? c.symbol + ' ' : '') + c.fn
      remember((h) => [key, ...h.filter((v) => v !== key)].slice(0, 30))
    } catch (e: any) {
      toast(e.message)
    }
  }
  function tab(i: number) {
    goTo(i)
    expand('')
    focus('')
    config(false)
    create(false)
  }
  function tree(t: Tree): React.ReactNode {
    if (!('fn' in t)) {
      const { dir, id, ratio } = t
      return (
        <div
          key={id}
          className={'split ' + dir}
          style={{
            [dir === 'x' ? 'gridTemplateColumns' : 'gridTemplateRows']:
              ratio + 'fr 1px ' + (100 - ratio) + 'fr',
          }}
        >
          {tree(t.a)}
          <div
            className="divider"
            onPointerDown={(e) => {
              const el = e.currentTarget,
                rect = el.parentElement!.getBoundingClientRect()
              el.setPointerCapture(e.pointerId)
              el.onpointermove = (p) => {
                const value =
                  dir === 'x' ? (p.clientX - rect.left) / rect.width : (p.clientY - rect.top) / rect.height
                edit(id, (t) => ({
                  ...t,
                  ratio: Math.round(Math.max(0.14, Math.min(0.86, value)) * 1000) / 10,
                }))
              }
              el.onlostpointercapture = () => (el.onpointermove = null)
            }}
          />
          {tree(t.b)}
        </div>
      )
    }
    const id = t.id,
      s = t.locked || symbol,
      fn = t.fn
    return (
      <section
        key={id}
        id={id}
        data-fn={fn}
        className={[active === id ? 'active' : '', zoom === id ? 'expanded' : ''].join(' ')}
        inert={!!zoom && zoom !== id}
        onPointerDown={() => focus(id)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const other = nodes.find((n) => n.id === e.dataTransfer.getData('text/plain'))
          if (!other || other === t) return
          edit(id, () => ({ ...other, id }))
          edit(other.id, () => ({ ...t, id: other.id }))
        }}
      >
        <header draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', id)}>
          <label className="switcher" title={'Change function · ' + fn}>
            <h2>
              {functions[fn]}
              {flags(fn) && fn !== 'GP' && fn !== 'GIP' && <b> / {s}</b>}
            </h2>
            <ChevronDown size={12} />
            <select
              aria-label={'Function ' + fn}
              value={fn}
              onChange={(e) => edit(id, () => ({ ...t, fn: e.target.value as Fn }))}
            >
              {fnKeys.map((f) => (
                <option key={f} value={f}>
                  {f + ' · ' + functions[f]}
                </option>
              ))}
            </select>
          </label>
          {['GP', 'GIP', 'HP', 'DES', 'FA', 'RV', 'DVD', 'FIL'].includes(fn) && (
            <div className="rail">
              {(
                [
                  ['GP', 'Chart'],
                  ['GIP', 'Intraday'],
                  ['HP', 'History'],
                  ['DES', 'Overview'],
                  ['FA', 'Financials'],
                  ['RV', 'Peers'],
                  ['DVD', 'Actions'],
                  ['FIL', 'Filings'],
                ] as [Fn, string][]
              ).map(([k, name]) => (
                <button
                  key={k}
                  title={k}
                  className={fn === k ? 'here' : ''}
                  onClick={() => edit(id, () => ({ ...t, fn: k }))}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          <div className="grip" title="Drag to exchange panels" />
          <div className="panel-tools">
            {flags(fn) && (
              <button
                title={t.locked ? 'Relink' : 'Pin instrument'}
                className={t.locked ? '' : 'linked'}
                onClick={() => edit(id, () => ({ ...t, locked: t.locked ? undefined : s }))}
              >
                {t.locked ? <Unlink /> : <Link2 />}
              </button>
            )}
            {!zoom && (
              <>
                <button title="Split horizontally" onClick={() => edit(id, (n) => x(50, n, pane('MON')))}>
                  <Columns2 />
                </button>
                <button title="Split vertically" onClick={() => edit(id, (n) => y(50, n, pane('NEWS')))}>
                  <Rows2 />
                </button>
              </>
            )}
            <button
              title="Open independent window"
              onClick={() =>
                window.open(
                  '/?fn=' +
                    encodeURIComponent(fn) +
                    '&s=' +
                    encodeURIComponent(s) +
                    '&account=' +
                    b?.id +
                    '&w=' +
                    uid(),
                  '_blank',
                  'width=1030,height=720',
                )
              }
            >
              <ExternalLink />
            </button>
            <button title="Expand or restore" onClick={() => expand(zoom ? '' : id)}>
              {zoom ? <Minimize2 /> : <Maximize2 />}
            </button>
            {nodes.length > 1 && (
              <button
                title="Close panel"
                onClick={() => {
                  edit(id, () => null)
                  expand('')
                }}
              >
                <X />
              </button>
            )}
          </div>
        </header>
        <div className="body">
          <Content
            selectView={(next) => edit(id, () => ({ ...t, fn: next }))}
            fn={fn}
            s={s}
            key={
              (Object.hasOwn(views, fn) ? 'performance' : fn) +
              ([
                'GP',
                'NEWS',
                'WIRE',
                'FA',
                'DES',
                'GIP',
                'LAB',
                'EQ',
                'SHIFT',
                'FCST',
                'CORR',
                'RV',
              ].includes(fn)
                ? s
                : '')
            }
          />
        </div>
      </section>
    )
  }
  if (!state || !b)
    return (
      <Empty>
        Connecting to GSA on loopback… <button onClick={status}>Retry</button>
      </Empty>
    )
  const hits = alerts.filter(
    (a) => !stale(feed[a.s]) && (a.above ? last(feed[a.s])! > a.price : last(feed[a.s])! < a.price),
  ).length
  const staleCount = Object.values(feed).filter((q) => stale(q)).length
  return (
    <Desk.Provider
      value={{
        b,
        feed,
        state,
        errors,
        selectBook,
        run,
        pick,
        act,
        need,
        epoch,
        watch,
        alerts,
        setAlerts,
        toast,
        online,
        star: (s) => watchSet((a) => (a.includes(s) ? a.filter((x) => x !== s) : [...a, s])),
      }}
    >
      <main className={dense ? 'dense' : ''} style={{ fontSize: font }}>
        <nav>
          <CommandBar s={symbol} history={history} />
          <div className="desks">
            {workspaces.map((w, i) => (
              <button key={i} className={i === idx ? 'current' : ''} onClick={() => tab(i)}>
                {w.name}
              </button>
            ))}
            <button
              title="New workspace"
              onClick={() => {
                create(!newDesk)
                config(false)
              }}
            >
              <Plus size={15} />
            </button>
          </div>
          <Clock />
          <button className="icon" title="Alerts" onClick={() => run('ALRT')}>
            <Bell size={16} />
            {hits || ''}
          </button>
          <button
            className="icon"
            title="Workspace settings"
            onClick={() => {
              config(!settings)
              create(false)
            }}
          >
            <Settings2 size={16} />
          </button>
          <button
            className="icon"
            title="Refresh market data"
            onClick={() => {
              reload()
              toast('Refreshing observations')
            }}
          >
            <RefreshCw size={15} />
          </button>
          <button className="icon" title="Function directory" onClick={() => run('HELP')}>
            <CircleHelp size={16} />
          </button>
        </nav>
        {newDesk && (
          <form
            className="popover"
            onSubmit={(e) => {
              e.preventDefault()
              const name = String(new FormData(e.currentTarget).get('name'))
              save([...workspaces, { ...structuredClone(desk), name }])
              tab(workspaces.length)
            }}
          >
            <input name="name" maxLength={22} required autoFocus placeholder="New desk name" />
            <button className="primary">Duplicate workspace</button>
          </form>
        )}
        {settings && (
          <div className="popover">
            <button
              onClick={() => {
                config(false)
                run('DATA')
              }}
            >
              Data sources
            </button>
            <label>
              Text size{' '}
              <input type="range" min={11} max={15} value={font} onChange={(e) => scale(+e.target.value)} />{' '}
              {font}
            </label>
            <label>
              <input type="checkbox" checked={dense} onChange={() => density(!dense)} /> Compact tables
            </label>
            <button
              onClick={() => {
                changeDesk({
                  tree: initial().find((w) => w.name === desk.name)?.tree ?? initial()[Math.min(idx, 2)].tree,
                })
                tab(idx)
              }}
            >
              Restore default layout
            </button>
            {workspaces.length > 1 && (
              <button
                onClick={() => {
                  save(workspaces.filter((_, i) => i !== idx))
                  tab(0)
                }}
              >
                Remove this workspace
              </button>
            )}
          </div>
        )}
        <div className={zoom ? 'workspace maximizing' : 'workspace'}>{tree(desk.tree)}</div>
        <footer>
          <BrokerStatus />
          <button onClick={() => run('DATA')}>
            <span className={online ? 'up' : 'dn'}>●</span>
            {online ? 'Data' : 'Offline'} · {Object.keys(feed).length} symbols{' '}
            {staleCount ? ' · ' + staleCount + ' stale' : ''}{' '}
            {Object.keys(errors).length ? ' · ' + Object.keys(errors).length + ' unavailable' : ''}
          </button>
          <span>Daily · delay unknown</span>
          <span className="spacer" />
          {state.halt && (
            <button className="dn" onClick={() => run('EXEC')}>
              Simulator stopped
            </button>
          )}
          <button onClick={() => run('ECO')}>Economy</button>
          <button onClick={() => run('ERN')}>Earnings</button>
          <button onClick={() => run('YC')}>Rates</button>
          <button onClick={() => run('MON')}>Watchlist</button>
        </footer>
        {msg && (
          <button className="toast" onClick={() => notify('')}>
            {msg} ×
          </button>
        )}
      </main>
    </Desk.Provider>
  )
}
const uidWindow = query.get('w') || 'default'
createRoot(document.getElementById('root')!).render(<App />)
