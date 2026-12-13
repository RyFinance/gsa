import { type Book, type Feed, type Quote, valuation, stale } from './model.ts'
export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
export const mean = (a: number[]) => sum(a) / a.length
export const dot = (a: number[], b: number[]) => sum(a.map((x, i) => x * b[i]))
export function cov(a: number[], b: number[]) {
  const x = mean(a),
    y = mean(b)
  return sum(a.map((v, i) => (v - x) * (b[i] - y))) / (a.length - 1)
}
export const sd = (a: number[]) => Math.sqrt(cov(a, a))
export const corr = (a: number[], b: number[]) => cov(a, b) / (sd(a) * sd(b))
export function quantile(a: number[], p: number) {
  const sorted = [...a].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(a.length * p) - 1)]
}
export function stats(a: number[]) {
  let wealth = 1,
    peak = 1,
    dd = 0
  for (const r of a) {
    wealth *= 1 + r
    peak = Math.max(peak, wealth)
    dd = Math.min(dd, wealth / peak - 1)
  }
  const vol = sd(a) * Math.sqrt(252),
    loss = a.map((x) => -x),
    tail = [...loss].sort((a, b) => b - a).slice(0, Math.ceil(a.length * 0.05))
  const downside = Math.sqrt(mean(a.map((x) => Math.min(x, 0) ** 2)) * 252)
  return {
    vol,
    dd,
    ret: wealth - 1,
    var95: quantile(loss, 0.95),
    es: mean(tail),
    sharpe: vol > 0 ? (mean(a) * 252) / vol : undefined,
    sortino: downside > 0 ? (mean(a) * 252) / downside : undefined,
  }
}
export const complete = (q: Quote) => (q.partial ? q.bars.slice(0, -1) : q.bars)
// Match both ends of each interval. Never pair different holding periods.
export function align(qs: Quote[], limit = 504) {
  const maps = qs.map((q) => {
    const b = complete(q)
    const m = new Map<string, number>()
    for (let i = 1; i < b.length; i++) {
      const a = b[i - 1],
        z = b[i]
      if (a.a && z.a && a.a > 0 && z.a > 0 && Number.isFinite(z.a / a.a) && a.date < z.date)
        m.set(a.date + '/' + z.date, z.a / a.a - 1)
    }
    return m
  })
  const keys = [...maps[0].keys()].filter((k) => maps.every((m) => m.has(k))).slice(-limit)
  const dates = keys.map((k) => k.split('/')[1])
  return { dates, series: maps.map((m) => keys.map((k) => m.get(k)!)) }
}
export const mix = (series: number[][], w: number[]) =>
  series[0].map((_, i) =>
    dot(
      series.map((col) => col[i]),
      w,
    ),
  )
export function risk(b: Book, feed: Feed) {
  const { nav, rows } = valuation(b, feed)
  if (!rows.length || !nav || rows.some((p) => !['EQUITY', 'ETF'].includes(feed[p.symbol]!.kind))) return
  const qs = rows.map((p) => feed[p.symbol]!)
  const { dates, series } = align(qs, 252)
  if (dates.length < 60) return
  const w = rows.map((p) => p.value! / nav),
    pnl = mix(series, w)
  const matrix = series.map((x, i) => series.map((y, j) => cov(x, y) * 252 * (i === j ? 1 : 0.9)))
  const marginal = matrix.map((row) => dot(w, row)),
    v = dot(marginal, w)
  if (!Number.isFinite(v) || v <= 0) return
  const contributions = marginal.map((x, i) => (w[i] * x) / v)
  const unsafe = qs.some((q) => stale(q) || q.partial || q.bars.at(-1)!.date !== dates.at(-1))
  return {
    nav,
    rows,
    w,
    series,
    dates,
    pnl,
    matrix,
    contributions,
    unsafe,
    forecast: Math.sqrt(v),
    ...stats(pnl),
  }
}
export type Risk = NonNullable<ReturnType<typeof risk>>
export function project(x: number[], caps: number[], total: number) {
  if (sum(caps) < total - 1e-10) throw Error('Position caps infeasible at current cash weight')
  let lo = Math.min(...x) - 1,
    hi = Math.max(...x)
  const at = (t: number) => x.map((y, i) => Math.max(0, Math.min(caps[i], y - t)))
  for (let i = 0; i < 65; i++) {
    let mid = (lo + hi) / 2
    if (sum(at(mid)) > total) lo = mid
    else hi = mid
  }
  return at(hi)
}
export function allocate(b: Book, r: Risk, method = 'Minimum variance') {
  const m = b.rules,
    w = r.w,
    cap = m.maxWeight / 100,
    blocked = m.restricted.split(/[ ,]+/)
  const caps = r.rows.map((p, i) => (blocked.includes(p.symbol) ? Math.min(cap, w[i]) : cap))
  let target: number[]
  const variance = (a: number[]) =>
    dot(
      a,
      r.matrix.map((row) => dot(a, row)),
    )
  if (method === 'Minimum variance') {
    target = project(w, caps, sum(w))
    const step = 1 / Math.max(1e-10, ...r.matrix.map((row) => sum(row.map(Math.abs))))
    for (let k = 0; k < 400; k++) {
      const x = target.map((v, i) => v - step * dot(r.matrix[i], target))
      const next = project(x, caps, sum(w))
      if (next.every((v, i) => Math.abs(target[i] - v) < 1e-10)) {
        target = next
        break
      }
      target = next
    }
  } else {
    const a = w.map((_, i) =>
      method === 'Equal weight' ? 1 : 1 / Math.sqrt(Math.max(1e-10, r.matrix[i][i])),
    )
    target = project(
      a.map((v) => (v * sum(w)) / sum(a)),
      caps,
      sum(w),
    )
  }
  // Check a range of steps toward the target after rounding to shares.
  const used = b.day === new Date().toISOString().slice(0, 10) ? b.traded : 0
  function candidate(scale: number) {
    const trades = r.rows.map((p, i) => Math.trunc(((target[i] - w[i]) * r.nav * scale) / p.px!))
    const value = trades.map((n, i) => n * r.rows[i].px!)
    const gross = sum(value.map(Math.abs)),
      cost =
        (gross * (m.spread / 2 + m.slippage)) / 10000 +
        sum(trades.map((n) => Math.ceil(Math.abs(n) / m.clip))) * m.fee
    const nav = r.nav - cost
    if (nav <= 0) return
    const actual = value.map((a, i) => (r.rows[i].value! + a) / nav)
    const vol = Math.sqrt(variance(actual)),
      benefit = 1.5 * (variance(w) - variance(actual)) * r.nav
    const penalty = gross * 0.001,
      net = benefit - cost - penalty
    const reasons = [
      r.unsafe && 'Stale, partial or misaligned prices',
      actual.some((x) => x > cap + 1e-9) && 'Position limit',
      b.cash - sum(value) - cost < (nav * m.cashFloor) / 100 && 'Cash floor',
      gross * (1 + (m.spread / 2 + m.slippage) / 10000) + used > (m.turnover * nav) / 100 && 'Daily turnover',
      value.some((v) => Math.abs(v) * (1 + (m.spread / 2 + m.slippage) / 10000) > m.maxOrder) && 'Order size',
      vol > m.volTarget / 100 && 'Volatility target',
      (!gross || net <= (m.threshold * r.nav) / 10000) && 'Insufficient net benefit',
    ].filter(Boolean)
    return { trades, actual, gross, cost, penalty, vol, benefit, net, reasons, scale }
  }
  const steps = Array.from({ length: 100 }, (_, i) => candidate((100 - i) / 100)).filter((x) => x != null)
  const choice = steps.filter((x) => !x.reasons.length).sort((a, b) => b.net - a.net)[0] ?? steps[0]
  if (!choice) throw Error('Costs exceed portfolio value')
  return choice
}
export function relay(q: Quote, other: Quote, lag = 1) {
  const {
    series: [a, b],
    dates,
  } = align([q, other])
  if (!Number.isInteger(lag) || lag < 0 || a.length - lag < 100) return
  const x = b.slice(0, b.length - lag),
    y = a.slice(lag),
    cut = Math.floor(x.length * 0.7)
  const train = corr(x.slice(0, cut), y.slice(0, cut)),
    test = corr(x.slice(cut), y.slice(cut))
  const rho = corr(x, y),
    z = Math.atanh(rho),
    se = 1.96 / Math.sqrt(x.length - 3)
  if (![train, test, rho].every(Number.isFinite)) return
  return {
    n: x.length,
    start: dates[lag],
    end: dates.at(-1),
    rho,
    lo: Math.tanh(z - se),
    hi: Math.tanh(z + se),
    train,
    test,
    shift: Math.abs(train - test),
    beta: cov(x, y) / cov(x, x),
  }
}
export function equilibrium(q: Quote, other: Quote) {
  const {
    series: [a, b],
    dates,
  } = align([q, other], 127)
  if (
    a.length < 100 ||
    dates.at(-1) !== complete(q).at(-1)?.date ||
    dates.at(-1) !== complete(other).at(-1)?.date
  )
    return
  const y = a.slice(0, -1),
    x = b.slice(0, -1),
    beta = cov(x, y) / cov(x, x)
  if (!Number.isFinite(beta)) return
  const intercept = mean(y) - beta * mean(x),
    res = y.map((v, i) => v - intercept - beta * x[i])
  const base = complete(q).at(-1)!.c / (1 + a.at(-1)!),
    expected = intercept + beta * b.at(-1)!
  return {
    date: dates.at(-1),
    n: x.length,
    beta,
    expected,
    fair: base * (1 + expected),
    lo: base * (1 + expected + quantile(res, 0.05)),
    hi: base * (1 + expected + quantile(res, 0.95)),
    diff: a.at(-1)! - expected,
  }
}
export function foresight(q: Quote, horizon: number) {
  const bars = complete(q)
  if (
    bars.length < 300 ||
    q.partial ||
    stale(q) ||
    bars.some((b, i) => !b.a || b.a <= 0 || !Number.isFinite(b.a) || (i > 0 && b.date <= bars[i - 1].date)) ||
    ![1, 5, 21].includes(horizon)
  )
    return
  const a = bars.slice(horizon).map((v, i) => v.a! / bars[i].a! - 1)
  const models = [126, 252].map((window) => {
    const fit = (i: number) => {
      // A forecast at index i may only use training outcomes already observed by i.
      const sample = a.slice(i - horizon + 1 - window, i - horizon + 1)
      return { low: quantile(sample, 0.05), mid: quantile(sample, 0.5), high: quantile(sample, 0.95) }
    }
    const tests = []
    for (let i = 252 + horizon - 1; i < a.length; i += horizon) {
      const f = fit(i)
      tests.push({
        hit: Number(a[i] >= f.low && a[i] <= f.high),
        err: Math.abs(f.mid - a[i]),
        zero: Math.abs(a[i]),
      })
    }
    return {
      window,
      ...fit(bars.length - 1),
      coverage: mean(tests.map((o) => o.hit)),
      mae: mean(tests.map((o) => o.err)),
      baseline: mean(tests.map((o) => o.zero)),
      n: tests.length,
    }
  })
  if (models[0].n < 10) return
  return {
    version: 'empirical-1',
    symbol: q.symbol,
    horizon,
    asof: bars.at(-1)!.date,
    base: bars.at(-1)!.a!,
    models,
  }
}
export function replay(q: Quote, other: Quote, bps: number) {
  const {
    series: [a, b],
    dates,
  } = align([q, other])
  if (a.length < 160 || !Number.isFinite(bps) || bps < 0 || bps > 500) return
  const rows = ['Security', 'Benchmark', 'Equal weight', 'Inverse volatility'].map((name, j) => {
    let prev = j === 1 ? 0 : j === 0 ? 1 : 0.5,
      turn = 0
    const net = a.slice(63).map((v, i) => {
      const k = i + 63,
        x = sd(a.slice(i, k)),
        y = sd(b.slice(i, k))
      const w = j === 3 && x + y ? y / (x + y) : j === 2 || j === 3 ? 0.5 : j === 0 ? 1 : 0
      const gross = w * v + (1 - w) * b[k],
        traded = 2 * Math.abs(w - prev)
      turn += traded
      prev = (w * (1 + v)) / (1 + gross)
      return gross - (traded * bps) / 10000
    })
    return { name, ...stats(net), turn }
  })
  return {
    version: 'two-asset-1',
    symbol: q.symbol,
    benchmark: other.symbol,
    bps,
    dates: dates.slice(63),
    series: [a, b],
    rows,
  }
}
