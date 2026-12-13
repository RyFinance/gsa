import { check, ticker, type Ticket, type Limits, type Quote, type Snapshot } from './types.ts'
export function validateLimits(x: Limits): Limits {
  const { order, position, daily, loss, symbols } = x
  check(
    [order, position, daily, loss].every((n) => Number.isSafeInteger(n) && n > 0) &&
      order <= position &&
      order <= daily,
    'Use positive whole dollars. Order cap must fit both position and turnover caps.',
  )
  check(
    typeof symbols === 'string' && symbols.length <= 180 && symbols.split(',').every(ticker),
    'Enter allowed US symbols separated by commas.',
  )
  return { order, position, daily, loss, symbols }
}
export function validateTicket(t: Ticket): Ticket {
  const { symbol, side, qty, price } = t
  check(ticker(symbol) && ['buy', 'sell'].includes(side), 'Use a US stock or ETF symbol and a valid side.')
  check(Number.isSafeInteger(qty) && qty > 0 && qty <= 100000, 'Enter 1 to 100,000 whole shares.')
  check(
    Number.isFinite(price) && price >= 1 && price <= 1000000 && Number(price.toFixed(2)) === price,
    'Limit must be at least $1 with at most two decimals.',
  )
  check(t.tif === undefined || t.tif === 'DAY' || t.tif === 'IOC', 'Unsupported duration.')
  return { symbol, side, qty, price, tif: t.tif || 'DAY' }
}
export function risk(t: Ticket, l: Limits, s: Snapshot, q: Quote, peak: number, now = Date.now()) {
  validateTicket(t)
  validateLimits(l)
  check(!s.block, s.block || 'Account unavailable')
  check(l.symbols.split(',').includes(t.symbol), 'Symbol outside the authorized list.')
  check(q.open && q.instrument, 'Regular session closed or instrument unavailable.')
  check(now - q.at >= -1000 && now - q.at <= 5000, 'Broker quote stale or missing.')
  check(
    Number.isFinite(q.ask) && q.ask >= q.bid && q.bid >= 1 && q.ask / q.bid <= 1.005,
    'Invalid quote or spread exceeds 50 bp.',
  )
  const mid = (q.ask + q.bid) / 2
  check(Math.abs(t.price / mid - 1) <= 0.02, 'Limit outside the 2% price band.')
  check(
    Number.isFinite(peak) && s.equity > 0 && Number.isFinite(s.equity) && peak - s.equity < l.loss,
    'Equity unavailable or daily drawdown reached.',
  )
  check(!s.orders.some((o) => o.working), 'Reconcile or cancel working orders first.')
  const held = s.positions.filter((p) => p.symbol === t.symbol)
  const qty = held[0]?.qty ?? 0
  check(held.length < 2 && Number.isFinite(qty) && qty >= 0, 'Ambiguous or short position.')
  const notional = t.qty * Math.max(t.price, q.ask)
  check(notional <= l.order, 'Order cap exceeded.')
  check(s.turnover >= 0 && s.turnover + notional <= l.daily, 'Daily turnover unavailable or cap exceeded.')
  if (t.side === 'sell') check(qty >= t.qty, 'Insufficient shares. Short sales disabled.')
  else {
    check((qty + t.qty) * Math.max(q.ask, t.price) <= l.position, 'Position cap exceeded.')
    check(
      Number.isFinite(s.available) && s.available >= t.qty * t.price + Math.max(5, notional * 0.005),
      'Insufficient available cash or buying power including reserve.',
    )
  }
  return mid
}
