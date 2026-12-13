import {
  IBApi,
  EventName as E,
  Stock,
  TickByTickDataType,
  LimitOrder,
  OrderAction,
  type Contract,
  type ContractDetails,
  type Order as IBOrder,
} from '@stoqey/ib'
import { check, day, Denied, usListing, type Venue, type Snapshot, type Quote, type Order } from './types.ts'

export function inSession(hours: string, zone: string, now = Date.now()) {
  if (!['US/Eastern', 'America/New_York', 'EST5EDT'].includes(zone)) return false
  const date = day(now).replaceAll('-', '')
  const hhmm = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/New_York',
  })
    .format(now)
    .replace(':', '')
  return hours.split(';').some((range) => {
    const m = /^(\d{8}):(\d{4})-(?:(\d{8}):)?(\d{4})$/.exec(range)
    return m && m[1] === date && (!m[3] || m[3] === date) && m[2] <= hhmm && hhmm < m[4]
  })
}

export async function ibkr(
  account: string,
  port: number,
  ib = new IBApi({ host: '127.0.0.1', port }),
): Promise<Venue> {
  check(
    /^D?U\d+$/.test(account) && [7496, 7497, 4001, 4002].includes(port),
    'Use a U or DU account and a standard local TWS or Gateway port.',
  )
  const client = 73
  let next = -1,
    seq = 100000000,
    failed = '',
    managed = false
  let interrupt: ((e: Error) => void) | undefined
  function stop(reason: string) {
    failed = reason
    interrupt?.(new Denied(reason))
  }
  ib.on(E.disconnected, () => stop('IBKR disconnected. Reconnect and reconcile.'))
  ib.on(E.error, (_err, code) => {
    if (![2104, 2106, 2158, 2107, 2108, 2100].includes(code))
      stop('IBKR message ' + Number(code) + '. Check TWS orders and reconnect.')
  })
  ib.on(E.nextValidId, (id) => {
    next = Math.max(next, id)
  })
  ib.on(E.managedAccounts, (list) => {
    managed = list.split(',').includes(account)
    if (!managed) stop('Account not enabled in TWS.')
  })
  ib.on(E.openOrder, (id) => {
    next = Math.max(next, id + 1)
  })
  ib.on(E.orderStatus, (id) => {
    next = Math.max(next, id + 1)
  })
  const wait = async (
    setup: (done: () => void, listen: (e: E, cb: (...args: any[]) => void) => void) => void,
  ) => {
    check(!failed, failed)
    const clean: (() => void)[] = []
    try {
      await new Promise<void>((resolve, reject) => {
        interrupt = reject
        const timer = setTimeout(
          () => stop('TWS timed out. Verify permissions, market data and connection.'),
          10000,
        )
        clean.push(() => clearTimeout(timer))
        setup(resolve, (event, callback) => {
          ib.on(event as any, callback)
          clean.push(() => ib.off(event, callback))
        })
      })
      check(!failed, failed)
    } finally {
      interrupt = undefined
      clean.forEach((f) => f())
    }
  }
  try {
    await wait((done, on) => {
      const ready = () => {
        if (next >= 0 && managed) done()
      }
      on(E.nextValidId, ready)
      on(E.managedAccounts, ready)
      ib.connect(client)
    })
  } catch (e) {
    ib.disconnect()
    throw e
  }
  const orderIds = new Map<string, number>()
  let stream:
    | {
        id: number
        symbol: string
        details: ContractDetails
        tick?: { bid: number; ask: number; at: number }
      }
    | undefined
  ib.on(E.tickByTickBidAsk, (id, time, bid, ask) => {
    if (stream?.id === id) stream.tick = { bid, ask, at: time * 1000 }
  })
  function healthy() {
    check(!failed && ib.isConnected && managed, failed || 'TWS unavailable.')
  }
  return {
    route: 'IBKR',
    async snapshot() {
      healthy()
      const id = seq++,
        exec = seq++,
        tags: Record<string, number> = {}
      const positions: Snapshot['positions'] = [],
        orders: Order[] = []
      const completedQty = new Map<string, number>()
      const fills = new Map<number, { qty: number; gross: number }>()
      let turnover = 0,
        block = ''
      const record = (n: number, c: Contract, o: IBOrder, status: string, active: boolean) => {
        if (o.account !== account) return
        const id = Number(o.permId)
        if (!Number.isSafeInteger(id) || id <= 0) block = 'Unidentified broker order.'
        if (!active && o.filledQuantity != null) completedQty.set(String(id), o.filledQuantity)
        const old = orders.findIndex((a) => a.id === String(id))
        if (old >= 0) orders.splice(old, 1)
        orders.push({
          id: String(id),
          ref: o.orderRef || '',
          symbol: c.symbol || '',
          side: o.action === 'BUY' ? 'buy' : 'sell',
          qty: Number(o.totalQuantity),
          price: Number(o.lmtPrice),
          filled: 0,
          average: 0,
          tif: o.tif === 'IOC' ? 'IOC' : 'DAY',
          status,
          working: active,
          canCancel: active && o.clientId === client && n >= 0,
        })
        if (active) ids.set(String(id), n)
      }
      const ids = new Map<string, number>()
      try {
        await wait((done, on) => {
          const waiting = new Set([
            E.accountSummaryEnd,
            E.positionEnd,
            E.openOrderEnd,
            E.completedOrdersEnd,
            E.execDetailsEnd,
          ])
          for (const e of waiting)
            on(e, (req) => {
              if ((e === E.accountSummaryEnd && req !== id) || (e === E.execDetailsEnd && req !== exec))
                return
              waiting.delete(e)
              if (!waiting.size) done()
            })
          on(E.accountSummary, (req, a, k, v, ccy) => {
            if (req === id && a === account && ccy === 'USD' && v !== '') tags[k] = Number(v)
          })
          on(E.position, (a, c, qty, cost) => {
            if (a !== account || !qty) return
            if (c.secType !== 'STK' || c.currency !== 'USD' || qty < 0)
              block = 'Requires long-only USD stock holdings.'
            positions.push({ symbol: c.symbol, qty, cost })
          })
          on(E.openOrder, (n, c, o, s) => record(n, c, o, s.status, true))
          on(E.completedOrder, (c, o, s) =>
            record(o.orderId, c, o, s.status, !['Cancelled', 'Filled', 'ApiCancelled'].includes(s.status)),
          )
          on(E.execDetails, (req, c, f) => {
            if (req !== exec || f.acctNumber !== account) return
            if (c.currency !== 'USD' || c.secType !== 'STK' || !(f.shares > 0 && f.price > 0) || !f.permId)
              block = 'Unsupported execution history.'
            const prev = fills.get(f.permId) || { qty: 0, gross: 0 }
            const gross = f.shares * f.price
            fills.set(f.permId, { qty: prev.qty + f.shares, gross: prev.gross + gross })
            turnover += gross
          })
          ib.reqAccountSummary(
            id,
            'All',
            'NetLiquidation,SettledCash,AvailableFunds,BuyingPower,TotalCashValue',
          )
          ib.reqPositions()
          ib.reqCompletedOrders(true)
          ib.reqAllOpenOrders()
          ib.reqExecutions(exec, { acctCode: account })
        })
      } finally {
        if (ib.isConnected) {
          ib.cancelAccountSummary(id)
          ib.cancelPositions()
        }
      }
      healthy()
      for (const o of orders) {
        const fill = fills.get(Number(o.id))
        if (fill) {
          o.filled = fill.qty
          o.average = fill.gross / fill.qty
        }
        if (
          (o.status === 'Filled' && o.filled !== o.qty) ||
          (completedQty.has(o.id) && completedQty.get(o.id) !== o.filled)
        )
          block = 'Execution history incomplete.'
        if (o.canCancel) orderIds.set(o.id, ids.get(o.id)!)
        if (!o.working) o.canCancel = true
      }
      if (
        ![tags.NetLiquidation, tags.SettledCash, tags.AvailableFunds, tags.BuyingPower].every(Number.isFinite)
      )
        block = 'Requires a USD base account with settled cash and buying power data.'
      return {
        account,
        equity: tags.NetLiquidation,
        cash: tags.TotalCashValue,
        usdStocks: !block,
        available: Math.min(tags.SettledCash, tags.AvailableFunds, tags.BuyingPower),
        turnover,
        positions,
        orders,
        block,
      }
    },
    async quote(symbol) {
      healthy()
      if (stream?.symbol !== symbol) {
        if (stream) ib.cancelTickByTickData(stream.id)
        stream = undefined
        const matches: ContractDetails[] = [],
          id = seq++
        await wait((done, on) => {
          on(E.contractDetails, (req, d) => {
            if (req === id) matches.push(d)
          })
          on(E.contractDetailsEnd, (req) => {
            if (req === id) done()
          })
          ib.reqContractDetails(id, new Stock(symbol, 'SMART', 'USD'))
        })
        const d = matches[0],
          c = d?.contract
        check(
          matches.length === 1 &&
            c?.conId &&
            c.symbol === symbol &&
            c.secType === 'STK' &&
            c.currency === 'USD' &&
            usListing(c.primaryExch || ''),
          'No unique eligible US listing.',
        )
        check(inSession(d.liquidHours || '', d.timeZoneId || ''), 'Outside verified liquid hours.')
        stream = { id: seq++, details: d, symbol }
        ib.reqTickByTickData(stream.id, { ...c, exchange: 'SMART' }, TickByTickDataType.BidAsk, 0, false)
      }
      const active = stream
      if (!active.tick || Date.now() - active.tick.at > 4000)
        await wait((done, on) =>
          on(E.tickByTickBidAsk, (id) => {
            if (id === active.id) done()
          }),
        )
      const d = active.details
      healthy()
      check(active.tick, 'No quote.')
      return {
        ...active.tick,
        source: 'TWS bid/ask',
        instrument: String(d.contract.conId),
        open: inSession(d.liquidHours || '', d.timeZoneId || ''),
      }
    },
    async send(t, ref, instrument) {
      healthy()
      const c = stream?.details.contract
      check(c && String(c.conId) === instrument && c.symbol === t.symbol, 'Listing changed.')
      const order = new LimitOrder(
        t.side === 'buy' ? OrderAction.BUY : OrderAction.SELL,
        t.price,
        t.qty,
        true,
      )
      ib.placeOrder(
        next++,
        { ...c, exchange: 'SMART' },
        { ...order, account, orderRef: ref, tif: t.tif || 'DAY', outsideRth: false },
      )
    },
    async cancel(o) {
      healthy()
      const n = orderIds.get(o.id)
      check(n !== undefined && o.canCancel, 'Cancel at TWS.')
      ib.cancelOrder(n)
    },
    close() {
      ib.disconnect()
    },
  }
}
