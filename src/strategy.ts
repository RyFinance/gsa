import { assets, block, capital, horizon, mixes, paths, sampler, type Panel, type Profile } from './demo.ts'
import { dot, mean, quantile, sd, sum } from './quant.ts'

export const bills = assets.length - 1,
  lookback = 127,
  cadence = 21
export const weightsOf = (profile: Profile) => mixes[profile].map((x) => x / 100)
const slip = assets.map(([s]) => (s === 'BTC-USD' ? 24 : 4) / 10000)
const commission = 1 / 10000
export function validWindow(p: Panel, i: number, j: number) {
  return i >= lookback && i < j && j < p.dates.length && !p.gaps.slice(i - lookback + 1, j + 1).some(Boolean)
}
// A target filled at t may only use data through t-1, including the full BTC UTC close.
export function target(prices: number[][], base: number[], t: number) {
  if (t < lookback) throw Error('Need 127 prior closes')
  const prior = prices[t - 1],
    initial = prices[t - lookback]
  const cashGrowth = prior[bills] / initial[bills]
  const returns = []
  for (let i = t - 20; i < t; i++) {
    let r = 0
    for (let a = 0; a < base.length; a++) r += base[a] * (prices[i][a] / prices[i - 1][a] - 1)
    returns.push(r)
  }
  const vol = sd(returns) * Math.sqrt(horizon)
  const scale = vol > 0.1 ? 0.1 / vol : 1
  const w = base.map((x, a) => (a === bills ? 0 : x * scale * (prior[a] / initial[a] < cashGrowth ? 0.5 : 1)))
  w[bills] = 1 - sum(w)
  return w
}
// Solve for the post-cost NAV so the new holdings and both sides of costs use exactly the available capital.
function trade(values: number[], w: number[], multiple: number) {
  const nav = sum(values)
  let net = nav
  for (let k = 0; k < 8; k++) {
    let fee = 0
    for (let a = 0; a < w.length; a++) fee += Math.abs(net * w[a] - values[a]) * (commission + slip[a])
    net = nav - fee * multiple
  }
  return net
}
export function backtest(
  p: Panel,
  base: number[],
  start: number,
  end: number,
  multiple = 1,
  mode: 'active' | 'reset' | 'hold' = 'active',
  raw?: number[][],
  phase = 0,
) {
  if (
    !Number.isInteger(phase) ||
    phase < 0 ||
    phase >= cadence ||
    !validWindow(p, start, end) ||
    ![0, 1, 2].includes(multiple)
  )
    throw Error('Incomplete history or invalid costs')
  const values = base.map((x) => x * capital),
    basis = [...values]
  const ledger = base.map(() => ({ income: 0, realized: 0, slippage: 0, commission: 0, gross: 0 }))
  const trades = []
  const nav = [capital],
    billsWeight: number[] = [],
    exposure: number[][] = []
  for (let t = start; t <= end; t++) {
    if (t > start) {
      for (let a = 0; a < base.length; a++) {
        const factor = p.prices[t][a] / p.prices[t - 1][a]
        const income = raw ? values[a] * (factor - raw[t][a] / raw[t - 1][a]) : 0
        ledger[a].income += income
        basis[a] += income
        values[a] *= factor
      }
    }
    if (t < end && (t - start) % cadence === phase && mode !== 'hold') {
      const w = mode === 'active' ? target(p.prices, base, t) : base
      const net = trade(values, w, multiple)
      const gross = values.map((before, a) => {
        const after = w[a] * net,
          delta = after - before,
          row = ledger[a]
        if (delta < 0) {
          const sold = basis[a] * (-delta / before)
          row.realized += -delta - sold
          basis[a] -= sold
        } else basis[a] += delta
        values[a] = after
        const amount = Math.abs(delta)
        row.gross += amount
        row.slippage += amount * slip[a] * multiple
        row.commission += amount * commission * multiple
        return amount
      })
      if (sum(gross) > 1e-6)
        trades.push({
          date: p.dates[t],
          signal: p.dates[t - 1],
          gross: sum(gross),
          cost: dot(
            gross,
            slip.map((x) => (x + commission) * multiple),
          ),
          bills: w[bills],
        })
    }
    const wealth = sum(values)
    if (t !== start) nav.push(wealth)
    billsWeight.push(values[bills] / wealth)
    exposure.push([...values])
  }
  const rows = ledger.map((r, i) => {
    const unrealized = values[i] - basis[i],
      cost = r.slippage + r.commission
    return { ...r, unrealized, cost, value: values[i], pnl: r.realized + unrealized + r.income - cost }
  })
  return {
    nav,
    trades,
    rows,
    billsWeight,
    exposure,
    cost: sum(rows.map((r) => r.cost)),
    gross: sum(rows.map((r) => r.gross)),
  }
}

function distribution(rows: { ret: number; dd: number }[]) {
  const rets = rows.map((r) => r.ret).sort((x, y) => x - y)
  return {
    p05: quantile(rets, 0.05),
    median: quantile(rets, 0.5),
    p95: quantile(rets, 0.95),
    es: mean(rets.slice(0, Math.ceil(0.05 * rets.length))),
    loss: rets.filter((x) => x < 0).length / rets.length,
    dd10: rows.filter((r) => r.dd <= -0.1).length / rets.length,
    dd05: quantile(
      rows.map((r) => r.dd),
      0.05,
    ),
  }
}
// Same block draws as DEMO. Build simulated prices before calculating any new signals.
export function pairedSimulation(p: Panel, base: number[], first: number, multiple: number, n = paths) {
  const end = p.dates.length - 1
  if (!validWindow(p, first, end) || !Number.isInteger(n) || n < 20 || ![0, 1, 2].includes(multiple))
    throw Error('Invalid simulation window')
  const factors = p.prices.slice(first + 1).map((row, i) => row.map((v, a) => v / p.prices[first + i][a]))
  const draw = sampler(factors.length)
  const levels = p.prices.slice(-lookback - 1)
  for (let i = 0; i < horizon; i++) levels.push(base.map(() => 1))
  const active = [],
    hold = [],
    delta: number[] = []
  for (let i = 0; i < n; i++) {
    let j = 0,
      peakA = 1,
      peakH = 1,
      ddA = 0,
      ddH = 0,
      va = 1,
      vh = 1
    const a = [...base],
      h = [...base]
    for (let t = 0; t < horizon; t++) {
      if (t % block === 0) j = draw()
      if (t % cadence === 0) {
        const w = target(levels, base, t + lookback)
        const net = trade(a, w, multiple)
        for (let k = 0; k < a.length; k++) a[k] = w[k] * net
      }
      const f = factors[j]
      j = (j + 1) % factors.length
      va = vh = 0
      for (let k = 0; k < a.length; k++) {
        levels[t + lookback + 1][k] = levels[t + lookback][k] * f[k]
        va += a[k] *= f[k]
        vh += h[k] *= f[k]
      }
      peakA = Math.max(peakA, va)
      peakH = Math.max(peakH, vh)
      ddA = Math.min(ddA, va / peakA - 1)
      ddH = Math.min(ddH, vh / peakH - 1)
    }
    active.push({ ret: va - 1, dd: ddA })
    hold.push({ ret: vh - 1, dd: ddH })
    delta.push(va - vh)
  }
  const bad = hold
    .map((x, i) => ({ ret: x.ret, gain: delta[i] }))
    .sort((a, b) => a.ret - b.ret)
    .slice(0, Math.ceil(0.05 * n))
  return {
    active: distribution(active),
    hold: distribution(hold),
    win: delta.filter((x) => x > 0).length / n,
    median: quantile(delta, 0.5),
    tailDelta: mean(bad.map((x) => x.gain)),
    n,
    delta,
  }
}
