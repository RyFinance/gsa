import {
  check,
  day,
  Denied,
  Rejected,
  usListing,
  type Ticket,
  type Order,
  type Venue,
  type Snapshot,
} from './types.ts'

async function request(url: string, headers: Record<string, string>, method = 'GET', payload?: unknown) {
  const response = await fetch(url, {
    method,
    headers: { ...headers, 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    body: payload ? JSON.stringify(payload) : undefined,
  })
  if (method === 'POST' && response.status === 403)
    throw new Rejected('Order forbidden by Alpaca. Verify buying power and trading permissions.')
  check(response.ok, 'Broker returned HTTP ' + response.status + '. Check permissions and order status.')
  return response.status === 204 ? null : response.json()
}
const normalize = (o: any): Order => ({
  id: o.id,
  ref: o.client_order_id,
  symbol: o.symbol,
  side: o.side,
  qty: Number(o.qty),
  price: Number(o.limit_price),
  average: Number(o.filled_avg_price),
  filled: Number(o.filled_qty),
  status: o.status,
  tif: o.time_in_force === 'ioc' ? 'IOC' : 'DAY',
  working: !['filled', 'canceled', 'expired', 'rejected', 'replaced'].includes(o.status),
  canCancel: true,
})
export function alpaca(paper: boolean, key: string, secret: string): Venue {
  check(!!key && !!secret, 'Both credentials are required.')
  const base = paper ? 'https://paper-api.alpaca.markets' : 'https://api.alpaca.markets'
  const headers = { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret }
  const api = (path: string, method?: string, body?: unknown) =>
    request(base + '/v2/' + path, headers, method, body)
  return {
    route: paper ? 'Alpaca Paper' : 'Alpaca Live',
    async snapshot() {
      const [a, p, history, open, fills] = await Promise.all([
        api('account'),
        api('positions'),
        api('orders?status=all&limit=500'),
        api('orders?status=open&limit=500'),
        api('account/activities/FILL?date=' + day() + '&page_size=100'),
      ])
      check(typeof a.id === 'string' && a.id && a.currency === 'USD', 'USD account required.')
      const orders = [
        ...new Map<string, Order>([...history, ...open].map((o) => [o.id, normalize(o)])).values(),
      ]
      let turnover = 0,
        sales = 0
      for (const f of fills) {
        check(f.qty > 0 && f.price > 0 && ['buy', 'sell'].includes(f.side), 'Unrecognized execution.')
        turnover += f.qty * f.price
        if (f.side === 'sell') sales += f.qty * f.price
      }
      const today = orders.filter((o) =>
        history.some((v: any) => v.id === o.id && day(Date.parse(v.created_at)) === day()),
      )
      const executed = today.reduce((n, o) => n + o.filled * o.average, 0)
      const block =
        !Array.isArray(open) || !Array.isArray(history) || !Array.isArray(fills)
          ? 'Incomplete broker response.'
          : a.status !== 'ACTIVE' ||
              a.trading_blocked !== false ||
              a.account_blocked !== false ||
              a.trade_suspended_by_user
            ? 'Trading restricted by broker.'
            : fills.length >= 100 || open.length >= 500 || today.length >= 500
              ? 'Order or fill history truncated.'
              : !Number.isFinite(executed) || executed > turnover + 0.01
                ? 'Waiting for fill reconciliation.'
                : p.some((v: any) => v.asset_class !== 'us_equity' || !(Number(v.qty) >= 0))
                  ? 'Requires a long-only US equity portfolio.'
                  : undefined
      return {
        account: a.id,
        equity: +a.equity,
        cash: a.cash == null ? undefined : Number(a.cash),
        usdStocks: p.every((v: any) => v.asset_class === 'us_equity' && Number(v.qty) > 0),
        available: Math.min(
          +a.cash - sales,
          +a.buying_power,
          Number(a.non_marginable_buying_power ?? a.buying_power),
        ),
        turnover,
        orders,
        positions: p.map((v: any) => ({
          symbol: v.symbol,
          qty: +v.qty,
          cost: +v.avg_entry_price,
          mark: v.current_price == null ? undefined : +v.current_price,
          value: v.market_value == null ? undefined : +v.market_value,
          pnl: v.unrealized_pl == null ? undefined : +v.unrealized_pl,
        })),
        block,
      }
    },
    async quote(symbol) {
      const [clock, asset, data] = await Promise.all([
        api('clock'),
        api('assets/' + symbol),
        request(
          'https://data.alpaca.markets/v2/stocks/quotes/latest?symbols=' + symbol + '&feed=iex',
          headers,
        ),
      ])
      check(
        asset.symbol === symbol &&
          asset.id &&
          asset.status === 'active' &&
          asset.tradable === true &&
          asset.class === 'us_equity' &&
          usListing(asset.exchange),
        'Ineligible listing.',
      )
      const q = data.quotes?.[symbol]
      check(q, 'Missing IEX quote.')
      return {
        instrument: asset.id,
        source: 'Alpaca IEX',
        bid: +q.bp,
        ask: +q.ap,
        at: Date.parse(q.t),
        open: clock.is_open === true && Math.abs(Date.now() - Date.parse(clock.timestamp)) <= 5000,
      }
    },
    async lookup(ref) {
      return normalize(await api('orders:by_client_order_id?client_order_id=' + encodeURIComponent(ref)))
    },
    async send(t, ref) {
      const o = await api('orders', 'POST', {
        client_order_id: ref,
        symbol: t.symbol,
        side: t.side,
        type: 'limit',
        time_in_force: t.tif === 'IOC' ? 'ioc' : 'day',
        qty: String(t.qty),
        limit_price: t.price.toFixed(2),
        extended_hours: false,
      })
      check(o?.client_order_id === ref && o.id, 'Missing broker acknowledgement.')
    },
    async cancel(o) {
      await api('orders/' + encodeURIComponent(o.id), 'DELETE')
    },
    close() {
      headers['APCA-API-KEY-ID'] = ''
      headers['APCA-API-SECRET-KEY'] = ''
    },
  }
}
export function questrade(account: string, token: string, server: string): Venue {
  check(
    /^\d{4,16}$/.test(account) && !!token && /^https:\/\/api\d+\.iq\.questrade\.com\/?$/.test(server),
    'Enter account number, access token and official api_server origin.',
  )
  const headers = { Authorization: 'Bearer ' + token }
  const get = (s: string) => request(server.replace(/\/$/, '') + '/v1/accounts/' + account + '/' + s, headers)
  const blocked = async (): Promise<never> => {
    throw new Denied('Questrade is read-only.')
  }
  return {
    route: 'Questrade',
    async snapshot() {
      const [p, b] = await Promise.all([get('positions'), get('balances')])
      const usd = b.perCurrencyBalances.find((v: any) => v.currency === 'USD')
      return {
        account,
        positions: p.positions.map((v: any) => ({
          symbol: v.symbol,
          qty: +v.openQuantity,
          cost: +v.averageEntryPrice,
        })),
        orders: [],
        turnover: NaN,
        equity: Number(usd?.totalEquity),
        available: Number(usd?.cash),
        block: 'Account data only · USD balances. Position costs in listing currency.',
      }
    },
    quote: blocked,
    send: blocked,
    cancel: blocked,
    close() {
      headers.Authorization = ''
    },
  }
}
