import React, { useState } from 'react'
import { type Fn, stale, valid } from './model.ts'
import { useDesk, Empty, num, pct, pc, Nav } from './ui.tsx'
import { equilibrium, foresight, replay, relay, mean, sd, complete } from './quant.ts'
export function Research({ fn, s }: { fn: Fn; s: string }) {
  const { feed, b, act, state, errors, need } = useDesk()
  const [peer, set] = useState(s === b.rules.benchmark ? 'QQQ' : b.rules.benchmark),
    [h, horizon] = useState(1),
    [bp, cost] = useState(5)
  const q = feed[s],
    other = feed[peer]
  if (!q) return <Empty>{errors[s]}</Empty>
  const bars = complete(q)
  if (!bars.length) return <Empty>No completed observations.</Empty>
  const dates = bars[0].date + ' — ' + bars.at(-1)!.date
  const warn = (
    <Empty>
      Insufficient aligned or recent observations. <Nav items={['DATA']} />
    </Empty>
  )
  if (fn === 'SHIFT') {
    const a = bars.slice(1).map((x, i) => x.o / bars[i].c - 1),
      d = bars.slice(1).map((x) => x.c / x.o - 1)
    return (
      <>
        <div className="strip">
          {s} · {dates}
        </div>
        <table>
          <thead>
            <tr>
              <th>Window</th>
              <th>n</th>
              <th>Mean</th>
              <th>Std dev</th>
              <th>Positive</th>
            </tr>
          </thead>
          <tbody>
            {[a, d].map((x, i) => (
              <tr key={i}>
                <td>{i ? 'Open → close' : 'Close → open'}</td>
                <td>{x.length}</td>
                <td>{pct(mean(x), 3)}</td>
                <td>{pc(sd(x))}</td>
                <td>{pc(x.filter((n) => n > 0).length / x.length)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="note">
          Unadjusted daily OHLC. Gaps include weekends and distributions. No overnight liquidity or execution
          inference.
        </div>
      </>
    )
  }
  if (fn === 'FCST') {
    const f = foresight(q, h)
    const stored = state.events.find(
      (e) =>
        e.book === b.id &&
        e.kind === 'forecast' &&
        e.payload.input.report?.symbol === s &&
        e.payload.input.report.horizon === h &&
        e.payload.input.report.asof === f?.asof,
    )
    return (
      <>
        <div className="tools">
          Horizon
          <select value={h} onChange={(e) => horizon(+e.target.value)}>
            {[1, 5, 21].map((x) => (
              <option value={x} key={x}>
                {x} sessions
              </option>
            ))}
          </select>
          <Nav items={['EVO']} />
        </div>
        {!f ? (
          warn
        ) : !stored ? (
          <div className="note">
            Empirical return distributions · {s} · {f.asof}. Results are recorded before display.{' '}
            <button className="primary" onClick={() => act({ kind: 'forecast', report: f })}>
              Record & view
            </button>
          </div>
        ) : (
          <>
            <div className="strip">
              {s} · {f.asof} · forecast #{stored.seq}
            </div>
            <table>
              <thead>
                <tr>
                  {[
                    'Lookback',
                    'P05',
                    'P50',
                    'P95',
                    'Tests',
                    'Coverage',
                    'MAE',
                    'Zero MAE',
                    'Skill vs zero',
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stored.payload.input.report.models.map((m: any) => (
                  <tr key={m.window}>
                    <td>{m.window}</td>
                    <td>{pct(m.low)}</td>
                    <td>{pct(m.mid)}</td>
                    <td>{pct(m.high)}</td>
                    <td>{m.n}</td>
                    <td>{pc(m.coverage)}</td>
                    <td>{pc(m.mae)}</td>
                    <td>{pc(m.baseline)}</td>
                    <td>{m.baseline > 0 ? pct(1 - m.mae / m.baseline) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="note">
              Walk-forward tests use a 90% interval. Positive skill means the median forecast reduced mean
              absolute error relative to predicting zero return. Training returns overlap. Small test samples
              can give unstable estimates.
            </div>
          </>
        )}
      </>
    )
  }
  if (fn === 'RLY') {
    return (
      <>
        <table>
          <thead>
            <tr>
              {['Leader', 'Lag', 'ρ', 'Approx 95% CI', 'Train', 'Test', '|Δρ|', 'n'].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {['SPY', 'QQQ', 'TLT', 'GLD', 'EFA', 'XLK', 'XLE', 'IWM', 'EURUSD=X', '^N225']
              .filter((x) => x !== s)
              .flatMap((x) =>
                [0, 1].map((l) => {
                  const t = feed[x] && relay(q, feed[x]!, l)
                  return (
                    <tr key={x + l} title={t ? t.start + ' — ' + t.end : errors[x]}>
                      <td>{x}</td>
                      <td>{l}</td>
                      <td>{num(t?.rho)}</td>
                      <td>
                        {num(t?.lo)} … {num(t?.hi)}
                      </td>
                      <td>{num(t?.train)}</td>
                      <td>{num(t?.test)}</td>
                      <td>{num(t?.shift)}</td>
                      <td>{t?.n ?? '—'}</td>
                    </tr>
                  )
                }),
              )}
          </tbody>
        </table>
        <div className="note">
          Target {s}. Hover for observation period. Leader at lag 0 or one paired observation earlier.
          Adjusted returns matched by local trading dates, not closure times. First 70% vs last 30%. Fisher
          intervals assume independent observations. Exploratory, uncorrected for multiple comparisons. No
          causality or trading claim.
        </div>
      </>
    )
  }
  const eq = other && equilibrium(q, other),
    lab = other && fn === 'LAB' && replay(q, other, bp)
  return (
    <>
      <div className="tools">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const x = String(new FormData(e.currentTarget).get('peer')).trim().toUpperCase()
            if (valid(x)) {
              set(x)
              need(x)
            }
          }}
        >
          Proxy <input name="peer" defaultValue={peer} />
          <button>Apply</button>
        </form>
        {fn === 'LAB' && (
          <>
            Cost bp{' '}
            <input
              type="number"
              min={0}
              max={500}
              value={bp}
              onChange={(e) => cost(Math.min(500, Math.max(0, +e.target.value)))}
            />
          </>
        )}
      </div>
      {!other ? (
        <Empty>{errors[peer]}</Empty>
      ) : fn === 'EQ' ? (
        !eq || stale(q) || stale(other) ? (
          warn
        ) : (
          <>
            <div className="strip">
              {eq.date} · {s} given {peer} · n={eq.n}
            </div>
            <table>
              <tbody>
                {Object.entries({
                  'Historical beta': num(eq.beta),
                  'Explained return': pct(eq.expected),
                  Residual: pct(eq.diff),
                  'Model price': num(eq.fair),
                  'Residual P05 – P95': num(eq.lo) + ' – ' + num(eq.hi),
                }).map(([k, v]) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="note">
              OLS fit excludes the last completed observation. Uses the same-day proxy move and historical
              residual quantiles. Descriptive only. No extended-hours fair value or liquidity inference.
            </div>
          </>
        )
      ) : !lab ? (
        warn
      ) : (
        <>
          <div className="strip">
            {s} / {peer} · {lab.dates[0]} — {lab.dates.at(-1)}
          </div>
          <table>
            <thead>
              <tr>
                {['Strategy', 'Net', 'Max DD', 'Vol', 'Sharpe', 'Sortino', 'Turnover'].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lab.rows.map((x) => (
                <tr key={x.name}>
                  <td>{x.name}</td>
                  <td>{pct(x.ret)}</td>
                  <td>{pc(x.dd)}</td>
                  <td>{pc(x.vol)}</td>
                  <td>{num(x.sharpe)}</td>
                  <td>{num(x.sortino)}</td>
                  <td>{pc(x.turn, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="note">
            Historical replay · daily resets · 63 prior paired adjusted returns for inverse volatility.
            Trading cost on gross rebalanced weight after drift. No initial funding costs, taxes or interest.
            Zero risk-free rate, 252 sessions. Selected survivors, revised data and close fills can bias
            results.
          </div>
          <button className="primary" onClick={() => act({ kind: 'experiment', report: lab })}>
            Archive data & results
          </button>
          <Nav items={['EVO']} />
        </>
      )}
    </>
  )
}
