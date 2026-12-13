import {
  type Book,
  type Feed,
  type Order,
  defaults,
  fresh,
  openOrder,
  stale,
  valid,
  valuation,
  last,
} from './model.ts'
import { parse } from 'csv-parse/sync'
export function requireThat(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg)
}
const money = (x: number) => Math.round(x * 100) / 100
const num = (x: number, min = 0, max = 1e10) => Number.isFinite(x) && x >= min && x <= max
export function importBook(name: string, cash: number, csv: string) {
  requireThat(
    typeof name === 'string' && name.trim() && name.length <= 40 && num(cash),
    'Check account name and nonnegative cash',
  )
  const b = fresh(name, money(cash))
  if (!csv.trim()) return b
  const [header, ...rows] = parse(csv, { bom: true, trim: true, skip_empty_lines: true }) as string[][]
  requireThat(
    header?.join(',').toLowerCase() === 'symbol,qty,cost' && rows.length > 0 && rows.length <= 50,
    'Expected symbol,qty,cost and 1–50 positions',
  )
  for (const [raw, q, c] of rows) {
    const symbol = raw.toUpperCase(),
      qty = Number(q),
      cost = Number(c)
    requireThat(
      valid(symbol) &&
        num(qty, 0.000001, 1e8) &&
        c &&
        num(cost, 0, 1e7) &&
        !b.positions.some((p) => p.symbol === symbol),
      'Invalid or duplicate position ' + raw,
    )
    b.positions.push({ symbol, qty, cost })
  }
  return b
}
export function mandate(b: Book, r: Book['rules']) {
  requireThat(!b.orders.some(openOrder), 'Cancel working orders first')
  for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
    if (key === 'restricted' || key === 'benchmark') continue
    requireThat(
      num(
        r[key],
        ['clip', 'maxOrder', 'maxWeight', 'volTarget'].includes(key) ? 1 : 0,
        ['cashFloor', 'turnover', 'maxWeight'].includes(key) ? 100 : key === 'maxOrder' ? 1e9 : 10000,
      ),
      'Invalid ' + key,
    )
  }
  requireThat(
    Number.isInteger(r.clip) &&
      valid(r.benchmark) &&
      typeof r.restricted === 'string' &&
      r.restricted.split(/[ ,]+/).filter(Boolean).every(valid),
    'Check clip and symbols',
  )
  b.rules = { ...r }
  b.version++
}
export function ticket(b: Book, x: Order, now: number) {
  requireThat(
    valid(x.symbol) &&
      ['BUY', 'SELL'].includes(x.side) &&
      Number.isSafeInteger(x.qty) &&
      num(x.qty, 1, 1e7) &&
      (x.limit === null || num(x.limit, 0.01, 1e7)),
    'Invalid order. Use positive whole shares.',
  )
  requireThat(
    !b.orders.some((o) => openOrder(o) && o.symbol === x.symbol),
    'Cancel existing order for this symbol first',
  )
  const o: Order = {
    id: crypto.randomUUID(),
    symbol: x.symbol,
    side: x.side,
    qty: x.qty,
    limit: x.limit,
    filled: 0,
    status: 'OPEN',
    reason: '',
    created: now,
  }
  b.orders.unshift(o)
  return o
}
export function execute(b: Book, o: Order, prices: Feed, halt: boolean, now = Date.now()) {
  requireThat(openOrder(o), 'Order already closed')
  const reject = (reason: string) => {
    o.status = 'REJECTED'
    o.reason = reason
    return { reason }
  }
  const r = b.rules,
    q = prices[o.symbol],
    buy = o.side === 'BUY',
    sign = buy ? 1 : -1
  if (halt) return reject('Emergency stop engaged')
  if (
    !q ||
    [o.symbol, ...b.positions.map((p) => p.symbol)].some((s) => {
      const m = prices[s]
      return (
        stale(m, now) ||
        !m ||
        m.partial ||
        !(m.fetched <= now && now - m.fetched < 3600000) ||
        !(last(m)! > 0) ||
        m.currency !== 'USD' ||
        !['EQUITY', 'ETF'].includes(m.kind)
      )
    })
  )
    return reject('Need recent completed USD equity or ETF bars for all holdings. Refresh DATA.')
  if (buy && r.restricted.split(/[ ,]+/).includes(o.symbol)) return reject('Restricted instrument')
  const day = new Date(now).toISOString().slice(0, 10)
  if (day !== b.day) {
    b.day = day
    b.traded = 0
  }
  const mark = last(q)!,
    px = Math.round(mark * (1 + (sign * (r.spread / 2 + r.slippage)) / 10000) * 10000) / 10000
  if (!(px >= 0.01)) return reject('Invalid fill price')
  const left = o.qty - o.filled,
    total = money(left * px),
    size = Math.min(r.clip, left),
    amount = money(size * px)
  const p = b.positions.find((p) => p.symbol === o.symbol)
  const { nav } = valuation(b, prices)
  if (!nav || nav <= 0 || !Number.isFinite(nav)) return reject('Unpriced book')
  if (px * o.qty > r.maxOrder) return reject('Maximum order notional')
  if (b.traded + total > (nav * r.turnover) / 100) return reject('UTC day turnover cap')
  if (!buy && (!p || p.qty < left)) return reject('Insufficient shares')
  const fees = Math.ceil(left / r.clip) * r.fee
  if (b.cash - sign * total - fees < 0) return reject('Insufficient cash')
  if (buy && b.cash - total - fees < (nav * r.cashFloor) / 100) return reject('Cash floor')
  if (buy && ((p?.qty ?? 0) + left) * mark > ((nav - fees + left * (mark - px)) * r.maxWeight) / 100)
    return reject('Position cap')
  if (o.limit !== null && sign * (px - o.limit) > 0) {
    o.reason = 'Limit not met'
    return { reason: o.reason, mark }
  }
  b.cash = money(b.cash - sign * amount - r.fee)
  if (buy) {
    if (p) {
      p.cost = (p.cost * p.qty + amount + r.fee) / (p.qty + size)
      p.qty += size
    } else b.positions.push({ symbol: o.symbol, qty: size, cost: (amount + r.fee) / size })
  } else if (p) {
    b.realized = money(b.realized + amount - r.fee - size * p.cost)
    p.qty -= size
    b.positions = b.positions.filter((x) => x.qty > 0)
  }
  b.traded = money(b.traded + amount)
  o.filled += size
  o.status = o.filled === o.qty ? 'FILLED' : 'PARTIAL'
  o.reason = ''
  return { symbol: o.symbol, side: o.side, px, size, mark, asof: q.asof, fee: r.fee, day, source: q.source }
}
