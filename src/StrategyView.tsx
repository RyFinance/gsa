import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import { assets, capital, mixes, type Profile } from './demo.ts'
import { labels, views, type View } from './model.ts'
import { type Performance, project } from './performance.ts'
import { sum, quantile } from './quant.ts'
import { num, pc, pct, signed, tone, Empty, Nav } from './ui.tsx'

type Data = { r: Performance }
const usd = (v: number) => (v < 0 ? '−' : '') + '$' + num(Math.abs(v), 0)
const money = (x: number) => <span className={tone(x)}>{signed(x, 0)}</span>
const ret = (x: number) => <span className={tone(x)}>{pct(x)}</span>
const pp = (x: number) => signed(x * 100) + ' pp'
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="demo-table">
      <table>
        <thead>
          <tr>
            {head.map((x, i) => (
              <th key={i}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function Metrics({ values }: { values: Record<string, ReactNode> }) {
  return (
    <div className="metrics">
      {Object.entries(values).map(([k, v]) => (
        <span key={k}>
          {k}
          <b>{v}</b>
        </span>
      ))}
    </div>
  )
}
const palette = ['#89b6ff', '#e8ba75', '#99bead']
function History({ r, dd = false }: { r: Performance; dd?: boolean }) {
  const [over, hover] = useState<number>(),
    [choice, choose] = useState(2)
  const end = r.dates.length - 1,
    i = Math.min(over ?? end, end)
  const lines = [r.stats[0], r.stats[1], r.stats[choice] ?? r.stats[2]]
  const series = lines.map((x) => (dd ? x.underwater : x.nav))
  const hi = Math.max(...series.flat()),
    lo = Math.min(...series.flat()),
    range = hi - lo || 1
  const fmt = (x: number) => (dd ? pc(x) : usd(x))
  return (
    <>
      <div className="tools">
        <b>{dd ? 'Peak to trough' : 'Net value'}</b>
        {lines.map((x, j) => (
          <span key={x.name} style={{ color: palette[j] }}>
            {x.name} {fmt(series[j][i])}
          </span>
        ))}
        <span className="spacer" />
        {r.dates[i]}
        <select aria-label="Third comparison" value={choice} onChange={(e) => choose(+e.target.value)}>
          {r.stats.slice(2).map((x, k) => (
            <option key={x.name} value={k + 2}>
              {x.name}
            </option>
          ))}
        </select>
      </div>
      <div className="strategy-plot">
        <div
          onMouseLeave={() => hover(undefined)}
          onMouseMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect()
            hover(Math.max(0, Math.min(end, Math.round((end * (e.clientX - b.left)) / b.width))))
          }}
        >
          <svg
            role="img"
            aria-label={dd ? 'Drawdown history' : 'Portfolio value over time'}
            width="100%"
            height="100%"
            viewBox="0 0 1000 200"
            preserveAspectRatio="none"
          >
            {[0, 50, 100, 150, 200].map((y) => (
              <line key={y} x1="0" x2="1000" y1={y} y2={y} stroke="#303035" />
            ))}
            {series.map((s, k) => (
              <polyline
                key={k}
                stroke={palette[k]}
                fill="none"
                strokeWidth={k === 0 ? 1.8 : 1.15}
                vectorEffect="non-scaling-stroke"
                points={s
                  .map((x, j) => ((1000 * j) / end).toFixed(2) + ',' + (((hi - x) * 200) / range).toFixed(2))
                  .join(' ')}
              />
            ))}
            <line
              x1={(i / end) * 1000}
              x2={(i / end) * 1000}
              y1="0"
              y2="200"
              stroke="#aaaaaa"
              strokeDasharray="3 4"
            />
          </svg>
        </div>
        <aside>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <span key={t}>{fmt(hi - range * t)}</span>
          ))}
        </aside>
        <footer>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <span key={t}>{r.dates[Math.round(t * end)].slice(0, 7)}</span>
          ))}
        </footer>
      </div>
    </>
  )
}
function Replays({ r }: { r: Performance }) {
  const [continuous, set] = useState(false)
  return (
    <>
      <div className="tools">
        <b>Historical windows</b>
        <button className={!continuous ? 'chosen' : ''} onClick={() => set(false)}>
          Fresh start
        </button>
        <button className={continuous ? 'chosen' : ''} onClick={() => set(true)}>
          Continuous
        </button>
      </div>
      <Table
        head={['Period', 'From', 'Through', 'Active', 'Hold', 'SPY', 'Δ USD', 'Loss avoided USD']}
        rows={r.events.map(({ name, start, finish, result: x }) => {
          const v = continuous ? x?.live : x
          if (!v || !x) return [name, start, finish, 'Unavailable', '—', '—', '—', '—']
          const saving = (Math.min(0, v.active) - Math.min(0, v.hold)) * capital
          return [
            name,
            start,
            finish,
            ret(v.active),
            ret(v.hold),
            pct(x.spy),
            money((v.active - v.hold) * capital),
            v.hold < 0 || v.active < 0 ? money(saving) : '—',
          ]
        })}
      />
      <div className="note">
        {continuous
          ? 'Both portfolios run from Dec 3, 2018. Each event rebases their prevailing positions to $100,000.'
          : 'Each window starts with the same $100,000 mix. Active pays to reposition using prior closes on day one.'}{' '}
        Δ compares net results. Loss avoided compares only the negative portion of each return. Negative
        values mean extra losses. Windows overlap.
      </div>
    </>
  )
}
function Wealth({ r }: Data) {
  const [monthly, save] = useState('500'),
    [inflation, inflate] = useState('2.5'),
    [rate, adjust] = useState(''),
    [amount, deposit] = useState('100000')
  const growth = rate === '' ? r.stats[0].cagr : +rate / 100
  const ok =
    amount !== '' &&
    monthly !== '' &&
    inflation !== '' &&
    +amount >= 0 &&
    +amount <= 1e12 &&
    Math.abs(+monthly) <= 1e9 &&
    growth > -0.99 &&
    growth <= 1 &&
    +inflation >= -20 &&
    +inflation <= 100
  const build = (v: number) => project(+amount, +monthly, v, +inflation / 100, 30)
  const rows = ok ? build(growth) : [],
    hold = ok ? build(r.stats[1].cagr) : []
  return (
    <>
      <div className="tools">
        {(
          [
            ['Start USD', amount, deposit],
            ['Monthly ±', monthly, save],
            ['Return %', rate, adjust],
            ['Inflation %', inflation, inflate],
          ] as const
        ).map(([k, v, change]) => (
          <label key={k}>
            {k}{' '}
            <input
              type="number"
              step="any"
              value={v}
              placeholder={num(r.stats[0].cagr * 100)}
              onChange={(e) => change(e.target.value)}
            />
          </label>
        ))}
      </div>
      {ok ? (
        <Table
          head={[
            'Year',
            'Net deposits',
            'Growth',
            'Balance',
            'Today’s USD',
            'Unfunded',
            'Hold at ' + pc(r.stats[1].cagr),
          ]}
          rows={rows.map((x, i) => [
            x.year,
            money(x.flows),
            money(x.gain),
            usd(x.balance),
            usd(x.real),
            usd(x.shortfall),
            usd(hold[i].balance),
          ])}
        />
      ) : (
        <Empty>Check amounts, inflation (−20 to 100%) and return (above −99% through 100%).</Empty>
      )}
      <div className="note">
        Constant growth illustration. Blank return uses active historical CAGR. The hold column uses its own
        historical CAGR. Monthly flows occur at month end. Negative flows withdraw available funds. Unfunded
        shows cumulative withdrawal shortfalls. No additional taxes, fees or market variability.
      </div>
    </>
  )
}
function Attribution({ r, accounting }: { r: Performance; accounting: boolean }) {
  const rows = r.active.rows
  const total = (k: keyof (typeof rows)[number]) => sum(rows.map((x) => x[k]))
  if (accounting) {
    const bondIncome = sum([3, 4, 10].map((i) => rows[i].income))
    return (
      <>
        <Metrics
          values={{
            'Realized USD': money(total('realized')),
            'Unrealized USD': money(total('unrealized')),
            'Bond distributions': usd(bondIncome),
            'Other distributions': usd(total('income') - bondIncome),
            'Currency conversion': '$0',
            'Trading cost': usd(r.active.cost),
            'Net P&L': money(total('pnl')),
          }}
        />
        <Table
          head={[
            'Asset',
            'End value',
            'Realized',
            'Unrealized',
            'Distributions',
            'Commission',
            'Slippage',
            'Net USD',
          ]}
          rows={rows.map((x, i) => [
            assets[i][0],
            num(x.value),
            signed(x.realized),
            signed(x.unrealized),
            signed(x.income),
            num(x.commission),
            num(x.slippage),
            money(x.pnl),
          ])}
        />
        <div className="note">
          USD model with average cost and reinvestment. Estimated dividends and interest distributions use the
          difference between adjusted and price returns. Fund payouts can include other distributions. Foreign
          currency effects are embedded in USD prices. No separate FX conversion or tax adjustments.
        </div>
      </>
    )
  }
  const gain = rows[0].pnl + rows[0].cost
  return (
    <>
      <Table
        head={['Exposure', 'Asset', 'Start', 'Active end', 'Hold end', 'Active P&L', 'Hold P&L', 'Δ USD']}
        rows={rows.map((x, i) => [
          assets[i][1],
          assets[i][0],
          mixes[r.profile][i] + '%',
          pc(x.value / r.active.nav.at(-1)!),
          pc(r.hold.rows[i].value / r.hold.nav.at(-1)!),
          money(x.pnl),
          money(r.hold.rows[i].pnl),
          money(x.pnl - r.hold.rows[i].pnl),
        ])}
      />
      <div className="strip">US equity sector estimates · SPY before trading costs</div>
      {r.sectors ? (
        <>
          <Table
            head={['Sector', 'Proxy', 'Estimated weight in SPY', 'Contribution USD']}
            rows={[
              ...r.sectors.map((x) => [labels[x.symbol], x.symbol, pc(x.weight), money(x.pnl)]),
              ['Unexplained', '—', '—', money(gain - sum(r.sectors.map((x) => x.pnl)))],
            ]}
          />
          <div className="note">
            Ex-post nonnegative fit of SPY daily returns to sector ETFs, with weights summing to 100%. These
            are estimated exposures within the SPY position. The residual reconciles to SPY gross P&amp;L. No
            sector fit enters a signal.
          </div>
        </>
      ) : (
        <Empty>Sector proxies require complete adjusted histories for all 11 sectors.</Empty>
      )}
    </>
  )
}
function Analysis({ r, view }: { r: Performance; view: View }) {
  const [a, h, b] = r.stats,
    dates = r.dates,
    delta = (a.ret - h.ret) * capital
  const [shock, setShock] = useState(0)
  const s = r.scenarios[shock]
  switch (view) {
    case 'PERF':
      return (
        <>
          <History r={r} />
          <Table
            head={['Period', 'Since', ...r.stats.map((x) => x.name), 'Δ vs hold']}
            rows={r.windows.map((x) => [
              x.name,
              x.start,
              ...x.returns.map(ret),
              pp(x.returns[0] - x.returns[1]),
            ])}
          />
          <div className="strip">Calendar returns · continuous within sample</div>
          <Table
            head={['Year', 'Start', 'End', ...r.stats.map((x) => x.name), 'Δ vs hold']}
            rows={r.annual.map((x) => [
              x.name,
              x.start,
              x.end,
              ...x.returns.map(ret),
              pp(x.returns[0] - x.returns[1]),
            ])}
          />
          <div className="note">
            Since inception uses the selected start date. The first and last calendar rows may be partial.
            Rebalance resets the base mix every 21 sessions at the same modeled costs. 75% hold adds 25% BIL.
            60/40 holds SPY and IEF. Use PRES for independent event replays.
          </div>
        </>
      )
    case 'PRES': {
      const e = h.episodes[0]
      const matched = e ? a.nav[e.low] / a.nav[e.peak] - 1 : 0
      return (
        <>
          <Metrics
            values={{
              'Hold peak → trough': e ? dates[e.peak] + ' → ' + dates[e.low] : '—',
              'Hold loss': pct(h.dd),
              'Active same dates': pct(matched),
              'Loss avoided / $100k': money((Math.min(0, matched) - h.dd) * capital),
              'Down capture': pc(a.down),
              'Up capture': pc(a.up),
            }}
          />
          <Replays r={r} />
        </>
      )
    }
    case 'BENCH':
      return (
        <>
          <Table
            head={[
              'Portfolio',
              'End USD',
              'Total',
              'CAGR',
              'Vol',
              'Worst DD',
              'Sharpe',
              'Active less row USD',
            ]}
            rows={r.stats.map((x) => [
              x.name,
              num(x.nav.at(-1)),
              ret(x.ret),
              ret(x.cagr),
              pc(x.vol),
              pct(x.dd),
              num(x.sharpe),
              money((a.ret - x.ret) * capital),
            ])}
          />
          <Metrics
            values={{
              'Rebalancing vs hold': money((b.ret - h.ret) * capital),
              'Signals vs rebalancing': money((a.ret - b.ret) * capital),
              'Net vs hold': money(delta),
              'Active vs BIL': money((a.ret - r.stats[4].ret) * capital),
            }}
          />
          <div className="strip">Schedule sensitivity · first rebalance delayed by 0–20 sessions</div>
          <Metrics
            values={{
              'Wins vs hold': r.schedules.filter((s) => s.delta > 0).length + ' / ' + r.schedules.length,
              'Worst Δ USD': money(Math.min(...r.schedules.map((s) => s.delta))),
              'Median Δ USD': money(
                quantile(
                  r.schedules.map((s) => s.delta),
                  0.5,
                ),
              ),
              'Best Δ USD': money(Math.max(...r.schedules.map((s) => s.delta))),
              'Smaller drawdown': r.schedules.filter((s) => s.dd > h.dd).length + ' / ' + r.schedules.length,
            }}
          />
          <History r={r} />
          <div className="note">
            75% hold combines 75% of the starting mix with another 25% Treasury bills to test a simpler
            reduction in exposure. 60/40 uses SPY and IEF. Both are buy-and-hold.{' '}
            {r.stats.some((x) => x.name === 'QQQ')
              ? 'QQQ represents the Nasdaq-100.'
              : 'QQQ history is incomplete.'}
          </div>
        </>
      )
    case 'DD':
      return (
        <>
          <History r={r} dd />
          {r.stats.slice(0, 2).map((x) => (
            <React.Fragment key={x.name}>
              <div className="strip">{x.name} · ten deepest drawdowns</div>
              <Table
                head={[
                  'Peak',
                  'Trough',
                  'Recovered',
                  'Depth',
                  'Sessions down',
                  'Trough to recovery',
                  'Underwater sessions',
                ]}
                rows={x.episodes
                  .slice(0, 10)
                  .map((e) => [
                    dates[e.peak],
                    dates[e.low],
                    e.recovery ? dates[e.recovery] : 'Open',
                    ret(e.depth),
                    e.low - e.peak,
                    e.recovery ? e.recovery - e.low : '—',
                    e.duration,
                  ])}
              />
            </React.Fragment>
          ))}
        </>
      )
    case 'EFF':
      return (
        <>
          <Table
            head={[
              'Portfolio',
              'Sharpe',
              'Sortino',
              'Calmar',
              'Alpha / yr',
              'Beta',
              'Tracking error',
              'Info ratio',
              'Up capture',
              'Down capture',
            ]}
            rows={r.stats.map((x) => [
              x.name,
              num(x.sharpe),
              num(x.sortino),
              num(x.calmar),
              pct(x.alpha),
              num(x.beta),
              pc(x.tracking),
              num(x.info),
              pc(x.up),
              pc(x.down),
            ])}
          />
          <div className="note">
            Daily total returns with BIL as the risk-free proxy. Alpha and beta use excess returns against
            hold. Tracking error and information ratio use the difference from hold. Capture compares sums on
            positive and negative hold days. Calmar divides CAGR by absolute maximum drawdown. Undefined
            ratios display a dash.
          </div>
        </>
      )
    case 'EXPOSURE':
      return (
        <>
          <Table
            head={['Series', 'Volatility', 'Daily VaR 95', 'Daily ES 95', 'Worst DD']}
            rows={r.stats.map((x) => [x.name, pc(x.vol), pc(x.var95), pc(x.es), pct(x.dd)])}
          />
          <div className="strip">Asset correlations · active variance contribution</div>
          <Table
            head={['Asset', 'Vol', 'Risk share', ...assets.map(([code]) => code)]}
            rows={r.correlations.map((row, i) => [
              assets[i][0],
              pc(r.vol[i]),
              pc(r.riskShare[i]),
              ...row.map((v) => <span style={{ color: v && v < 0 ? '#e8ba75' : undefined }}>{num(v)}</span>),
            ])}
          />
          <div className="note">
            Variance shares use each day’s opening exposure. Trading costs account for the residual. VaR is
            the daily 5th percentile expressed as a loss. ES averages losses in the worst 5% of sessions.
          </div>
        </>
      )
    case 'MC': {
      const m = r.mc
      return (
        <>
          <Metrics
            values={{
              'Matched years': num(m.n, 0),
              'Active beats hold': pc(m.win),
              'Median paired Δ': money(m.median * capital),
              'Δ in hold’s worst 5%': money(m.tailDelta * capital),
            }}
          />
          <Table
            head={[
              'Portfolio',
              '5th pct',
              'Median',
              '95th pct',
              'Loss frequency',
              'Worst 5% avg',
              'DD ≥ 10%',
              'DD 5th pct',
            ]}
            rows={[m.active, m.hold].map((x, i) => [
              i ? 'Hold' : 'Active',
              pct(x.p05),
              pct(x.median),
              pct(x.p95),
              pc(x.loss),
              pct(x.es),
              pc(x.dd10),
              pct(x.dd05),
            ])}
          />
          <div className="strip">Active minus hold · simulated terminal P&amp;L</div>
          <Table
            head={['Difference USD', 'Count', 'Frequency']}
            rows={[-Infinity, -20000, -10000, -5000, 0, 5000, 10000, 20000].map((low, i) => {
              const high = [-20000, -10000, -5000, 0, 5000, 10000, 20000, Infinity][i]
              const count = m.delta.filter((x) => x * capital >= low && x * capital < high).length
              return [num(low, 0) + ' to ' + num(high, 0), count, pc(count / m.n)]
            })}
          />
          <div className="note">
            Same 10-session blocks and 252-session paths for both. Signals start from recent history and
            update from simulated prices. Worst 5% averages each portfolio’s own tail. Paired tail Δ uses only
            the worst hold paths. Sample-dependent scenarios can miss unprecedented losses.
          </div>
        </>
      )
    }
    case 'STRESS':
      return (
        <>
          <div className="strip">Instantaneous shocks · current ending weights · $100,000 each</div>
          <Table
            head={['Scenario', 'Active', 'Hold', 'Δ USD']}
            rows={r.scenarios.map((x, j) => [
              <button className={j === shock ? 'chosen' : 'link'} onClick={() => setShock(j)}>
                {x.name}
              </button>,
              ret(x.active),
              ret(x.hold),
              money((x.active - x.hold) * capital),
            ])}
          />
          <div className="strip">{s.name} · assumed price moves</div>
          <Table
            head={['Asset', 'Shock', 'Active USD', 'Hold USD']}
            rows={assets.map(([code], i) => [
              code,
              ret(s.moves[i] / 100),
              money((r.active.rows[i].value * s.moves[i]) / 100 / (1 + a.ret)),
              money((r.hold.rows[i].value * s.moves[i]) / 100 / (1 + h.ret)),
            ])}
          />
          <Replays r={r} />
        </>
      )
    case 'COST':
      return (
        <>
          <Metrics
            values={{
              'Gross traded': usd(r.active.gross),
              'One-way turnover / yr': pc(r.active.gross / (2 * (sum(a.nav) / a.nav.length) * r.duration)),
              Commission: usd(sum(r.active.rows.map((x) => x.commission))),
              Slippage: usd(sum(r.active.rows.map((x) => x.slippage))),
              'Terminal drag': usd(r.costs[0].end - a.nav.at(-1)!),
            }}
          />
          <Table
            head={['Cost scale', 'Paid USD', 'End USD', 'Return', 'Δ vs hold']}
            rows={r.costs.map((x) => [x.multiple + '×', num(x.cost), num(x.end), ret(x.ret), money(x.delta)])}
          />
          <div className="strip">Rebalance history · {r.active.trades.length} allocations</div>
          <Table
            head={['Execution', 'Signal through', 'Traded USD', 'Cost USD', 'T-bill weight']}
            rows={[...r.active.trades]
              .reverse()
              .map((t) => [t.date, t.signal, num(t.gross), num(t.cost), pc(t.bills)])}
          />
        </>
      )
    case 'WEALTH':
      return <Wealth r={r} />
    case 'ATTR':
    case 'P&L':
      return <Attribution r={r} accounting={view === 'P&L'} />
  }
}

export function StrategyView({ view, select }: { view: View; select: (x: View) => void }) {
  const [profile, choose] = useState<Profile>('Balanced'),
    [years, sample] = useState(5),
    [multiple, fees] = useState(1)
  const [result, set] = useState<{ report?: Performance; warnings?: string[]; error?: string }>({})
  const worker = useRef<Worker | null>(null),
    id = useRef(0)
  function run(refresh = false) {
    set({})
    worker.current?.postMessage({ id: ++id.current, profile, years, refresh, active: true, multiple })
  }
  useEffect(() => {
    const w = new Worker('/demo.worker.js')
    worker.current = w
    w.onmessage = ({ data }) => {
      if (data.id === id.current) set(data)
    }
    w.onerror = () => set({ error: 'Simulation worker unavailable. Reopen PERF.' })
    return () => w.terminate()
  }, [])
  useEffect(() => run(), [profile, years, multiple])
  const r = result.report,
    a = r?.stats[0],
    h = r?.stats[1]
  return (
    <div className="demo strategy">
      <div className="tools">
        <b>RESEARCH · $100,000</b>
        {(Object.keys(mixes) as Profile[]).map((x) => (
          <button className={x === profile ? 'chosen' : ''} key={x} onClick={() => choose(x)}>
            {x}
          </button>
        ))}
        <span className="spacer" />
        <select aria-label="Strategy years" value={years} onChange={(e) => sample(+e.target.value)}>
          {[3, 5, 8].map((x) => (
            <option key={x} value={x}>
              {x} years
            </option>
          ))}
        </select>
        <select aria-label="Trading cost multiplier" value={multiple} onChange={(e) => fees(+e.target.value)}>
          {[0, 1, 2].map((x) => (
            <option value={x} key={x}>
              {x}× costs
            </option>
          ))}
        </select>
        <button disabled={!r && !result.error} onClick={() => run(true)}>
          Refresh
        </button>
        <Nav items={['DEMO']} />
      </div>
      <div className="tools strategy-tabs">
        {(Object.keys(views) as View[]).map((x) => (
          <button
            key={x}
            aria-pressed={x === view}
            className={x === view ? 'chosen' : ''}
            title={views[x]}
            onClick={() => select(x)}
          >
            {x}
          </button>
        ))}
      </div>
      {result.error ? (
        <Empty>{result.error}</Empty>
      ) : r && a && h ? (
        <>
          <div className="source">
            {views[view]} · {r.dates[0]} — {r.dates.at(-1)} · Yahoo Finance · hypothetical USD{' '}
            <b className="dn">{result.warnings?.join(' · ')}</b>
          </div>
          <Metrics
            values={{
              'Active NAV': usd(a.nav.at(-1)!),
              'Hold NAV': usd(h.nav.at(-1)!),
              'Added vs hold': money((a.ret - h.ret) * capital),
              'Active CAGR': ret(a.cagr),
              'Hold CAGR': ret(h.cagr),
              'Active max DD': pct(a.dd),
              'Hold max DD': pct(h.dd),
              'DD improvement': pp(a.dd - h.dd),
              'Costs paid': usd(r.active.cost),
            }}
          />
          <Analysis r={r} view={view} />
          <div className="note">
            Every 21 sessions, GSA halves weights lagging BIL over 126 sessions. It scales non-bill weights by
            the lesser of one and 10% divided by 20-session annualized base volatility. The rest goes to BIL.
            Trades use prior-close signals. Average BIL weight {pc(r.cashWeight)}.
          </div>
          <div className="note">
            Hold keeps the starting mix. Default trading cost per side is 1 bp commission plus 4 bp slippage,
            or 24 bp slippage on bitcoin. The first transition is charged. Adjusted prices include
            reinvestment. BTC closes at UTC day end. No taxes or broker orders.
          </div>
        </>
      ) : (
        <Empty>Loading prices and comparing 10,000 paired paths…</Empty>
      )}
    </div>
  )
}
