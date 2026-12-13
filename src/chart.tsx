import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPlot } from './plot.ts'
import { extendQuote } from './viewport.ts'
import { Star, CandlestickChart, ChartLine } from 'lucide-react'
import { type Quote, change, last, stale, valid } from './model.ts'
import { useData, useDesk, Empty, num, pct, signed, tone, compact, stamp, Tabs } from './ui.tsx'
export function Chart({ s, intra }: { s: string; intra: boolean }) {
  const { feed, need, errors, watch, star, state } = useDesk()
  const [provider, choose] = useState(
    state.massive?.configured && /^[A-Z][A-Z0-9.]{0,14}$/.test(s) ? 'massive' : 'intra',
  )
  const isMassive = intra && provider === 'massive'
  const { data, error } = useData(
    intra && (!isMassive || state.massive?.configured) ? provider : '',
    s,
    isMassive ? state.massive?.version : 0,
  )
  const selector = intra && (
    <select aria-label="Intraday source" value={provider} onChange={(e) => choose(e.target.value)}>
      <option value="intra">Yahoo</option>
      <option value="massive">Massive</option>
    </select>
  )
  const recent: Quote | undefined = intra ? data : feed[s]
  const [range, setRange] = useState(intra ? '5D' : '6M'),
    [line, setLine] = useState(!intra),
    [compare, setCompare] = useState(''),
    [text, setText] = useState(''),
    [events, setEvents] = useState(true)
  const plot = useRef<HTMLDivElement>(null),
    legend = useRef<HTMLDivElement>(null),
    windowLabel = useRef<HTMLSpanElement>(null)
  const api = useRef<ReturnType<typeof createPlot> | null>(null)
  const [extended, extend] = useState(false)
  const [problem, report] = useState('')
  const history = useData(extended && !intra ? 'history' : '', s)
  const other = useData(extended && compare ? 'history' : '', compare)
  const q = useMemo(() => recent && extendQuote(recent, history.data), [recent, history.data])
  const peer = useMemo(
    () => feed[compare] && extendQuote(feed[compare]!, other.data),
    [feed[compare], other.data],
  )
  const reset = useRef(true),
    waiting = useRef(false)
  function preset(value: string) {
    setRange(value)
    waiting.current = !intra && ['5Y', '10Y'].includes(value) && !history.data
    if (waiting.current) extend(true)
    api.current?.fit(value)
  }
  useLayoutEffect(() => {
    if (!plot.current || !legend.current || !windowLabel.current || !q) return
    const instance = createPlot(plot.current, legend.current, windowLabel.current, intra, () => extend(true))
    api.current = instance
    reset.current = true
    return () => {
      instance.dispose()
      api.current = null
    }
  }, [!!q, s, provider, intra])
  useLayoutEffect(() => {
    if (!q || !api.current) return
    const fit = reset.current || (waiting.current && !!history.data)
    const comparing = api.current.draw(q, peer, line, events, range, fit)
    reset.current = false
    if (history.data) waiting.current = false
    report(peer && !comparing ? 'No shared sessions' : '')
  }, [q, peer, line, events])
  const comparisonStatus =
    compare && (errors[compare] || problem || other.error || (!peer ? 'Loading…' : 'price Δ %'))
  if (!q)
    return (
      <>
        {intra && <div className="tools">{selector}</div>}
        <Empty>
          {isMassive && !state.massive?.configured
            ? 'Set a session key in GSA → Data Connections → Massive Stocks'
            : error || (!intra && errors[s])}
        </Empty>
      </>
    )
  const daily = feed[s],
    day = daily?.bars.at(-1)
  const lookback = daily?.bars.slice(-252) ?? []
  const low = Math.min(...lookback.map((b) => b.l)),
    high = Math.max(...lookback.map((b) => b.h))
  const volumes = lookback
    .slice(-21, -1)
    .map((x) => x.v)
    .filter((n) => n != null)
  const avg = volumes.length === 20 ? volumes.reduce((a, b) => a + b, 0) / 20 : undefined
  const ytd = lookback.length
    ? daily?.bars.findLastIndex((b) => b.date.slice(0, 4) !== day?.date.slice(0, 4))
    : -1
  const periods: [string, number][] = [
    ['1W', 5],
    ['1M', 21],
    ['3M', 63],
    ['6M', 126],
    ['YTD', ytd != null && ytd >= 0 ? daily!.bars.length - 1 - ytd : Infinity],
    ['1Y', 252],
  ]
  const ch = change(q),
    px = last(q)!
  return (
    <div className="chart">
      <div className="quote">
        <button
          title="Toggle watchlist"
          className={watch.includes(s) ? 'starred' : ''}
          aria-label="Toggle watchlist"
          onClick={() => star(s)}
        >
          <Star size={14} fill={watch.includes(s) ? 'currentColor' : 'none'} />
        </button>
        <b>{s}</b>
        <span className="ellipsis">{isMassive ? feed[s]?.name || 'US stock' : q.name}</span>
        <small className="venue">{q.exchange}</small>
        <strong>{num(px, px < 5 ? 4 : 2)}</strong>
        <small>{q.currency}</small>
        <em className={tone(ch)}>
          {signed(px - (q.bars.at(-2)?.c ?? px), px < 5 ? 4 : 2)} &nbsp; {pct(ch)}
          {intra ? ' / bar' : ''}
        </em>
      </div>
      <div className="chart-inner">
        <div className="plot-stack">
          <div className="tools">
            {selector}
            <Tabs
              items={intra ? ['1D', '5D', 'All'] : ['1M', '3M', '6M', 'YTD', '1Y', '2Y', '5Y', '10Y']}
              value={range}
              set={preset}
            />
            <i />
            <button
              className={!line && !compare ? 'chosen' : ''}
              title="Candles"
              onClick={() => {
                setLine(false)
                setCompare('')
              }}
            >
              <CandlestickChart size={15} />
            </button>
            <button title="Line" className={line || compare ? 'chosen' : ''} onClick={() => setLine(true)}>
              <ChartLine size={15} />
            </button>
            {!intra && (
              <>
                <button
                  disabled={!!compare}
                  className={events && !compare ? 'chosen' : ''}
                  onClick={() => setEvents(!events)}
                >
                  Events
                </button>
                <i />
                {compare ? (
                  <button className="blue" onClick={() => setCompare('')}>
                    {compare} · {comparisonStatus} ×
                  </button>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (valid(text.trim()) && text.trim() !== s) {
                        need(text.trim())
                        setCompare(text.trim())
                        setText('')
                      }
                    }}
                  >
                    <input
                      aria-label="Compare symbol"
                      placeholder="+ Compare"
                      value={text}
                      onChange={(e) => setText(e.target.value.toUpperCase())}
                    />
                  </form>
                )}
              </>
            )}
            <span className="spacer" />
            <small>{intra ? '15 MIN · EXT' : '1 DAY'}</small>
          </div>
          <div className="canvas" onDoubleClick={() => preset(range)}>
            <div className="plot-nav" onDoubleClick={(e) => e.stopPropagation()}>
              <button title="Zoom out" onClick={() => api.current?.zoom(1.5)}>
                −
              </button>
              <button title="Reset chart view" onClick={() => preset(range)}>
                Reset
              </button>
              <button title="Zoom in" onClick={() => api.current?.zoom(2 / 3)}>
                +
              </button>
            </div>
            <div className="plot" ref={plot} />
            <div className="legend" ref={legend} />
          </div>
          <div className="source">
            <span className="window-range" ref={windowLabel} /> · {q.source} ·{' '}
            {extended &&
              (!history.data && !history.error
                ? 'Loading earlier bars…'
                : history.error || history.data?.error
                  ? 'Earlier history unavailable · '
                  : null)}
            <span className={stale(q) ? 'dn' : ''}>
              {stale(q) ? 'Stale' : intra || q.partial ? 'Delay unknown' : 'Daily'}
            </span>{' '}
            · {stamp(q.asof)} UTC {isMassive ? '· bar start' : ''} {q.error}
            <a
              href="https://www.tradingview.com/"
              target="_blank"
              rel="noreferrer"
              title="TradingView Lightweight Charts™ © 2026 TradingView, Inc."
            >
              TradingView
            </a>
          </div>
        </div>
        {day && !isMassive && (
          <aside className="facts">
            <h3>
              Session <span>{day.date.slice(5)}</span>
            </h3>
            {Object.entries({
              'Prior close': num(daily?.bars.at(-2)?.c),
              Open: num(day.o),
              High: num(day.h),
              Low: num(day.l),
              Volume: compact(day.v),
              '20D avg': compact(avg),
            }).map(([key, value]) => (
              <div key={key}>
                {key}
                <b>{value}</b>
              </div>
            ))}
            {high > low && (
              <>
                <h3>{lookback.length}D range</h3>
                <div className="extent">
                  <i style={{ left: (100 * (day.c - low)) / (high - low) + '%' }} />
                </div>
                <div className="limits">
                  {num(low)} <span>{num(high)}</span>
                </div>
              </>
            )}
            <h3>Price return</h3>
            {periods.map(([k, n]) => {
              const v = change(daily, n)
              return (
                <div key={k}>
                  {k}
                  <b className={tone(v)}>{pct(v)}</b>
                </div>
              )
            })}
          </aside>
        )}
      </div>
    </div>
  )
}
