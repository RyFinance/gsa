import type { Quote } from './model.ts'
import { complete, cov, mean, mix, quantile, sd, sum } from './quant.ts'

export const capital = 100000
export const assets = [
  ['SPY', 'US stocks'],
  ['EFA', 'Developed ex-US'],
  ['EEM', 'Emerging markets'],
  ['IEF', '7–10Y Treasuries'],
  ['HYG', 'High yield'],
  ['VNQ', 'US real estate'],
  ['GLD', 'Gold'],
  ['DBC', 'Commodities'],
  ['UUP', 'US dollar'],
  ['BTC-USD', 'Bitcoin'],
  ['BIL', 'T-bills'],
] as const
export const mixes = {
  Balanced: [30, 10, 5, 15, 5, 5, 10, 5, 3, 2, 10],
  Defensive: [15, 5, 3, 25, 4, 3, 10, 4, 5, 1, 25],
  Growth: [45, 12, 8, 5, 5, 5, 5, 4, 1, 7, 3],
}
export type Profile = keyof typeof mixes
export const events = [
  ['Tariff selloff', '2025-04-02', '2025-04-08'],
  ['First two days', '2025-04-02', '2025-04-04'],
  ['April rebound', '2025-04-08', '2025-04-09'],
  ['Black Friday', '2025-11-26', '2025-11-28'],
  ['Full year 2025', '2024-12-31', '2025-12-31'],
  ['Full year 2022', '2021-12-31', '2022-12-30'],
  ['COVID selloff', '2020-02-19', '2020-03-23'],
] as const

// Price every sleeve on SPY sessions. A Friday to Monday BTC return includes the weekend.
export function panel(quotes: Quote[]) {
  const maps = assets.map(([s]) => {
    const q = quotes.find((q) => q.symbol === s)
    if (!q || q.currency !== 'USD') throw Error('Missing USD history for ' + s)
    const m = new Map<string, number>()
    for (const b of complete(q)) {
      if (b.a && b.a > 0 && Number.isFinite(b.a)) m.set(b.date, b.a)
    }
    if (!m.size) throw Error('No completed adjusted closes for ' + s)
    return m
  })
  const calendar = complete(quotes.find((q) => q.symbol === 'SPY')!).map((b) => b.date)
  const dates = calendar.filter((d) => maps.every((m) => m.has(d)))
  if (dates.length < 253) throw Error('Insufficient common trading dates')
  const prices = dates.map((d) => maps.map((m) => m.get(d)!))
  const previous = new Map(calendar.map((d, i) => [d, calendar[i - 1]]))
  const gaps = dates.map(
    (d, i) =>
      i > 0 && (previous.get(d) !== dates[i - 1] || Date.parse(d) - Date.parse(dates[i - 1]) > 5 * 86400000),
  )
  return { dates, prices, gaps }
}
export type Panel = ReturnType<typeof panel>
export function replayEvent(p: Panel, weights: number[], name: string, start: string, end: string) {
  const i = p.dates.indexOf(start),
    j = p.dates.indexOf(end)
  if (i < 0 || j <= i || p.gaps.slice(i + 1, j + 1).some(Boolean)) return
  let peak = 1,
    dd = 0
  const path = p.prices.slice(i, j + 1).map((prices, k) => {
    const moves = prices.map((v, a) => v / p.prices[i][a] - 1)
    const ret = sum(moves.map((r, a) => r * weights[a]))
    peak = Math.max(peak, 1 + ret)
    dd = Math.min(dd, (1 + ret) / peak - 1)
    return { date: p.dates[i + k], ret, spy: moves[0] }
  })
  const moves = p.prices[j].map((v, a) => v / p.prices[i][a] - 1)
  return { name, start, end, dd, path, moves, ret: path.at(-1)!.ret, spy: moves[0] }
}
export const paths = 10000,
  block = 10,
  horizon = 252
// Paired circular blocks give each observed session equal sampling probability.
// Keep the same sampled dates for every asset and every profile.
export function sampler(size: number) {
  let seed = 20250402
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return Math.floor((seed / 4294967296) * size)
  }
}
export function bootstrap(factors: number[][], weights: number[], n = paths) {
  if (
    !Number.isInteger(n) ||
    n < 20 ||
    factors.length < horizon ||
    !weights.length ||
    weights.some((w) => !Number.isFinite(w) || w < 0) ||
    Math.abs(sum(weights) - 1) > 1e-9 ||
    factors.some((f) => f.length !== weights.length || f.some((x) => !Number.isFinite(x) || x <= 0))
  )
    throw Error('Invalid simulation history or weights')
  const draw = sampler(factors.length)
  const results: { ret: number; dd: number; assets: number[] }[] = []
  for (let i = 0; i < n; i++) {
    const levels = weights.map(() => 1)
    let peak = 1,
      dd = 0,
      nav = 1,
      idx = 0
    for (let t = 0; t < horizon; t++) {
      if (t % block === 0) idx = draw()
      const f = factors[idx]
      idx = (idx + 1) % factors.length
      nav = 0
      for (let a = 0; a < weights.length; a++) {
        levels[a] *= f[a]
        nav += weights[a] * levels[a]
      }
      peak = Math.max(peak, nav)
      dd = Math.min(dd, nav / peak - 1)
    }
    if (!Number.isFinite(nav)) throw Error('Simulation overflow')
    results.push({ ret: nav - 1, dd, assets: levels.map((x) => x - 1) })
  }
  results.sort((a, b) => a.ret - b.ret)
  const tail = results.slice(0, Math.ceil(n * 0.05))
  const returns = results.map((r) => r.ret),
    drawdowns = results.map((r) => r.dd)
  const series = weights.map((_, i) => factors.map((row) => row[i] - 1))
  const pnl = mix(series, weights),
    variance = cov(pnl, pnl)
  const details = weights.map((weight, i) => {
    const moves = results.map((r) => r.assets[i])
    return {
      weight,
      vol: sd(series[i]) * Math.sqrt(horizon),
      share: variance > 0 ? (weight * cov(series[i], pnl)) / variance : undefined,
      loss: moves.filter((r) => r < 0).length / n,
      p05: quantile(moves, 0.05),
      tail: weight * mean(tail.map((r) => r.assets[i])),
    }
  })
  return {
    returns,
    details,
    vol: Math.sqrt(variance * horizon),
    p05: quantile(returns, 0.05),
    median: quantile(returns, 0.5),
    p95: quantile(returns, 0.95),
    loss: returns.filter((r) => r < 0).length / n,
    es: mean(tail.map((x) => x.ret)),
    dd05: quantile(drawdowns, 0.05),
    dd10: drawdowns.filter((x) => x <= -0.1).length / n,
  }
}

export function analyze(p: Panel, profile: Profile, years: number) {
  const weights = mixes[profile].map((x) => x / 100)
  const n = years * horizon,
    first = p.dates.length - 1 - n
  if (![3, 5, 8].includes(years) || first < 0 || p.gaps.slice(first + 1).some(Boolean))
    throw Error('Incomplete calibration window. Try a shorter sample or refresh history.')
  const factors = p.prices.slice(first + 1).map((row, i) => row.map((x, a) => x / p.prices[first + i][a]))
  const end = p.dates.at(-1)!
  const windows = [...events, ['Last 252 sessions', p.dates.at(-253)!, end] as const]
  const history = windows.map(([name, start, finish]) => ({
    name,
    start,
    end: finish,
    result: replayEvent(p, weights, name, start, finish),
  }))
  return { profile, years, start: p.dates[first], end, history, ...bootstrap(factors, weights) }
}
export type Report = ReturnType<typeof analyze>
