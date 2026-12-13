import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assets, bootstrap, mixes, panel, replayEvent, analyze } from '../src/demo.ts'
import { sum } from '../src/quant.ts'
import { command, type Quote } from '../src/model.ts'
const near = (a: number, b: number) => assert(Math.abs(a - b) < 1e-10, a + ' != ' + b)

test('DEMO resolves without a broker and every profile is fully funded', () => {
  assert.equal(command('DEMO', 'SPY').fn, 'DEMO')
  for (const w of Object.values(mixes)) {
    assert.equal(w.length, assets.length)
    assert(w.every((v) => v >= 0))
    near(sum(w), 100)
  }
})
test('historical replay holds fixed units, uses an initial high water mark and exact endpoints', () => {
  const p = {
    dates: ['a', 'b', 'c'],
    prices: [
      [100, 100],
      [50, 100],
      [100, 110],
    ],
    gaps: [false, false, false],
  }
  const r = replayEvent(p, [0.6, 0.4], 'test', 'a', 'c')!
  near(r.ret, 0.04)
  near(r.dd, -0.3)
  near(r.spy, 0)
  assert.equal(replayEvent(p, [0.6, 0.4], 'test', 'a', 'd'), undefined)
  p.gaps[1] = true
  assert.equal(replayEvent(p, [0.6, 0.4], 'test', 'a', 'c'), undefined)
})
test('bootstrap uses exactly 252 sessions and tracks losses from the starting NAV', () => {
  const factors = Array.from({ length: 252 }, () => [0.999, 1])
  const r = bootstrap(factors, [0.5, 0.5], 40)
  near(r.median, 0.5 * (0.999 ** 252 - 1))
  near(r.dd05, r.median)
  near(r.loss, 1)
  near(r.dd10, 1)
  assert.throws(() => bootstrap(factors, [0.2, 0.2]))
  factors[10][0] = NaN
  assert.throws(() => bootstrap(factors, [0.5, 0.5]))
})
test('joint resampling preserves identical returns and reconciles all risk contributions', () => {
  const factors = Array.from({ length: 756 }, (_, i) => Array(2).fill(1 + 0.02 * Math.sin(i / 4)))
  const a = bootstrap(factors, [0.25, 0.75], 200)
  assert.deepEqual(a, bootstrap(factors, [0.25, 0.75], 200))
  near(a.details[0].p05, a.p05)
  near(a.details[1].share!, 0.75)
  near(sum(a.details.map((x) => x.tail)), a.es)
  near(a.es, sum(a.returns.slice(0, 10)) / 10)
})
test('exclude partial closes and reject a missing adjusted price inside the calibration window', () => {
  const quotes = assets.map(
    ([symbol]) =>
      ({
        symbol,
        currency: 'USD',
        partial: true,
        bars: Array.from({ length: 800 }, (_, i) => ({
          date: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
          a: 100 + i,
        })),
      }) as Quote,
  )
  assert.equal(panel(quotes).dates.length, 799)
  quotes[3].bars[400].a = null
  assert.throws(() => analyze(panel(quotes), 'Balanced', 3), /Incomplete/)
})
