import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { command, defaults, type Order, type Quote, valuation, stale } from '../src/model.ts'
import { Store } from '../src/store.ts'
import { importBook, mandate, ticket, execute } from '../src/broker.ts'
import {
  align,
  stats,
  project,
  sum,
  risk,
  allocate,
  cov,
  foresight,
  relay,
  replay,
  equilibrium,
} from '../src/quant.ts'
import { normalize } from '../src/providers.ts'
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b)
const now = Date.now()
function quote(px = 100, symbol = 'AAA', n = 1): Quote {
  const bars = Array.from({ length: n }, (_, i) => {
    const t = now - 86400000 * (n - i - 1),
      c = px + (symbol === 'AAA' ? Math.sin(i) * 2 : Math.cos(i) * 0.4)
    return { date: new Date(t).toISOString().slice(0, 10), t, o: c, h: c, l: c, c, v: 5, a: c }
  })
  return {
    symbol,
    exchange: 'TEST',
    kind: 'EQUITY',
    name: 'Test',
    zone: 'UTC',
    currency: 'USD',
    source: 'Unit test',
    bars,
    actions: [],
    asof: now,
    fetched: now,
  }
}
function fixture(cash = 10000) {
  const b = importBook('Test', cash, '')
  mandate(b, { ...defaults, spread: 0, slippage: 0, fee: 1, clip: 2 })
  return b
}
const buy = { symbol: 'AAA', side: 'BUY', qty: 3, limit: null } as Order
test('terminal grammar, aliases and invalid functions', () => {
  assert.deepEqual(command('nvda us Equity gp <GO>', 'SPY'), { symbol: 'NVDA', fn: 'GP' })
  assert.equal(command('cn', 'AAPL').symbol, 'AAPL')
  assert.equal(command('cn', 'AAPL').fn, 'NEWS')
  assert.equal(command('BTC-USD', 'MSFT').fn, 'GP')
  assert.throws(() => command('NVDA BAD', 'SPY'))
  assert.throws(() => command('../foo', 'SPY'))
})
test('cash, cost and P&L across clips and partial sale', () => {
  const b = fixture(),
    o = ticket(b, buy, now)
  execute(b, o, { AAA: quote() }, false, now)
  assert.equal(o.status, 'PARTIAL')
  assert.equal(b.cash, 9799)
  execute(b, o, { AAA: quote() }, false, now)
  assert.equal(o.status, 'FILLED')
  assert.equal(b.cash, 9698)
  near(b.positions[0].cost, 302 / 3)
  const sell = ticket(b, { ...buy, side: 'SELL', qty: 2 }, now)
  execute(b, sell, { AAA: quote(110) }, false, now)
  assert.equal(b.cash, 9917)
  assert.equal(b.realized, 17.67)
  assert.equal(valuation(b, { AAA: quote(110) }).nav, 10027)
  assert.throws(() => execute(b, o, { AAA: quote() }, false, now))
})
test('CSV rejects duplicates and negatives, no partial NAV', () => {
  const csv = 'symbol,qty,cost\nAAA,1.5,20\nBBB,1,30'
  const b = importBook('Test', 1, csv)
  assert.equal(valuation(b, { AAA: quote() }).nav, undefined)
  assert.equal(valuation(b, { AAA: quote(), BBB: { ...quote(), currency: 'CAD' } }).nav, undefined)
  assert.throws(() => importBook('X', 0, csv + '\nAAA,3,5'))
  assert.throws(() => importBook('X', 0, csv.replace('1.5', '-4')))
  assert.throws(() => importBook('X', -1, ''))
})
test('limit not crossed, duplicate and invalid mandate do not fill', () => {
  const b = fixture(),
    o = ticket(b, { ...buy, limit: 99 }, now)
  execute(b, o, { AAA: quote() }, false, now)
  assert.equal(o.status, 'OPEN')
  assert.equal(b.cash, 10000)
  assert.throws(() => ticket(b, buy, now))
  assert.throws(() => mandate(b, defaults))
  o.status = 'CANCELED'
  assert.throws(() => mandate(b, { ...defaults, turnover: 101 }))
  assert.throws(() => ticket(b, { ...buy, qty: 1.5 }, now))
})
test('fail closed on stale, missing, non-USD, partial, disconnected, future and cache errors', () => {
  for (const q of [
    undefined,
    { ...quote(), asof: now - 97 * 3600000 },
    { ...quote(), asof: now + 3600000 },
    { ...quote(), fetched: now - 3600001 },
    { ...quote(), partial: true },
    { ...quote(), currency: 'CAD' },
    { ...quote(), error: 'timeout' },
    { ...quote(), kind: 'INDEX' },
  ]) {
    const b = fixture(),
      o = ticket(b, buy, now)
    execute(b, o, { AAA: q }, false, now)
    assert.equal(o.status, 'REJECTED')
    assert.equal(b.cash, 10000)
  }
})
test('cap, turnover, cash, restricted list and stop checks', () => {
  for (const patch of [
    { maxWeight: 1 },
    { maxOrder: 30 },
    { turnover: 1 },
    { cashFloor: 99 },
    { restricted: 'AAA BBB' },
    {},
  ]) {
    const b = fixture()
    mandate(b, { ...b.rules, ...patch })
    const o = ticket(b, buy, now)
    execute(b, o, { AAA: quote() }, !Object.keys(patch).length, now)
    assert.equal(o.status, 'REJECTED')
    assert.equal(b.cash, 10000)
  }
  const b = fixture(),
    o = ticket(b, { ...buy, side: 'SELL' }, now)
  execute(b, o, { AAA: quote() }, false, now)
  assert.equal(o.status, 'REJECTED')
})
test('atomic ledger restart, stale revisions, duplicate requests and kill switch', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gsa-')),
    path = join(dir, 'test.sqlite')
  let db = new Store(path)
  try {
    const book = db.state().books[0].id
    db.write('cache', 'daily:AAA', quote())
    const save = { book, id: 'mandate1', kind: 'mandate', rules: fixture().rules, rev: 0 }
    db.act(save)
    const x = { book, ...buy, id: 'partial1', kind: 'order', rev: 1, price: 0.01 }
    const r = db.act(x)
    assert.equal(r.books[0].orders[0].status, 'PARTIAL')
    assert.equal(r.books[0].cash, 99799)
    db.db.close()
    db = new Store(path)
    assert.equal(db.act(x).events.length, 2)
    assert.throws(() => db.act({ ...x, qty: 1 }))
    assert.throws(() => db.act({ ...x, id: 'neworder' }))
    const halt = db.act({ book, id: 'killstop', kind: 'stop', cancel: true })
    assert.equal(halt.books[0].orders[0].status, 'CANCELED')
    db.db.close()
    db = new Store(path)
    assert.equal(db.state().halt, true)
    assert.equal(db.state().books[0].positions[0].qty, 2)
  } finally {
    db.db.close()
    rmSync(dir, { recursive: true })
  }
})
test('failed refresh preserves timestamp, marks stale, and refuses to create missing values', async () => {
  const db = new Store(':memory:'),
    fail = async () => {
      throw Error('offline')
    }
  const c = await db.load('daily', 'AAA', true, async () => quote())
  const err = await db.load('daily', 'AAA', true, fail)
  assert.equal(c.fetched, err.fetched)
  assert.equal(err.error, 'offline')
  assert.ok(stale(err))
  await assert.rejects(db.load('daily', 'BBB', true, fail))
  db.db.close()
})
test('bad and mismatched provider responses fail', () => {
  assert.throws(() => normalize({}, 'AAPL'))
  assert.throws(() => normalize({ chart: { result: [{ meta: { symbol: 'MSFT' } }] } }, 'AAPL'))
})
test('historical VaR, tail, sample covariance and compounded drawdown', () => {
  const r = stats([-0.1, -0.2, ...Array(18).fill(0.01)])
  near(r.var95, 0.1)
  near(r.es, 0.2)
  near(r.dd, -0.28)
  near(cov([1, 2, 3], [2, 4, 6]), 2)
})
test('pairing excludes skipped sessions and incomplete bars', () => {
  const q = quote(100, 'AAA', 6),
    p = structuredClone(q)
  p.bars.splice(2, 1)
  p.partial = true
  assert.equal(align([q, p]).dates.length, 2)
  assert.equal(risk(importBook('Test', 1000, 'symbol,qty,cost\nAAA,1,5'), { AAA: q }), undefined)
})
test('projection respects budget, cap, and infeasibility', () => {
  const v = project([0.2, 0.8], [0.6, 0.6], 1)
  near(v[0], 0.4)
  near(v[1], 0.6)
  assert.throws(() => project([1], [0.8], 1))
})
test('risk decomposition, cost-sensitive proposal, no trade, reproducibility', () => {
  const b = importBook('Test', 30000, 'symbol,qty,cost\nAAA,380,50\nBBB,100,50')
  b.rules.maxWeight = 80
  b.rules.volTarget = 50
  b.rules.threshold = 0
  const feed = { AAA: quote(100, 'AAA', 300), BBB: quote(100, 'BBB', 300) }
  const r = risk(b, feed)!
  near(sum(r.contributions), 1)
  assert.equal(r.unsafe, false)
  const a = allocate(b, r)
  assert.deepEqual(a, allocate(b, r))
  assert.ok(a.gross > 0)
  assert.ok(a.gross <= r.nav * 0.25)
  assert.ok(a.vol < r.forecast)
  assert.ok(a.net < a.benefit)
  b.rules.threshold = 10000
  assert.ok(allocate(b, r).reasons.includes('Insufficient net benefit'))
})
test('forecast abstention, historical tests, lead-lag holdout, replay and explanatory fit', () => {
  const q = quote(100, 'AAA', 501),
    p = quote(100, 'BBB', 501)
  assert.equal(foresight(quote(), 1), undefined)
  assert.equal(foresight({ ...q, error: 'stale' }, 1), undefined)
  const f = foresight(q, 5)!
  assert.ok(f.models.every((m) => m.low <= m.mid && m.mid <= m.high && m.n > 20))
  assert.equal(relay(q, p)!.n, 499)
  assert.equal(equilibrium(q, p)!.n, 126)
  assert.ok(replay(q, p, 50)!.rows[2].ret < replay(q, p, 0)!.rows[2].ret)
})

test('forecast is verified before display and first score survives a data revision', () => {
  const db = new Store(':memory:')
  try {
    const book = db.state().books[0].id
    const q = quote(100, 'AAA', 501)
    const report = foresight(q, 1)!
    db.write('cache', 'daily:AAA', q)
    assert.throws(() => db.act({ book, id: 'forged001', kind: 'forecast', report: { ...report, base: 1 } }))
    db.act({ book, id: 'predict01', kind: 'forecast', report })
    assert.equal(db.state().events[0].score, null)
    const prior = q.bars.at(-1)!
    const t = now + 86400000
    q.bars.push({ ...prior, t, date: new Date(t).toISOString().slice(0, 10), a: prior.a! * 1.1 })
    q.partial = true
    db.evaluate(q)
    assert.equal(db.state().events[0].score, null)
    q.partial = false
    db.evaluate(q)
    near(db.state().events[0].score.realized, 0.1)
    q.bars.at(-1)!.a = 1
    db.evaluate(q)
    near(db.state().events[0].score.realized, 0.1)
  } finally {
    db.db.close()
  }
})

import { Massive, stockBars } from '../src/massive.ts'
test('imported holdings default to read-only, including service calls', () => {
  const db = new Store(':memory:')
  try {
    const book = db.state().books[0].id
    const state = db.act({
      book,
      id: 'snapshot-1',
      kind: 'import',
      csv: 'symbol,qty,cost\nAAA,10,100',
      name: 'My holdings',
      cash: 1000,
    })
    const current = state.books.find((b) => b.snapshot)
    assert.ok(current)
    assert.throws(
      () => db.act({ ...buy, book: current.id, id: 'order-02', kind: 'order', rev: current.rev }),
      /read-only/,
    )
    assert.equal(db.state().events.length, 1)
  } finally {
    db.db.close()
  }
})
test('Massive authenticates in the header, validates responses, and forgets the session', async () => {
  const source = new Massive()
  await assert.rejects(source.get('AAA'), /session key/)
  const bar = { o: 100, h: 105, l: 98, c: 102, t: now - 900000, v: 45 }
  const raw = { ticker: 'AAA', results: [bar, { ...bar, t: now - 1, c: 300 }] }
  assert.throws(() => stockBars(raw, 'BBB'))
  source.configure('test-value')
  const q = await source.get('AAA', async (url, opts) => {
    assert.ok(String(url).startsWith('https://api.massive.com/v2/aggs/ticker/AAA/range/15/minute/'))
    assert.ok(!String(url).includes('test-value'))
    assert.equal(new Headers(opts?.headers).get('Authorization'), 'Bearer test-value')
    return Response.json(raw)
  })
  assert.equal(q.bars.length, 1)
  assert.equal(q.bars[0].a, null)
  assert.equal(q.bars[0].c, 102)
  assert.ok(!JSON.stringify(q).includes('test-value'))
  source.configure('')
  await assert.rejects(source.get('AAA'), /session key/)
})
