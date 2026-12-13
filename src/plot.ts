import {
  createChart,
  LineSeries,
  CandlestickSeries,
  HistogramSeries,
  createSeriesMarkers,
  ColorType,
  PriceScaleMode,
  type Time,
} from 'lightweight-charts'
import type { Bar, Quote } from './model.ts'
import { commonCloses, startIndex, shiftWindow } from './viewport.ts'
import { compact, num, pct, stamp } from './ui.tsx'

export function createPlot(
  node: HTMLElement,
  legend: HTMLElement,
  windowLabel: HTMLElement,
  intra: boolean,
  more: () => void,
) {
  const chart = createChart(node, {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: '#171719' },
      textColor: '#a6a6ae',
      fontFamily: 'Menlo,monospace',
      fontSize: 11,
      attributionLogo: false,
    },
    grid: { vertLines: { color: '#262629' }, horzLines: { color: '#262629' } },
    rightPriceScale: { borderColor: '#323235', scaleMargins: { top: 0.12, bottom: 0.24 } },
    timeScale: {
      timeVisible: intra,
      secondsVisible: false,
      borderColor: '#323235',
      rightOffset: 2,
      lockVisibleTimeRangeOnResize: false,
      fixLeftEdge: true,
      fixRightEdge: true,
      minBarSpacing: 0.06,
    },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    handleScale: { mouseWheel: true, pinch: true, axisDoubleClickReset: true, axisPressedMouseMove: true },
    crosshair: { mode: 0 },
  })
  const ts = chart.timeScale()
  const price = chart.addSeries(LineSeries, { color: '#92b5ff', lineWidth: 2, priceLineColor: '#637699' })
  const candles = chart.addSeries(CandlestickSeries, {
    upColor: '#49bd8e',
    downColor: '#f3777c',
    wickUpColor: '#49bd8e',
    wickDownColor: '#f3777c',
    borderVisible: false,
    visible: false,
  })
  const second = chart.addSeries(LineSeries, {
    color: '#efbf75',
    lineWidth: 2,
    priceLineVisible: false,
    visible: false,
  })
  const volume = chart.addSeries(HistogramSeries, {
    priceScaleId: 'vol',
    priceFormat: { type: 'volume' },
    lastValueVisible: false,
    priceLineVisible: false,
  })
  volume.priceScale().applyOptions({ scaleMargins: { top: 0.83, bottom: 0 } })
  const lineMarkers = createSeriesMarkers(price, []),
    candleMarkers = createSeriesMarkers(candles, [])
  let bars: Bar[] = [],
    peers: (number | undefined)[] = [],
    base = -1,
    last = -1,
    precision = 2,
    primary = '',
    benchmark = '',
    cursor: number | undefined
  let updating = false
  const time = (b: Bar): Time => (intra ? (Math.floor(b.t / 1000) as Time) : b.date)
  function describe() {
    const i = cursor ?? last,
      x = bars[i]
    if (!x) return
    const when = intra ? stamp(x.t) + ' UTC' : x.date
    if (benchmark) {
      if (base < 0) {
        legend.textContent = 'No shared sessions in this view · pan toward the latest bars'
        return
      }
      const p = peers[i]
      legend.textContent =
        when +
        '   ' +
        primary +
        ' ' +
        (p == null ? '—' : pct(x.c / bars[base].c - 1)) +
        '   ' +
        benchmark +
        ' ' +
        (p == null ? '—' : pct(p / peers[base]! - 1)) +
        '   from ' +
        bars[base].date
    } else
      legend.textContent =
        when +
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
  function visible() {
    const r = ts.getVisibleLogicalRange()
    if (!r || !bars.length || updating) return
    const left = Math.max(0, Math.floor(r.from)),
      right = Math.min(bars.length - 1, Math.ceil(r.to))
    if (!bars[left] || !bars[right]) return
    base = left
    last = right
    if (benchmark) {
      while (base <= right && peers[base] == null) base++
      while (last > left && peers[last] == null) last--
      if (base > right) base = -1
    }
    windowLabel.textContent =
      bars[left].date + ' — ' + bars[right].date + ' · ' + (right - left + 1) + ' bars'
    windowLabel.dataset.from = String(left)
    windowLabel.dataset.to = String(right)
    if (left < 45 && !intra) more()
    describe()
  }
  ts.subscribeVisibleLogicalRangeChange(visible)
  chart.subscribeCrosshairMove((p) => {
    cursor = p.logical == null ? undefined : Math.round(p.logical)
    describe()
  })
  function fit(range: string) {
    if (!bars.length) return
    chart.priceScale('right').applyOptions({ autoScale: true })
    ts.setVisibleLogicalRange({
      from: Math.max(0, Math.min(bars.length - 2, startIndex(bars, range))),
      to: Math.max(1, bars.length - 1),
    })
    visible()
  }
  function zoom(factor: number) {
    const r = ts.getVisibleLogicalRange()
    if (!r) return
    const span = Math.min(bars.length - 1, Math.max(4, (r.to - r.from) * factor))
    const right = Math.min(bars.length - 1, Math.max(span, (r.from + r.to + span) / 2))
    if (span > 0) ts.setVisibleLogicalRange({ from: right - span, to: right })
  }
  function draw(
    q: Quote,
    peer: Quote | undefined,
    line: boolean,
    events: boolean,
    range: string,
    reset: boolean,
  ) {
    const before = ts.getVisibleLogicalRange(),
      old = bars
    updating = true
    bars = q.bars
    primary = q.symbol
    cursor = undefined
    peers = peer ? commonCloses(bars, peer.bars) : []
    benchmark = peer && peers.filter((x) => x != null).length >= 2 ? peer.symbol : ''
    const useLine = line || !!benchmark
    precision = q.kind === 'CURRENCY' || bars.at(-1)!.c < 5 ? 4 : 2
    const priceFormat = { type: 'price' as const, precision, minMove: 10 ** -precision }
    price.applyOptions({ visible: useLine, priceFormat, priceLineVisible: !benchmark })
    candles.applyOptions({ visible: !useLine, priceFormat })
    second.applyOptions({ visible: !!benchmark, priceFormat })
    chart
      .priceScale('right')
      .applyOptions({ mode: benchmark ? PriceScaleMode.Percentage : PriceScaleMode.Normal, autoScale: true })
    // Keep one entry per primary timestamp even if there was no trade on the other exchange.
    volume.setData(
      bars.map((x) =>
        x.v == null
          ? { time: time(x) }
          : { time: time(x), value: x.v, color: x.c >= x.o ? '#344c51' : '#523942' },
      ),
    )
    price.setData(
      useLine
        ? bars.map((x, i) =>
            benchmark && peers[i] == null ? { time: time(x) } : { time: time(x), value: x.c },
          )
        : [],
    )
    candles.setData(
      useLine ? [] : bars.map((x) => ({ time: time(x), open: x.o, high: x.h, low: x.l, close: x.c })),
    )
    second.setData(
      benchmark
        ? bars.map((x, i) => (peers[i] == null ? { time: time(x) } : { time: time(x), value: peers[i]! }))
        : [],
    )
    const actions = new Map(q.actions.map((a) => [a.date, a.type]))
    const marks =
      events && !benchmark && !intra
        ? bars
            .filter((x) => actions.has(x.date))
            .map((x) => ({
              time: time(x),
              position: 'aboveBar' as const,
              shape: 'circle' as const,
              color: '#c7b5ec',
              size: 0.6,
              text: actions.get(x.date)![0],
            }))
        : []
    lineMarkers.setMarkers(useLine ? marks : [])
    candleMarkers.setMarkers(useLine ? [] : marks)
    updating = false
    const keep = before && !reset ? shiftWindow(old, bars, before) : null
    if (keep) ts.setVisibleLogicalRange(keep)
    else fit(range)
    visible()
    return !!benchmark
  }
  return { draw, fit, zoom, dispose: () => chart.remove() }
}
