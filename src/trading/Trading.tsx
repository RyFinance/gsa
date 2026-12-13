import React, { useState, useEffect } from 'react'
import { num, useDesk, signed, tone, Nav } from '../ui.tsx'
import { Portfolio } from '../portfolio.tsx'
import type { Route } from './types.ts'
import { useBroker, bridge, failure, pending, call, status } from './session.ts'
export function BrokerStatus() {
  const { run } = useDesk()
  const v = useBroker()
  useEffect(() => {
    if (!bridge) return
    void call('state')
    const timer = setInterval(() => call('state'), 2000)
    return () => clearInterval(timer)
  }, [])
  if (!v?.route) return null
  return (
    <>
      <button className={v.mode === 'LIVE' ? 'dn' : ''} onClick={() => run('TRADE')}>
        {status(v)}
      </button>
      {!v.stopped && (
        <button className="danger" onClick={() => call('stop')}>
          Stop trading
        </button>
      )}
    </>
  )
}
const routes: Record<Route, string> = {
  IBKR: 'TWS or IB Gateway · local socket · US listings · client 73',
  'Alpaca Live': 'Live account · Trading API keys · IEX quotes',
  'Alpaca Paper': 'Broker simulation · separate paper keys · IEX quotes',
  Questrade: 'Positions and USD balances · access token and API server',
}
export function Trading({ s, positions = false }: { s: string; positions?: boolean }) {
  const { b, selectBook, state, pick, run } = useDesk()
  const v = useBroker(),
    snap = v?.snapshot
  const [sim, showSim] = useState(false)
  const [route, select] = useState<Route>(state.connections?.alpaca.configured ? 'Alpaca Paper' : 'IBKR')
  const [symbol, setSymbol] = useState(s),
    [side, choose] = useState('buy')
  const [qty, size] = useState(''),
    [price, limit] = useState('')
  const [tif, duration] = useState('DAY')
  const [tab, change] = useState(positions ? 'Positions' : 'Orders')
  useEffect(() => {
    setSymbol(s)
    limit('')
    size('')
  }, [s])
  const q = v?.mark?.symbol === symbol ? v.mark : null
  const connected = !!v?.route
  const dataOnly = (v?.route || route) === 'Questrade'
  const ready = connected && !pending && !v?.busy
  const armed = v?.limits
  const gross = Number(qty) * Number(price)
  const orders = snap?.orders || []
  return (
    <div className="routing">
      <div className="tools">
        <button className={!sim ? 'selected' : ''} onClick={() => showSim(false)}>
          Broker
        </button>
        {!positions && (
          <button className={sim ? 'selected' : ''} onClick={() => showSim(true)}>
            Simulator
          </button>
        )}
        <Nav items={positions ? ['TRADE', 'RISK', 'ALLOC', 'SCEN', 'DEMO'] : ['DEMO']} s={s} />
        <span className="spacer" />
        {connected ? (
          <>
            <b className={v.mode === 'LIVE' ? 'dn' : ''}>{status(v)}</b>
            {!v.stopped && (
              <button className="danger" onClick={() => call('stop')}>
                Stop trading
              </button>
            )}
          </>
        ) : (
          <span>Disconnected</span>
        )}
      </div>
      {sim ? (
        <>
          {state.books.length > 1 && (
            <div className="tools">
              <select
                aria-label="Simulator account"
                value={b.id}
                onChange={(e) => selectBook(e.target.value)}
              >
                {state.books.map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <Portfolio s={s} fn="ORD" />
          <Portfolio s={s} fn="EXEC" />
        </>
      ) : (
        <>
          {connected ? (
            <div className="tools">
              <button disabled={!ready} onClick={() => call('sync')}>
                Refresh
              </button>
              <span>{v.at ? 'As of ' + new Date(v.at).toLocaleTimeString() : 'Sync required'}</span>
              <span className="spacer" />
              {armed && <button onClick={() => call('disarm')}>Disarm</button>}
              <button disabled={!ready} title="Open orders can still fill" onClick={() => call('disconnect')}>
                Disconnect
              </button>
            </div>
          ) : (
            <>
              <div className="tools">
                <select aria-label="Broker" value={route} onChange={(e) => select(e.target.value as Route)}>
                  {Object.keys(routes).map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
                <button
                  className="primary"
                  disabled={!bridge || pending}
                  onClick={() => call('connect', { route })}
                >
                  {bridge ? (dataOnly ? 'Connect positions' : 'Connect account') : 'Desktop app required'}
                </button>
              </div>
              <div className="note">{routes[route]}</div>
            </>
          )}
          {failure && (
            <div role="alert" className="note dn">
              {failure}
            </div>
          )}
          {v?.block && <div className="note dn">{v.block}</div>}
          {v?.stopped && (
            <div className="strip">
              Trading stopped · Working orders may still fill.
              {connected && <button onClick={() => call('resume')}>Review release</button>}
            </div>
          )}
          {snap && (
            <div className="brokerStats">
              {[
                ['Equity', snap.equity],
                ['Available', snap.available],
                ['Turnover', snap.turnover],
              ].map(([k, n]) => (
                <span key={k}>
                  {k} USD<b>{num(Number(n))}</b>
                </span>
              ))}
            </div>
          )}
          {!dataOnly && !positions && (
            <>
              <div className="strip">
                Order ticket <span className="spacer" /> US equities · USD · Limit{' '}
                <select value={tif} onChange={(e) => duration(e.target.value)} aria-label="Time in force">
                  <option value="DAY">Day</option>
                  <option value="IOC">Immediate or cancel</option>
                </select>
              </div>
              <div className="routeGrid">
                <label>
                  Symbol
                  <input
                    aria-label="Broker symbol"
                    value={symbol}
                    onChange={(e) => {
                      setSymbol(e.target.value.toUpperCase())
                      limit('')
                    }}
                    onBlur={() => {
                      if (/^[A-Z]{1,5}$/.test(symbol) && symbol !== s) pick(symbol)
                    }}
                  />
                </label>
                <label>
                  Side
                  <select value={side} onChange={(e) => choose(e.target.value)}>
                    <option value="buy">Buy</option>
                    <option value="sell">Sell</option>
                  </select>
                </label>
                <label>
                  Shares
                  <input
                    aria-label="Broker shares"
                    inputMode="numeric"
                    value={qty}
                    onChange={(e) => size(e.target.value)}
                    placeholder="0"
                  />
                </label>
                <label>
                  Limit USD
                  <input
                    aria-label="Broker limit"
                    value={price}
                    inputMode="decimal"
                    onChange={(e) => limit(e.target.value)}
                    placeholder="0.00"
                  />
                </label>
              </div>
              <div className="tools">
                <button disabled={!ready} onClick={() => call('quote', { symbol })}>
                  Get bid / ask
                </button>
                {q && (
                  <>
                    <button onClick={() => limit(q.bid.toFixed(2))}>{q.bid}</button> /{' '}
                    <button onClick={() => limit(q.ask.toFixed(2))}>{q.ask}</button>
                    <span>
                      {q.source} · {new Date(q.at).toLocaleTimeString()} ·{' '}
                      {Date.now() - q.at > 5000 ? 'Stale' : q.open ? 'Open' : 'Closed'}
                    </span>
                  </>
                )}
                <span className="spacer" />
                At limit <b>{gross > 0 ? '$' + num(gross) : '—'}</b>
                <button
                  className="primary"
                  disabled={!ready || !armed || !gross || !!v?.block}
                  onClick={() =>
                    call('preview', { ticket: { symbol, side, tif, qty: Number(qty), price: Number(price) } })
                  }
                >
                  Review {side}
                </button>
              </div>
              <div className="strip">
                Account limits <span className="spacer" />
                {armed
                  ? 'Armed until ' + new Date(v.expires).toLocaleTimeString()
                  : '15 min · approve each order'}
              </div>
              {armed ? (
                <div className="note">
                  {armed.symbols} · USD {armed.order} per order · {armed.position} per symbol · {armed.daily}{' '}
                  daily · {armed.loss} max drawdown
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const form = new FormData(e.currentTarget)
                    call('arm', {
                      limits: Object.fromEntries(
                        [...form].map(([k, x]) => [
                          k,
                          k === 'symbols' ? String(x).toUpperCase().replaceAll(' ', '') : Number(x),
                        ]),
                      ),
                    })
                  }}
                >
                  <div className="routeGrid">
                    {Object.entries({
                      order: 'Order $',
                      position: 'Position $',
                      daily: 'Daily turnover $',
                      loss: 'Drawdown $',
                    }).map(([k, title]) => (
                      <label key={k}>
                        {title}
                        <input name={k} type="number" min="1" required placeholder="—" />
                      </label>
                    ))}
                  </div>
                  <div className="tools">
                    <input
                      aria-label="Allowed symbols"
                      name="symbols"
                      required
                      placeholder="Allowed symbols, comma separated"
                      style={{ width: '23em' }}
                    />
                    <span className="spacer" />
                    <button disabled={!ready || v?.stopped || !!v?.block}>Review arming</button>
                  </div>
                </form>
              )}
              {v?.notice && <div className="note">{v.notice}</div>}
            </>
          )}
          <div className="tools">
            {['Orders', 'Positions', 'Audit'].map((k) => (
              <button key={k} className={tab === k ? 'selected' : ''} onClick={() => change(k)}>
                {k}
              </button>
            ))}
          </div>
          {!connected ? (
            <div className="note">
              Connect to sync positions and orders. Trading requires account limits and confirmation.
            </div>
          ) : tab === 'Positions' ? (
            <>
              {!positions && (
                <div className="tools">
                  <Nav items={['RISK', 'ALLOC', 'SCEN']} />
                </div>
              )}
              <table>
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th>Shares</th>
                    <th>Avg cost</th>
                    <th>Mark</th>
                    <th>Value</th>
                    <th>Unrealized</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {snap?.positions.map((p, i) => (
                    <tr key={i}>
                      <td>
                        <button className="link" onClick={() => pick(p.symbol)}>
                          {p.symbol}
                        </button>
                      </td>
                      <td>{p.qty}</td>
                      <td>{num(p.cost)}</td>
                      <td>{num(p.mark)}</td>
                      <td>{num(p.value)}</td>
                      <td className={tone(p.pnl)}>{signed(p.pnl)}</td>
                      <td>
                        {!dataOnly && (
                          <button
                            onClick={() => {
                              if (positions) run(p.symbol + ' TRADE')
                              else {
                                pick(p.symbol)
                                setSymbol(p.symbol)
                                limit('')
                                size('')
                                choose('sell')
                                change('Orders')
                              }
                            }}
                          >
                            {positions ? 'Ticket' : 'Sell'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!snap?.positions.length && <div className="note">No open positions.</div>}
              <div className="source">
                Broker values · {dataOnly ? 'Listing currency' : 'USD'} · — unavailable
              </div>
            </>
          ) : tab === 'Orders' ? (
            <>
              {orders.length ? (
                <table>
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th>Side</th>
                      <th>Limit</th>
                      <th>Filled / qty</th>
                      <th>Avg</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o, i) => (
                      <tr key={i} title={o.ref}>
                        <td>{o.symbol}</td>
                        <td>
                          {o.side} {o.tif}
                        </td>
                        <td>{num(o.price || null)}</td>
                        <td>
                          {o.filled} / {o.qty}
                        </td>
                        <td>{num(o.average || null)}</td>
                        <td>{o.status}</td>
                        <td>
                          {o.working && o.canCancel ? (
                            <button disabled={!ready} onClick={() => call('cancel', { orderId: o.id })}>
                              Cancel
                            </button>
                          ) : !o.working && o.canCancel && !v.block && o.qty > o.filled && o.symbol === s ? (
                            <button
                              onClick={() => {
                                setSymbol(o.symbol)
                                choose(o.side)
                                duration(o.tif || 'DAY')
                                size(String(o.qty - o.filled))
                                limit(String(o.price))
                              }}
                            >
                              Revise
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="note">{dataOnly ? 'Order access unavailable.' : 'No orders returned.'}</div>
              )}
              <div className="note">
                Open orders can fill after stopping or disconnecting. Confirm cancellation before revising the
                remaining shares.
              </div>
            </>
          ) : (
            v.log.map((row, i) => (
              <div className="note" key={i}>
                {new Date(Number(row.at)).toLocaleTimeString()} · {String(row.event)}{' '}
                {row.detail === '""' ? '' : String(row.detail)}
              </div>
            ))
          )}
        </>
      )}
    </div>
  )
}
