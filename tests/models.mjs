// Exercise the model stack without opening the user's ledger or a broker session.
import assert from 'node:assert/strict'
import { provide } from '../src/providers.ts'
import { fresh } from '../src/model.ts'
import { allocate, equilibrium, foresight, relay, replay, risk, sum } from '../src/quant.ts'
const symbols = ['AAPL', 'NVDA', 'MSFT', 'SPY']
const feed = Object.fromEntries(await Promise.all(symbols.map(async (s) => [s, await provide('daily', s)])))
const book = fresh('QA', 30000)
for (const symbol of symbols) {
  const q = feed[symbol]
  const mark = q.bars.at(-1).c
  book.positions.push({ symbol, qty: Math.max(1, Math.floor(15000 / mark)), cost: mark })
  for (const horizon of [1, 5, 21]) {
    const f = foresight(q, horizon)
    if (q.partial) {
      assert.equal(f, undefined)
      continue
    }
    assert(f, symbol + ' forecast unavailable for ' + horizon)
    for (const m of f.models)
      assert(
        m.n >= 10 &&
          m.low <= m.mid &&
          m.mid <= m.high &&
          m.coverage >= 0 &&
          m.coverage <= 1 &&
          [m.mae, m.baseline].every(Number.isFinite),
      )
    console.log(symbol, f.asof, horizon + ' sessions', f.models[0].n + ' test periods')
  }
  if (symbol === 'SPY') continue
  const pair = relay(q, feed.SPY),
    eq = equilibrium(q, feed.SPY),
    lab = replay(q, feed.SPY, 5)
  assert(pair && Number.isFinite(pair.test))
  assert(eq && Number.isFinite(eq.fair))
  assert(lab?.rows.every((row) => Number.isFinite(row.ret) && Number.isFinite(row.vol)))
}
const r = risk(book, feed)
assert(r && Math.abs(sum(r.contributions) - 1) < 1e-6)
for (const method of ['Minimum variance', 'Inverse volatility', 'Equal weight']) {
  const a = allocate(book, r, method)
  assert(a.trades.every(Number.isInteger) && Number.isFinite(a.net) && Number.isFinite(a.vol))
}
console.log(
  'PASS walk-forward checks, paired estimates, historical replay, risk attribution and three allocation methods',
)
