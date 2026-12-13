import React, { useEffect, useRef, useState } from 'react'
import {
  createChart,
  LineSeries,
  CandlestickSeries,
  HistogramSeries,
  createSeriesMarkers,
  ColorType,
  type Time,
} from 'lightweight-charts'
import { Star, CandlestickChart, ChartLine } from 'lucide-react'
import { type Quote, change, last, stale, valid } from './model.ts'
import { useData, useDesk, Empty, num, pct, signed, tone, compact, stamp, Tabs } from './ui.tsx'
export function Chart({ s, intra }: { s: string; intra: boolean }) {
  const { feed, need, errors, watch, star, state, b } = useDesk()
  const [provider, choose] = useState(state.massive?.configured ? 'massive' : 'intra')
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
  const q: Quote | undefined = intra ? data : feed[s]
  const [range, setRange] = useState(intra ? '5D' : '6M'),
    [line, setLine] = useState(!intra),
    [compare, setCompare] = useState(''),
    [text, setText] = useState(''),
    [events, setEvents] = useState(true)
  const plot = useRef<HTMLDivElement>(null),
    legend = useRef<HTMLDivElement>(null)
  const peer = feed[compare]
  const fills = state.events.filter((e) => e.book === b.id && e.payload.result?.symbol === s)
  useEffect(() => {
    if (!plot.current || !q || !q.bars.length) return
    const chart = createChart(plot.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#171719' },
        textColor: '#9d9da6',
        fontFamily: 'Menlo,monospace',
        fontSize: 11,
        attributionLogo: false,
      },
      grid: { vertLines: { color: '#262629' }, horzLines: { color: '#262629' } },
      rightPriceScale: { borderColor: '#323235', scaleMargins: { top: 0.12, bottom: 0.24 } },
      timeScale: { timeVisible: intra, borderColor: '#323235', rightOffset: 3 },
      crosshair: { mode: 0 },
    })
    const n: Record<string, number> = {
      '1D': 64,
      '5D': 400,
      '1M': 22,
      '3M': 64,
      '6M': 126,
      '1Y': 252,
      '2Y': 506,
    }
    const bars =
      intra && range === '1D' ? q.bars.filter((x) => x.date === q.bars.at(-1)?.date) : q.bars.slice(-n[range])
    const time = (x: (typeof bars)[number]) => (intra ? Math.floor(x.t / 1000) : x.date) as Time
    const up = '#49bd8e',
      down = '#f3777c'
    const candles = !line && !compare
    const series = candles
      ? chart.addSeries(CandlestickSeries, {
          upColor: up,
          downColor: down,
          wickUpColor: up,
          wickDownColor: down,
          borderVisible: false,
        })
      : chart.addSeries(LineSeries, { color: '#87aafa', lineWidth: 2, priceLineColor: '#697d9c' })
    const precision = q.currency === 'USD' && bars[0].c > 1 ? 2 : 4
    series.applyOptions({ priceFormat: { type: 'price', precision, minMove: 10 ** -precision } })
    const source = new Map(bars.map((x) => [time(x), x]))
    const vol = chart.addSeries(HistogramSeries, {
      priceScaleId: 'vol',
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false,
    })
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
    vol.setData(
      bars
        .filter((x) => x.v != null)
        .map((x) => ({ time: time(x), value: x.v!, color: x.c >= x.o ? '#344c51' : '#523942' })),
    )
    if (compare && peer) {
      const map = new Map(peer.bars.map((x) => [x.date, x]))
      const common = bars.filter((x) => map.has(x.date))
      if (common.length) {
        const other = chart.addSeries(LineSeries, { color: '#e2bf82', lineWidth: 2 })
        series.setData(common.map((x) => ({ time: time(x), value: (x.c / common[0].c - 1) * 100 })))
        other.setData(
          common.map((x) => ({
            time: time(x),
            value: (map.get(x.date)!.c / map.get(common[0].date)!.c - 1) * 100,
          })),
        )
      }
    } else if (!compare) {
      series.setData(
        bars.map((x) => ({ time: time(x), open: x.o, high: x.h, low: x.l, close: x.c, value: x.c })),
      )
      if (events && !intra) {
        const markers = bars.flatMap((x) => {
          const action = q.actions.find((a) => a.date === x.date)
          const fill = fills.find((f) => f.payload.result.day === x.date)
          return action || fill
            ? [
                {
                  time: time(x),
                  position: 'aboveBar' as const,
                  shape: 'circle' as const,
                  color: '#c7b5ec',
                  size: 0.6,
                  text: fill?.payload.result.side || action?.type[0],
                },
              ]
            : []
        })
        createSeriesMarkers(series, markers)
      }
    }
    function show(x: (typeof bars)[number]) {
      if (x && legend.current)
        legend.current.textContent =
          (intra ? stamp(x.t) + ' UTC' : x.date) +
          '   O ' +
          num(x.o, precision) +
          '   H ' +
          num(x.h, precision) +
          '   L ' +
          num(x.l, precision) +
          '   C ' +
          num(x.c, precision) +
          '   Vol ' +
          compact(x.v)
    }
    show(bars.at(-1)!)
    chart.subscribeCrosshairMove((p) => show(source.get(p.time!) ?? bars.at(-1)!))
    chart.timeScale().fitContent()
    return () => chart.remove()
  }, [q, range, peer, compare, line, events, fills.length])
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
              items={intra ? ['1D', '5D'] : ['1M', '3M', '6M', '1Y', '2Y']}
              value={range}
              set={setRange}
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
                <button className={events ? 'chosen' : ''} onClick={() => setEvents(!events)}>
                  Events
                </button>
                <i />
                {compare ? (
                  <button className="blue" onClick={() => setCompare('')}>
                    {compare} · {errors[compare] || 'price Δ %'} ×
                  </button>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (valid(text)) {
                        need(text)
                        setCompare(text)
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
          <div className="canvas">
            <div className="plot" ref={plot} />
            <div className="legend" ref={legend} />
          </div>
          <div className="source">
            {q.source} ·{' '}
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
