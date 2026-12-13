import test from 'node:test'
import assert from 'node:assert/strict'
import { commonCloses, extendQuote, shiftWindow, startIndex } from '../src/viewport.ts'
import { type Bar, type Quote, defaults } from '../src/model.ts'
import { analysisBook } from '../src/trading/positions.ts'
import { stats, foresight, relay } from '../src/quant.ts'

const day = (date: string, c = 1): Bar => ({ date, t: Date.parse(date), o: c, h: c, l: c, c, a: c, v: 30 })
test('calendar ranges respect leap dates and distinct intraday sessions', () => {
  const b = ['2024-02-28', '2024-02-29', '2024-03-01', '2024-03-31'].map((date) => day(date))
  assert.equal(startIndex(b, '1M'), 1)
  assert.equal(startIndex([...b, b[3], b[3]], '1D'), 3)
  assert.equal(startIndex([day('2023-12-29'), ...b], 'YTD'), 1)
})
test('additional history preserves the right edge for a panned view and follows new bars when current', () => {
  const b = ['2025-01-01', '2025-01-02', '2025-01-03'].map((date) => day(date))
  const all = [day('2024-12-31'), ...b, day('2025-01-06')]
  assert.deepEqual(shiftWindow(b, all, { from: 0, to: 1 }), { from: 1, to: 2 })
  assert.deepEqual(shiftWindow(b, all, { from: 0, to: 2 }), { from: 2, to: 4 })
  const recent = { symbol: 'AAA', bars: b, actions: [] } as unknown as Quote
  const extended = extendQuote(recent, { ...recent, bars: [all[0], day('2025-01-01', 500)] })
  assert.equal(extended.bars.length, 4)
  assert.equal(extended.bars[1].c, 1)
  assert.equal(recent.bars.length, 3)
  assert.equal(extendQuote(recent, { ...recent, symbol: 'BBB' }), recent)
})
test('comparison uses common dates and keeps unmatched sessions blank', () => {
  const b = [day('2025-01-02'), day('2025-01-03'), day('2025-01-06')]
  assert.deepEqual(commonCloses(b, [day('2025-01-02', 10), day('2025-01-06', 20)]), [10, undefined, 20])
})
test('broker analytics require USD cash and supported positions, keep simulator and raw account isolated', () => {
  const s = {
    cash: 750,
    available: 25,
    equity: 950,
    turnover: 100,
    usdStocks: true,
    orders: [],
    positions: [{ symbol: 'AAA', qty: 2, cost: 80 }],
  }
  const b = analysisBook(s, 'test', defaults)!
  assert.equal(b.cash, 750)
  assert.equal(b.broker, true)
  assert.notEqual(b.positions[0], s.positions[0])
  assert.equal(analysisBook({ ...s, cash: undefined }, 'test', defaults), undefined)
  assert.equal(analysisBook({ ...s, usdStocks: false }, 'test', defaults), undefined)
  assert.equal(
    analysisBook({ ...s, positions: [...s.positions, ...s.positions] }, 'test', defaults),
    undefined,
  )
})
test('flat returns and bad closes cannot create fabricated model scores', () => {
  assert.equal(stats([0, 0, 0]).sharpe, undefined)
  const bars = Array.from({ length: 400 }, (_, i) =>
    day(new Date(Date.now() - (399 - i) * 86400000).toISOString().slice(0, 10)),
  )
  const q = { bars, symbol: 'AAA', asof: Date.now() } as Quote
  assert.equal(relay(q, q), undefined)
  bars[33].a = Infinity
  assert.equal(foresight(q, 1), undefined)
})
