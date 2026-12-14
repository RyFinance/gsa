import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assets, bootstrap, capital, panel, type Panel } from '../src/demo.ts'
import { command, type Quote, views } from '../src/model.ts'
import { sum } from '../src/quant.ts'
import { backtest, bills, pairedSimulation, target, weightsOf } from '../src/strategy.ts'
import { drawdowns, performance, project } from '../src/performance.ts'
const base = weightsOf('Balanced')
const near = (x: number, y: number) => assert(Math.abs(x - y) < 1e-7, x + ' vs ' + y)
const fixture = (n: number): Panel => ({
  dates: Array.from({ length: n }, (_, i) => new Date(Date.UTC(2019, 0, 1 + i)).toISOString().slice(0, 10)),
  prices: Array.from({ length: n }, (_, i) =>
    assets.map((_, k) => 100 * Math.exp(0.0003 * i + 0.07 * Math.sin(i / 13 + k) + 0.0001 * k * i)),
  ),
  gaps: Array(n).fill(false),
})
test('performance commands, including P&L, stay independent of the linked symbol', () => {
  for (const v of Object.keys(views)) assert.equal(command(v, 'NVDA').fn, v)
  assert.equal(command('PNL', 'AAPL').fn, 'P&L')
  assert.equal(command('ACTIVE', 'AAPL').fn, 'PERF')
})
test('signal is long-only and uses the prior 126 returns with no execution-day leakage', () => {
  const p = fixture(200)
  p.prices.forEach((row) => row.fill(100))
  p.prices[126][0] = 99
  const w = target(p.prices, base, 127)
  near(w[0], 0.15)
  near(w[bills], 0.25)
  near(sum(w), 1)
  p.prices[127][0] = 200
  assert.deepEqual(target(p.prices, base, 127), w)
  const high = target(p.prices, base, 128)
  assert(high[bills] > 0.8 && high.every((x) => x >= 0))
  assert.throws(() => target(p.prices, base, 126))
})
test('later returns leave past fills and NAV unchanged, costs reconcile and gaps fail closed', () => {
  const p = fixture(300),
    r = backtest(p, base, 127, 299)
  for (let i = 200; i < 300; i++) p.prices[i][0] *= 5
  const changed = backtest(p, base, 127, 299)
  assert.deepEqual(r.nav.slice(0, 73), changed.nav.slice(0, 73))
  assert.deepEqual(r.trades.slice(0, 4), changed.trades.slice(0, 4))
  near(sum(r.trades.map((x) => x.cost)), r.cost)
  near(sum(r.rows.map((x) => x.pnl)), r.nav.at(-1)! - capital)
  assert(r.trades.every((x) => x.signal < x.date))
  assert(r.cost > 0)
  p.gaps[90] = true
  assert.throws(() => backtest(p, base, 127, 299))
})
test('paired hold distribution exactly matches the original DEMO blocks, active reruns the rule', () => {
  const p = fixture(500),
    n = 100
  const factors = p.prices.slice(128).map((row, i) => row.map((x, k) => x / p.prices[127 + i][k]))
  const prior = bootstrap(factors, base, n),
    r = pairedSimulation(p, base, 127, 1, n)
  for (const k of ['p05', 'median', 'p95', 'loss', 'dd05', 'dd10', 'es'] as const) near(r.hold[k], prior[k])
  assert.deepEqual(r, pairedSimulation(p, base, 127, 1, n))
  assert.notEqual(r.hold.es, r.active.es)
})
test('constant relative daily returns match direct replay across all 252 simulated sessions', () => {
  const p = fixture(380)
  p.prices.forEach((row, t) => row.forEach((_, a) => (row[a] = 100 * (a === 0 ? 0.998 : 1) ** t)))
  const actual = backtest(p, base, 127, 379)
  const sim = pairedSimulation(p, base, 127, 1, 40)
  near(sim.active.median, actual.nav.at(-1)! / capital - 1)
  near(sim.active.dd05, drawdowns(actual.nav).dd)
})
test('cost basis, distributions, net attribution and passive returns reconcile without optional feeds', () => {
  const p = fixture(930)
  const q = assets.map(
    ([symbol], k) =>
      ({
        symbol,
        currency: 'USD',
        bars: p.dates.map((date, i) => ({
          date,
          a: p.prices[i][k],
          c: p.prices[i][k] * Math.exp(-i * 0.0001),
        })),
      }) as Quote,
  )
  const r = performance(panel(q), q, 'Balanced', 3)
  assert.equal(r.schedules.length, 21)
  near(r.schedules[0].delta, (r.stats[0].ret - r.stats[1].ret) * capital)
  assert(!r.sectors)
  assert(!r.stats.some((x) => x.name === 'QQQ'))
  const totals = r.active.rows
  near(sum(totals.map((x) => x.pnl)), r.stats[0].ret * capital)
  assert(totals.every((x) => x.income > 0))
  near(sum(r.hold.rows.map((x) => x.pnl)), r.stats[1].ret * capital)
  near(
    r.annual.reduce((v, y) => v * (1 + y.returns[0]), 1),
    1 + r.stats[0].ret,
  )
  assert(r.costs[0].ret > r.costs[1].ret && r.costs[1].ret > r.costs[2].ret)
})
test('drawdowns include initial losses, recovery and unfinished episodes', () => {
  const r = drawdowns([100, 80, 90, 100, 110, 100])
  near(r.dd, -0.2)
  assert.equal(r.episodes[0].recovery, 3)
  assert.equal(r.episodes[1].recovery, undefined)
  assert.equal(r.episodes[1].duration, 1)
})
test('wealth includes end-of-month deposits, inflation and exhausted withdrawals', () => {
  const a = project(1000, 100, 0, 0.1, 1)[0]
  near(a.balance, 2200)
  near(a.real, 2000)
  const b = project(1000, -100, 0, 0, 1)[0]
  near(b.balance, 0)
  near(b.shortfall, 200)
  assert.throws(() => project(1000, 0, -1, 0, 10))
})
