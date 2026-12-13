export type Route = 'Alpaca Live' | 'Alpaca Paper' | 'IBKR' | 'Questrade'
export type Limits = { order: number; position: number; daily: number; loss: number; symbols: string }
export type Ticket = { symbol: string; side: 'buy' | 'sell'; qty: number; price: number; tif?: 'DAY' | 'IOC' }
export type Order = Ticket & {
  ref: string
  id: string
  filled: number
  average: number
  status: string
  working: boolean
  canCancel: boolean
}
export type Quote = {
  bid: number
  ask: number
  at: number
  instrument: string
  source: string
  open: boolean
}
export type Snapshot = {
  account: string
  equity: number
  cash?: number
  usdStocks?: boolean
  available: number
  turnover: number
  positions: { symbol: string; qty: number; cost: number; mark?: number; value?: number; pnl?: number }[]
  orders: Order[]
  block?: string
}
export interface Venue {
  route: Route
  snapshot(): Promise<Snapshot>
  quote(symbol: string): Promise<Quote>
  lookup?(ref: string): Promise<Order>
  send(ticket: Ticket, ref: string, instrument: string): Promise<void>
  cancel(order: Order): Promise<void>
  close(): void
}
export class Denied extends Error {}
export class Rejected extends Denied {}
export function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Denied(reason)
}
export const message = (error: unknown) =>
  error instanceof Denied
    ? error.message
    : 'Broker request failed. Verify access and reconcile at the broker.'
export const day = (now = Date.now()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' }).format(now)
export const usListing = (exchange: string) =>
  ['NYSE', 'NASDAQ', 'ARCA', 'NYSEARCA', 'AMEX', 'BATS', 'ISLAND', 'NYSEAMERICAN'].includes(exchange)
export const ticker = (s: unknown) => typeof s === 'string' && /^[A-Z]{1,5}$/.test(s)
