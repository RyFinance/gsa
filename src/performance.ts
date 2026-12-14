import { assets, capital, events, type Panel, type Profile } from './demo.ts'
import { groups, type Quote } from './model.ts'
import { complete, cov, dot, mean, quantile, sd, sum } from './quant.ts'
import { backtest, cadence, bills, lookback, pairedSimulation, validWindow, weightsOf } from './strategy.ts'

export const sectorCodes = groups.Sectors.split(' ')
const change = (v: number[]) => v.slice(1).map((x, i) => x / v[i] - 1)
const relative = (a: number[], b: number[]) => a.map((x, i) => x - b[i])
const ratio = (a: number, b: number) => (Math.abs(b) > 1e-12 ? a / b : undefined)
const days = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / 86400000
const last = (a: number[]) => a[a.length - 1]

export function drawdowns(nav: number[]) {
  let peak = 0,
    low = 0
  const episodes: { peak: number; low: number; recovery?: number; depth: number; duration: number }[] = []
  function record(recovery?: number) {
    if (low !== peak)
      episodes.push({
        peak,
        low,
        recovery,
        depth: nav[low] / nav[peak] - 1,
        duration: (recovery ?? nav.length - 1) - peak,
      })
  }
  const underwater = nav.map((x, i) => {
    if (x >= nav[peak]) {
      record(i)
      peak = low = i
    } else if (x < nav[low]) low = i
    return x / nav[peak] - 1
  })
  record()
  episodes.sort((x, y) => x.depth - y.depth)
  return { underwater, episodes, dd: episodes[0]?.depth ?? 0 }
}

function measures(name: string, nav: number[], hold: number[], cash: number[], years: number) {
  const returns = change(nav),
    excess = relative(returns, cash),
    market = relative(hold, cash),
    diff = relative(returns, hold)
  const { dd, episodes, underwater } = drawdowns(nav)
  const ret = last(nav) / nav[0] - 1,
    cagr = (1 + ret) ** (1 / years) - 1
  const beta = ratio(cov(excess, market), cov(market, market))
  const downside = Math.sqrt(mean(excess.map((x) => Math.min(0, x) ** 2)))
  const capture = (up: boolean) => {
    const side = hold.map((x) => (up ? x > 0 : x < 0))
    return ratio(sum(returns.filter((_, i) => side[i])), sum(hold.filter((_, i) => side[i])))
  }
  const vol = sd(returns) * Math.sqrt(252)
  return {
    name,
    nav,
    ret,
    cagr,
    vol,
    dd,
    episodes,
    underwater,
    beta,
    alpha: beta === undefined ? undefined : 252 * (mean(excess) - beta * mean(market)),
    sharpe: ratio(mean(excess) * Math.sqrt(252), sd(excess)),
    sortino: ratio(mean(excess) * Math.sqrt(252), downside),
    calmar: ratio(cagr, -dd),
    info: ratio(mean(diff) * Math.sqrt(252), sd(diff)),
    tracking: sd(diff) * Math.sqrt(252),
    up: capture(true),
    down: capture(false),
    var95: -quantile(returns, 0.05),
    es: -mean([...returns].sort((a, b) => a - b).slice(0, Math.ceil(0.05 * returns.length))),
  }
}

function interval(nav: number[], i: number, j: number) {
  return nav[j] / nav[i] - 1
}
function holdings(p: Panel, w: number[], i: number, j: number) {
  return p.prices.slice(i, j + 1).map((row) => capital * sum(row.map((x, a) => (w[a] * x) / p.prices[i][a])))
}
function eventStudy(p: Panel, base: number[], multiple: number) {
  const end = p.dates.length - 1
  // Fixed anchor independent of requested event. Rebase both running NAVs at each window.
  const anchor = p.dates.indexOf('2018-12-03')
  const running = validWindow(p, anchor, end) ? backtest(p, base, anchor, end, multiple).nav : undefined
  const passive = running ? holdings(p, base, anchor, end) : undefined
  const windows = [...events, ['Last 252 sessions', p.dates[end - 252], p.dates[end]] as const]
  return windows.map(([name, start, finish]) => {
    const i = p.dates.indexOf(start),
      j = p.dates.indexOf(finish)
    if (!validWindow(p, i, j)) return { name, start, finish }
    const a = backtest(p, base, i, j, multiple),
      h = holdings(p, base, i, j)
    const active = last(a.nav) / capital - 1,
      hold = last(h) / capital - 1
    const live =
      running && passive && i >= anchor
        ? {
            active: interval(running, i - anchor, j - anchor),
            hold: interval(passive, i - anchor, j - anchor),
          }
        : undefined
    return {
      name,
      start,
      finish,
      result: {
        active,
        hold,
        live,
        dd: drawdowns(a.nav).dd,
        holdDD: drawdowns(h).dd,
        cost: a.cost,
        spy: p.prices[j][0] / p.prices[i][0] - 1,
      },
    }
  })
}
function column(q: Quote | undefined, dates: string[]) {
  if (q?.currency !== 'USD') return
  const map = new Map(complete(q).map((b) => [b.date, b.a]))
  const v = dates.map((d) => map.get(d) ?? NaN)
  if (v.every((x) => Number.isFinite(x) && x > 0)) return v
}
// Ex-post style analysis of the US equity sleeve. Simplex projection prevents short proxy weights.
export function sectors(quotes: Quote[], dates: string[], spy: number[], exposure: number[][]) {
  const columns = sectorCodes.map((s) =>
    column(
      quotes.find((q) => q.symbol === s),
      dates,
    ),
  )
  if (columns.some((x) => !x)) return
  const factors = columns.map((x) => change(x!)),
    returns = change(spy),
    n = factors.length
  const gram = factors.map((x) => factors.map((y) => dot(x, y))),
    xy = factors.map((x) => dot(x, returns))
  const step = 1 / sum(gram.map((row, i) => row[i]))
  if (!Number.isFinite(step)) return
  let w = factors.map(() => 1 / n)
  for (let k = 0; k < 400; k++) {
    const next = w.map((v, i) => v - step * (dot(gram[i], w) - xy[i]))
    const sorted = [...next].sort((x, y) => y - x)
    let cut = sorted[0] - 1
    for (let i = 1; i < n && sorted[i] > cut; i++) cut += (sorted[i] - cut) / (i + 1)
    w = next.map((x) => Math.max(0, x - cut))
  }
  return sectorCodes.map((symbol, i) => ({
    symbol,
    weight: w[i],
    pnl: w[i] * sum(factors[i].map((x, t) => x * exposure[t][0])),
  }))
}
export const shocks = [
  ['Equity crash', [-30, -30, -35, 5, -12, -25, 5, -15, 5, -40, 0]],
  ['Rates surge', [-10, -10, -12, -15, -10, -18, -8, 5, 6, -20, 0]],
  ['Inflation shock', [-15, -12, -10, -10, -9, -10, 12, 25, 2, -10, 0]],
  ['Liquidity freeze', [-25, -28, -35, -5, -18, -30, -8, -20, 8, -55, 0]],
  ['Broad rally', [20, 18, 22, 2, 7, 16, 0, 8, -3, 35, 0]],
] as const

export function project(start: number, monthly: number, rate: number, inflation: number, years: number) {
  if (
    ![start, monthly, rate, inflation, years].every(Number.isFinite) ||
    start < 0 ||
    rate <= -1 ||
    inflation <= -1 ||
    !Number.isInteger(years) ||
    years < 1 ||
    years > 60
  )
    throw Error('Invalid projection')
  let balance = start,
    flows = 0,
    shortfall = 0
  return Array.from({ length: years }, (_, i) => {
    for (let m = 0; m < 12; m++) {
      balance *= (1 + rate) ** (1 / 12)
      const paid = Math.max(-balance, monthly)
      shortfall += paid - monthly
      balance += paid
      flows += paid
    }
    return {
      year: i + 1,
      flows,
      shortfall,
      balance,
      real: balance / (1 + inflation) ** (i + 1),
      gain: balance - start - flows,
    }
  })
}
export function performance(p: Panel, quotes: Quote[], profile: Profile, years: number, multiple = 1) {
  const base = weightsOf(profile)
  const end = p.dates.length - 1,
    start = end - years * 252
  if (![3, 5, 8].includes(years) || !validWindow(p, start, end))
    throw Error('Need a complete sample plus 127 prior sessions. Try a shorter window.')
  const dates = p.dates.slice(start),
    duration = days(dates[0], dates.at(-1)!) / 365.2425
  const rawMaps = assets.map(
    ([s]) => new Map(quotes.find((q) => q.symbol === s)?.bars.map((b) => [b.date, b.c])),
  )
  const raw = p.dates.map((d) => rawMaps.map((m) => m.get(d)!))
  if (raw.slice(start).some((row) => row.some((x) => !Number.isFinite(x) || x <= 0)))
    throw Error('Missing unadjusted closes for attribution')
  const test = (cost: number) => backtest(p, base, start, end, cost, 'active', raw)
  const a = test(multiple),
    h = backtest(p, base, start, end, multiple, 'hold', raw)
  const reset = backtest(p, base, start, end, multiple, 'reset')
  const prices = p.prices.slice(start)
  const proxy = (k: number) => prices.map((row) => (row[k] * capital) / prices[0][k])
  const spy = proxy(0),
    cash = proxy(bills),
    ief = proxy(3)
  const qqq = column(
    quotes.find((q) => q.symbol === 'QQQ'),
    dates,
  )
  const curves: [string, number[]][] = [
    ['Active', a.nav],
    ['Hold', h.nav],
    ['Rebalance', reset.nav],
    ['SPY', spy],
    ['BIL', cash],
    ['60/40', spy.map((x, i) => 0.6 * x + 0.4 * ief[i])],
  ]
  curves.push(['75% hold', h.nav.map((v, i) => 0.75 * v + 0.25 * cash[i])])
  if (qqq) curves.push(['QQQ', qqq.map((x) => (capital * x) / qqq[0])])
  const stats = curves.map(([name, v]) => measures(name, v, change(h.nav), change(cash), duration))
  const month = dates[end - start].slice(0, 7),
    year = month.slice(0, 4),
    quarter = year + '-' + String(1 + 3 * Math.floor((Number(month.slice(5)) - 1) / 3)).padStart(2, '0')
  const periods = [
    ['Day', dates.length - 2],
    ['MTD', dates.findLastIndex((d) => d < month)],
    ['QTD', dates.findLastIndex((d) => d < quarter)],
    ['YTD', dates.findLastIndex((d) => d < year)],
    ['252 sessions', dates.length - 253],
    [years + 'Y sample', 0],
  ] as const
  const windows = periods.map(([name, k]) => ({
    name,
    start: dates[k],
    returns: stats.map((x) => interval(x.nav, k, dates.length - 1)),
  }))
  const annual = [...new Set(dates.map((d) => d.slice(0, 4)))].reverse().map((y) => {
    const i = Math.max(0, dates.findIndex((d) => d.startsWith(y)) - 1),
      j = dates.findLastIndex((d) => d.startsWith(y))
    return { name: y, start: dates[i], end: dates[j], returns: stats.map((x) => interval(x.nav, i, j)) }
  })
  const series = assets.map((_, i) => change(prices.map((row) => row[i])))
  const correlations = series.map((x) => series.map((y) => ratio(cov(x, y), sd(x) * sd(y))))
  const activeReturns = change(a.nav)
  const variance = cov(activeReturns, activeReturns)
  const riskShare = series.map((r, k) =>
    ratio(
      cov(
        r.map((x, j) => (x * a.exposure[j][k]) / a.nav[j]),
        activeReturns,
      ),
      variance,
    ),
  )
  const costs = [0, 1, 2].map((k) => {
    const run = k === multiple ? a : test(k)
    return {
      multiple: k,
      cost: run.cost,
      ret: last(run.nav) / capital - 1,
      end: last(run.nav),
      delta: last(run.nav) - last(h.nav),
    }
  })
  // Change only the first rebalance date. While waiting, both portfolios hold the same assets.
  const schedules = Array.from({ length: cadence }, (_, i) => {
    const run = i === 0 ? a : backtest(p, base, start, end, multiple, 'active', undefined, i)
    return { offset: i, delta: last(run.nav) - last(h.nav), dd: drawdowns(run.nav).dd }
  })
  const current = a.rows.map((r) => r.value / last(a.nav)),
    held = h.rows.map((r) => r.value / last(h.nav))
  const scenarios = shocks.map(([name, s]) => ({
    name,
    moves: [...s],
    active: dot(current, [...s]) / 100,
    hold: dot(held, [...s]) / 100,
  }))
  return {
    dates,
    years,
    profile,
    multiple,
    stats,
    annual,
    windows,
    costs,
    schedules,
    scenarios,
    correlations,
    riskShare,
    vol: series.map((x) => sd(x) * Math.sqrt(252)),
    active: a,
    hold: h,
    events: eventStudy(p, base, multiple),
    mc: pairedSimulation(p, base, start, multiple),
    sectors: sectors(quotes, dates, spy, a.exposure),
    cashWeight: mean(a.billsWeight),
    duration,
    lookback,
  }
}
export type Performance = ReturnType<typeof performance>
