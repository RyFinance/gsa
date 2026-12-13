import React, { useState } from 'react'
import { type Fn, type Rules, type Book, valuation, openOrder, stale, last, valid } from './model.ts'
import { useDesk, Empty, num, pct, signed, pc, tone, stamp, Nav, download } from './ui.tsx'
import { risk, allocate, type Risk, relay, sd, sum, align, mix, cov, stats } from './quant.ts'
import { Upload, Plus } from 'lucide-react'
function Import({ close }: { close: () => void }) {
  const { act } = useDesk()
  const [csv, set] = useState('')
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        if (
          await act({
            kind: 'import',
            mode: f.get('mode'),
            name: f.get('name'),
            cash: Number(f.get('cash')),
            csv,
          })
        )
          close()
      }}
    >
      <div className="strip">New portfolio</div>
      <label>
        Use for
        <select name="mode" defaultValue="snapshot">
          <option value="snapshot">Track holdings · read only</option>
          <option value="simulation">Order simulation</option>
        </select>
      </label>
      <label>
        Account name
        <input name="name" maxLength={40} required defaultValue="My portfolio" />
      </label>
      <label>
        Available USD cash
        <input name="cash" type="number" step=".01" required min={0} defaultValue={0} />
      </label>
      <label>
        Optional holdings CSV
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (f) set(await f.text())
          }}
        />
      </label>
      <textarea
        aria-label="Holdings CSV"
        value={csv}
        placeholder="symbol,qty,cost"
        onChange={(e) => set(e.target.value)}
      />
      <div className="note">
        Header symbol,qty,cost · one row per ticker. Use positive quantities and average USD cost per share.
        Only USD equities and ETFs support risk and execution. Leave blank for cash only.
      </div>
      <button className="primary">Create portfolio</button>{' '}
      <button type="button" onClick={close}>
        Cancel
      </button>
    </form>
  )
}
function Holdings() {
  const { b, feed, pick, run, state, selectBook } = useDesk()
  const [show, toggle] = useState(false)
  if (show) return <Import close={() => toggle(false)} />

  if (
    !b.snapshot &&
    !b.orders.length &&
    !b.positions.length &&
    b.name === 'Paper USD' &&
    state.books.length === 1
  )
    return (
      <div className="empty">
        <button className="primary" onClick={() => toggle(true)}>
          <Upload size={13} /> Import CSV
        </button>
        <div className="note">
          Track holdings with a read-only snapshot. Include symbol, qty and cost per share. Enter available
          cash separately.
        </div>
        <button className="link" onClick={() => run('MDT')}>
          Mandate settings
        </button>
      </div>
    )
  const { rows, nav } = valuation(b, feed)
  const profit = nav != null ? sum(rows.map((p) => p.pnl!)) : undefined
  return (
    <>
      <div className="tools">
        <select aria-label="Portfolio" value={b.id} onChange={(e) => selectBook(e.target.value)}>
          {state.books.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.snapshot ? 'Holdings' : 'Simulator'}
            </option>
          ))}
        </select>
        <button onClick={() => toggle(true)}>
          <Upload size={13} /> Import CSV
        </button>
        <span className="spacer" />
        <Nav items={b.snapshot ? ['RISK', 'ALLOC', 'MDT'] : ['RISK', 'ALLOC', 'ORD']} />
      </div>
      <div className="metrics">
        <span>
          Net value <b>${num(nav)}</b>
        </span>
        <span>
          Cash <b>${num(b.cash)}</b>
        </span>
        <span>
          Open P&L <b className={tone(profit)}>{signed(profit)}</b>
        </span>
        <span>
          {b.snapshot ? (
            <>
              Positions <b>{rows.length}</b>
            </>
          ) : (
            <>
              Realized <b className={tone(b.realized)}>{signed(b.realized)}</b>
            </>
          )}
        </span>
      </div>
      <table>
        <thead>
          <tr>
            {['Asset', 'Qty', 'Avg cost', 'Last', 'Value', 'P&L', 'Weight'].map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.symbol} onClick={() => pick(p.symbol)}>
              <td>
                {p.symbol} {stale(feed[p.symbol]) ? '*' : ''}
              </td>
              <td>{p.qty}</td>
              <td>{num(p.cost)}</td>
              <td>{num(p.px)}</td>
              <td>{num(p.value)}</td>
              <td className={tone(p.pnl)}>{signed(p.pnl)}</td>
              <td>{pc(nav ? p.value! / nav : undefined, 1)}</td>
            </tr>
          ))}
          <tr>
            <td>USD</td>
            <td>—</td>
            <td>—</td>
            <td>1.00</td>
            <td>{num(b.cash)}</td>
            <td>—</td>
            <td>{pc(nav ? b.cash / nav : undefined, 1)}</td>
          </tr>
        </tbody>
      </table>
      {!rows.length ? (
        <div className="cash">
          <span>Cash only · no open positions</span>
          {!b.snapshot && (
            <button onClick={() => run('ORD')}>
              <Plus size={13} /> Paper order
            </button>
          )}
          <button onClick={() => toggle(true)}>New portfolio</button>
        </div>
      ) : (
        <div className="note">
          USD · average cost · * stale or unavailable · daily marks · cash distributions and splits require
          manual reconciliation.
        </div>
      )}
    </>
  )
}
const descriptions: Record<keyof Rules, string> = {
  benchmark: 'Benchmark symbol',
  cashFloor: 'Minimum cash %',
  maxWeight: 'Maximum position %',
  maxOrder: 'Order limit USD',
  turnover: 'Daily gross turnover %',
  fee: 'Commission USD / fill',
  spread: 'Full spread bp',
  slippage: 'Slippage bp',
  clip: 'Shares / fill',
  threshold: 'Minimum benefit bp',
  volTarget: 'Allocation vol target %',
  restricted: 'Block buys (symbols)',
}
function Mandate({ b }: { b: Book }) {
  const { act } = useDesk()
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const rules = Object.fromEntries(
          Object.entries(b.rules).map(([k, v]) => [
            k,
            typeof v === 'string' ? String(f.get(k)).trim().toUpperCase() : Number(f.get(k)),
          ]),
        )
        act({ kind: 'mandate', rules })
      }}
    >
      <div className="strip">
        {b.name} · Mandate v{b.version} · long only
      </div>
      {(Object.keys(descriptions) as (keyof Rules)[]).map((k) => (
        <label key={k}>
          {descriptions[k]}
          <input
            name={k}
            type={typeof b.rules[k] === 'string' ? 'text' : 'number'}
            step="any"
            min={0}
            required={k !== 'restricted'}
            defaultValue={b.rules[k]}
          />
        </label>
      ))}
      <div className="note">
        Applies to this portfolio. Daily caps reset at UTC midnight. Volatility and minimum benefit govern
        proposals. Orders have separate cash, size, turnover, eligibility, restriction and concentration
        checks.
      </div>
      <button className="primary">Save version {b.version + 1}</button>
    </form>
  )
}
function Orders({ s }: { s: string }) {
  const { b, act, state, feed, need, online } = useDesk()
  const [sym, set] = useState(s),
    [qty, size] = useState('1'),
    [side, choose] = useState('BUY'),
    [limit, price] = useState(''),
    [busy, lock] = useState(false)
  const q = feed[sym],
    mark = last(q),
    r = b.rules
  const est = mark
    ? mark * (1 + ((side === 'BUY' ? 1 : -1) * (r.spread / 2 + r.slippage)) / 10000)
    : undefined
  if (b.snapshot)
    return (
      <Empty>
        {b.name} · read-only holdings. Choose a simulator portfolio for local orders.{' '}
        <Nav items={['PORT', 'ALLOC']} />
      </Empty>
    )
  async function submit(x: any) {
    if (busy) return
    lock(true)
    try {
      await act(x)
    } finally {
      lock(false)
    }
  }
  return (
    <>
      <div className="strip">
        {b.name} · ${num(b.cash)} available · {state.halt ? 'HALTED' : 'SIMULATION'}{' '}
        <Nav items={['MDT', 'AUD', 'EXEC']} />
      </div>
      <form
        className="ticket"
        onSubmit={(e) => {
          e.preventDefault()
          submit({ kind: 'order', symbol: sym, side, qty: Number(qty), limit: limit ? Number(limit) : null })
        }}
      >
        <label>
          Symbol
          <input
            required
            value={sym}
            onBlur={() => valid(sym) && need(sym)}
            onChange={(e) => set(e.target.value.toUpperCase())}
          />
        </label>
        <label>
          Side
          <select value={side} onChange={(e) => choose(e.target.value)}>
            <option>BUY</option>
            <option>SELL</option>
          </select>
        </label>
        <label>
          Shares
          <input required type="number" min={1} step={1} value={qty} onChange={(e) => size(e.target.value)} />
        </label>
        <label>
          Limit USD
          <input
            type="number"
            placeholder="Market"
            min={0.01}
            step="any"
            value={limit}
            onChange={(e) => price(e.target.value)}
          />
        </label>
        <button
          className="primary"
          disabled={busy || state.halt || !online || !mark || stale(q) || q?.partial}
        >
          Submit paper
        </button>
      </form>
      <div className="note">
        {q
          ? stamp(q.asof) +
            ' UTC · ' +
            q.source +
            (stale(q) || q.partial ? ' · stale or partial, refresh DATA' : '')
          : 'Load a symbol by leaving the symbol field.'}{' '}
        · Mark {num(mark)} · Est. fill {num(est, 4)} × {Math.min(r.clip, +qty)} + ${num(r.fee)} fee. One clip
        per click. Limits remain open until matched or canceled. No real broker.
      </div>
      <table>
        <thead>
          <tr>
            {['Symbol', 'Side', 'Filled', 'Limit', 'Status', 'Reason', 'Action'].map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.orders.map((o) => (
            <tr key={o.id} title={stamp(o.created) + ' UTC · ' + o.id}>
              <td>{o.symbol}</td>
              <td>{o.side}</td>
              <td>
                {o.filled}/{o.qty}
              </td>
              <td>{o.limit ?? 'MKT'}</td>
              <td className={o.status === 'REJECTED' ? 'dn' : ''}>{o.status}</td>
              <td>{o.reason}</td>
              <td>
                {openOrder(o) && (
                  <>
                    <button
                      disabled={busy || state.halt}
                      onClick={() => submit({ kind: 'step', orderId: o.id })}
                    >
                      Match
                    </button>
                    <button disabled={busy} onClick={() => submit({ kind: 'cancel', orderId: o.id })}>
                      Cancel
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!b.orders.length && <Empty>No orders in {b.name}.</Empty>}
    </>
  )
}
function Execution() {
  const { state, act, online } = useDesk()
  return (
    <>
      <div className="strip">
        Internal paper broker · {state.books.filter((b) => !b.snapshot).length} accounts
      </div>
      <div className="note">
        Service {online ? 'responding' : 'unavailable'} · Last response {stamp(state.now)} UTC. Manual
        matching only. Working orders persist on restart and require another explicit match. Stop blocks all
        fills across accounts. Holdings remain intact. Use TRADE to manage external orders.
      </div>
      <div className="tools">
        {state.halt ? (
          <button className="primary" onClick={() => act({ kind: 'resume' })}>
            Resume paper matching
          </button>
        ) : (
          <button className="danger" onClick={() => act({ kind: 'stop' })}>
            Halt simulator
          </button>
        )}
        <button className="danger" onClick={() => act({ kind: 'stop', cancel: true })}>
          Halt + cancel working orders
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Account</th>
            <th>Working</th>
            <th>Cash</th>
            <th>Mandate</th>
          </tr>
        </thead>
        <tbody>
          {state.books
            .filter((b) => !b.snapshot)
            .map((b) => (
              <tr key={b.id}>
                <td>{b.name}</td>
                <td>{b.orders.filter(openOrder).length}</td>
                <td>{num(b.cash)}</td>
                <td>v{b.version}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </>
  )
}
function Audit({ research }: { research: boolean }) {
  const { state, b } = useDesk()
  const list = state.events.filter(
    (e) =>
      (!research || ['forecast', 'experiment'].includes(e.kind)) &&
      (e.book === b.id || ['stop', 'resume'].includes(e.kind)),
  )
  return (
    <>
      <div className="strip">
        {b.name} · recent {research ? 'reports' : 'events'} · UTC{' '}
        <button onClick={() => download('gsa-log.json', JSON.stringify(list, null, 2))}>JSON ↓</button>
      </div>
      {!list.length && <Empty>No matching events in the last 300 entries.</Empty>}
      {list.map((e) => {
        const f = e.payload.input.report
        return (
          <details key={e.seq}>
            <summary>
              #{e.seq} {stamp(e.ts)} <b>{e.kind}</b> {f?.symbol || e.payload.result?.order?.symbol}{' '}
              {e.payload.result?.order?.status}{' '}
              {e.kind === 'forecast' &&
                (e.score ? 'Realized ' + pct(e.score.realized) : 'Outcome pending / unavailable')}
            </summary>
            <pre>{JSON.stringify({ ...e.payload, outcome: e.score }, null, 2)}</pre>
          </details>
        )
      })}
    </>
  )
}
function Attribution({ r }: { r: Risk }) {
  const { b, feed } = useDesk()
  const benchmark = feed[b.rules.benchmark]
  const aligned = benchmark && align([...r.rows.map((x) => feed[x.symbol]!), benchmark], 252)
  const ref = aligned?.series.at(-1),
    p = aligned && mix(aligned.series.slice(0, -1), r.w)
  const active = ref && ref.length >= 60 && p ? p.map((v, i) => v - ref[i]) : null
  return (
    <>
      <div className="metrics">
        {Object.entries({
          'Annual vol': r.vol,
          'Shrunk vol': r.forecast,
          '1D VaR 95': r.var95,
          '1D ES 95': r.es,
          'Max DD': r.dd,
          Largest: Math.max(...r.w),
          'Tracking error': active ? sd(active) * Math.sqrt(252) : undefined,
        }).map(([k, v]) => (
          <span key={k}>
            {k}
            <b>{pc(v)}</b>
          </span>
        ))}
      </div>
      <table>
        <thead>
          <tr>
            <th>Asset</th>
            <th>Weight</th>
            <th>Vol</th>
            <th>Risk share</th>
            <th>ES 95</th>
          </tr>
        </thead>
        <tbody>
          {r.rows.map((p, i) => (
            <tr key={p.symbol}>
              <td>{p.symbol}</td>
              <td>{pc(r.w[i])}</td>
              <td>{pc(sd(r.series[i]) * Math.sqrt(252))}</td>
              <td>{pc(r.contributions[i])}</td>
              <td>{pc(stats(r.series[i]).es)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="note">
        Historical constant weights · 252 sessions/year · adjusted returns · 10% off-diagonal shrinkage for
        risk shares. 95% ES averages the worst 5% of sessions. Benchmark {b.rules.benchmark} · β{' '}
        {num(active ? cov(p!, ref!) / cov(ref!, ref!) : undefined)} · {ref?.length ?? 0} paired returns.
      </div>
    </>
  )
}
function Allocator({ r }: { r: Risk }) {
  const { b, act, state } = useDesk()
  const [method, set] = useState('Minimum variance')
  let a: ReturnType<typeof allocate>
  try {
    a = allocate(b, r, method)
  } catch (e: any) {
    return (
      <Empty>
        {e.message} <Nav items={['MDT']} />
      </Empty>
    )
  }
  return (
    <>
      <div className="tools">
        <select value={method} onChange={(e) => set(e.target.value)}>
          <option>Minimum variance</option>
          <option>Inverse volatility</option>
          <option>Equal weight</option>
        </select>
        <Nav items={['MDT', 'SCEN']} />
      </div>
      <div className="strip">
        {a.reasons.length ? 'NO TRADE · ' + a.reasons.join(' / ') : 'REVIEW · eligible proposal'}
      </div>
      <table>
        <thead>
          <tr>
            <th>Asset</th>
            <th>Current</th>
            <th>Proposed</th>
            <th>Shares Δ</th>
            <th>{b.snapshot ? 'Proposed USD' : 'Ticket'}</th>
          </tr>
        </thead>
        <tbody>
          {r.rows.map((p, i) => (
            <tr key={p.symbol}>
              <td>{p.symbol}</td>
              <td>{pc(r.w[i])}</td>
              <td>{pc(a.actual[i])}</td>
              <td className={tone(a.trades[i])}>{signed(a.trades[i], 0)}</td>
              <td>
                {b.snapshot
                  ? signed(a.trades[i] * p.px!)
                  : !!a.trades[i] &&
                    !a.reasons.length && (
                      <button
                        className="link"
                        disabled={state.halt}
                        onClick={() =>
                          act({
                            kind: 'order',
                            symbol: p.symbol,
                            qty: Math.abs(a!.trades[i]),
                            side: a!.trades[i] > 0 ? 'BUY' : 'SELL',
                            limit: null,
                            proposal: { method, version: b.version, net: a!.net },
                          })
                        }
                      >
                        Paper {a.trades[i] > 0 ? 'buy' : 'sell'} {Math.abs(a.trades[i])}
                      </button>
                    )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="metrics">
        <span>
          No trade vol<b>{pc(r.forecast)}</b>
        </span>
        <span>
          Proposal vol<b>{pc(a.vol)}</b>
        </span>
        <span>
          Gross traded<b>{num(a.gross)}</b>
        </span>
        <span>
          Est. cost<b>{num(a.cost)}</b>
        </span>
        <span>
          Net utility Δ<b>{num(a.net)}</b>
        </span>
      </div>
      <div className="note">
        USD utility proxy · 1.5 × annual variance reduction × NAV, less spread, fees, slippage and 10 bp
        uncertainty on turnover. No-trade Δ = 0. Existing names only. Tests 1% steps toward target.{' '}
        {b.snapshot
          ? 'Read-only proposal. No order routing.'
          : 'Each Paper button submits one simulated market order and recalculates. Check ORD for partial fills.'}
      </div>
      <button
        className="link"
        onClick={() =>
          act({
            kind: 'experiment',
            report: { version: 'alloc-1', method, mandate: b.rules, inputs: r, proposal: a },
          })
        }
      >
        Archive comparison
      </button>
    </>
  )
}
function Scenario({ r }: { r: Risk }) {
  const { b, act } = useDesk()
  const [shock, set] = useState('-10'),
    [target, choose] = useState('All'),
    [threshold, loss] = useState('10')
  const worst = Math.min(...r.pnl),
    i = r.pnl.indexOf(worst)
  const shocks = r.rows.map((p, j) =>
    target === 'Worst day' ? r.series[j][i] : target === 'All' || target === p.symbol ? +shock / 100 : 0,
  )
  const impact = shocks.map((v, j) => v * r.rows[j].value!)
  const exposure = sum(r.w.filter((_, j) => target === 'All' || target === r.rows[j].symbol))
  let alt: number[] | undefined
  try {
    alt = allocate(b, r).actual
  } catch {}
  return (
    <>
      <div className="tools">
        <select value={target} onChange={(e) => choose(e.target.value)}>
          {['All', 'Worst day', ...r.rows.map((p) => p.symbol)].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {target === 'Worst day' ? (
          r.dates[i]
        ) : (
          <>
            Shock % <input type="number" value={shock} onChange={(e) => set(e.target.value)} />
          </>
        )}
      </div>
      <table>
        <thead>
          <tr>
            <th>Asset</th>
            <th>Shock</th>
            <th>USD Δ</th>
            <th>NAV Δ</th>
          </tr>
        </thead>
        <tbody>
          {r.rows.map((p, j) => (
            <tr key={p.symbol}>
              <td>{p.symbol}</td>
              <td>{pct(shocks[j])}</td>
              <td>{signed(impact[j])}</td>
              <td>{pct(impact[j] / r.nav)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="strip">
        Current {pct(sum(impact) / r.nav)} · ${signed(sum(impact))} · Min var candidate{' '}
        {pct(alt ? sum(shocks.map((v, j) => v * alt[j])) : undefined)}
      </div>
      {target !== 'Worst day' && (
        <div className="tools">
          Loss target %
          <input type="number" min={0} value={threshold} onChange={(e) => loss(e.target.value)} />
          Required shock{' '}
          {+threshold / 100 > exposure ? 'beyond −100%' : pct(-Number(threshold) / 100 / exposure)}
        </div>
      )}
      <div className="note">
        Hypothetical linear impact. Unselected holdings and cash held flat. Alternative before costs,
        regardless of eligibility.
      </div>
      <button
        className="link"
        onClick={() =>
          act({
            kind: 'experiment',
            report: { version: 'shock-1', target, shocks, impact, rows: r.rows, nav: r.nav, alt },
          })
        }
      >
        Save scenario
      </button>
    </>
  )
}
function Factors({ r }: { r: Risk }) {
  const { feed } = useDesk()
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>Holding</th>
            <th>Proxy</th>
            <th>β</th>
            <th>ρ</th>
            <th>n</th>
            <th>−10% impact</th>
          </tr>
        </thead>
        <tbody>
          {r.rows.flatMap((p, i) =>
            ['SPY', 'QQQ', 'TLT', 'GLD'].map((x) => {
              const a = feed[x] && relay(feed[p.symbol]!, feed[x]!, 0)
              return (
                <tr key={x + p.symbol} title={a ? a.start + ' – ' + a.end : ''}>
                  <td>{p.symbol}</td>
                  <td>{x}</td>
                  <td>{num(a?.beta)}</td>
                  <td>{num(a?.rho)}</td>
                  <td>{a?.n}</td>
                  <td>{pct(a ? -0.1 * a.beta * r.w[i] : undefined)}</td>
                </tr>
              )
            }),
          )}
        </tbody>
      </table>
      <div className="note">
        Separate historical regressions against equity, growth, Treasury and gold proxies. Impact is estimated
        contribution to total NAV. Factors overlap. Do not add rows across proxies. Statistical associations
        only.
      </div>
    </>
  )
}
export function Portfolio({ fn, s }: { fn: Fn; s: string }) {
  const { b, feed } = useDesk()
  if (fn === 'PORT') return <Holdings />
  if (fn === 'MDT') return <Mandate b={b} key={b.version + b.id} />
  if (fn === 'ORD') return <Orders key={s + b.id} s={s} />
  if (fn === 'EXEC') return <Execution />
  if (fn === 'AUD' || fn === 'EVO') return <Audit research={fn === 'EVO'} />
  const r = risk(b, feed)
  if (!r)
    return (
      <Empty>
        {b.positions.length
          ? b.name + ' needs USD equity or ETF positions and 60 matching adjusted returns.'
          : 'Import holdings to calculate this view.'}{' '}
        <Nav items={['PORT', 'DATA']} />
      </Empty>
    )
  return (
    <>
      <div className="source">
        {b.name} · {r.dates.length} observations · {r.dates[0]} — {r.dates.at(-1)}{' '}
        {r.unsafe && <b className="dn">Review freshness</b>}
      </div>
      {fn === 'RISK' ? (
        <Attribution r={r} />
      ) : fn === 'ALLOC' ? (
        <Allocator r={r} />
      ) : fn === 'SCEN' ? (
        <Scenario r={r} />
      ) : (
        <Factors r={r} />
      )}
    </>
  )
}
