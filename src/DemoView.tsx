import React, { useEffect, useState, useRef } from 'react'
import { assets, capital, mixes, paths, block, horizon, type Profile, type Report } from './demo.ts'
import { num, pc, pct, signed, tone, Empty, Nav } from './ui.tsx'

function Distribution({ r }: { r: Report }) {
  const [hover, focus] = useState<number>()
  const step = Math.max(2, Math.ceil(((r.returns.at(-1)! - r.returns[0]) * 100) / 88)) / 100
  const start = Math.floor(r.returns[0] / step)
  const bins = Array<number>(Math.floor(r.returns.at(-1)! / step) - start + 1).fill(0)
  for (const ret of r.returns) bins[Math.floor(ret / step) - start]++
  const max = Math.max(...bins)
  const label = (i: number) => pc((i + start) * step, 0)
  return (
    <>
      <div className="strip">
        One-year return <span className="spacer" />
        {hover != null
          ? label(hover) + ' to ' + label(hover + 1) + ' · ' + num(bins[hover], 0) + ' paths'
          : num(paths, 0) + ' paths'}
      </div>
      <div
        className="demo-hist"
        role="img"
        aria-label={'Simulated one-year returns, bin width ' + pc(step, 0)}
        onMouseLeave={() => focus(undefined)}
      >
        {bins.map((count, i) => (
          <div
            key={i}
            onMouseEnter={() => focus(i)}
            style={{ borderLeft: i + start === 0 ? '1px solid var(--dim)' : undefined }}
          >
            <i
              style={{ height: (100 * count) / max + '%', background: i + start < 0 ? '#db8087' : '#85aaf0' }}
            />
          </div>
        ))}
      </div>
      <div className="demo-axis">
        <span>{label(0)}</span>
        <span style={{ left: (100 * -start) / bins.length + '%' }}>0%</span>
        <span>{label(bins.length)}</span>
      </div>
      <div className="metrics">
        <span>
          5th percentile<b>{pct(r.p05)}</b>
        </span>
        <span>
          Median<b>{pct(r.median)}</b>
        </span>
        <span>
          95th percentile<b>{pct(r.p95)}</b>
        </span>
        <span>
          Worst 5% avg<b>{pct(r.es)}</b>
        </span>
      </div>
    </>
  )
}
function Results({
  r,
  warnings,
  selected,
  pick,
}: {
  r: Report
  warnings: string[]
  selected: string
  pick: (s: string) => void
}) {
  const active = r.history.find((e) => e.name === selected)?.result ?? r.history.find((e) => e.result)?.result
  return (
    <>
      <div className="source">
        Yahoo Finance · {r.start} — {r.end} · {horizon * r.years} returns{' '}
        <b className="dn">{warnings.join(' · ')}</b>
      </div>
      <div className="metrics">
        <span>
          Annualized volatility<b>{pc(r.vol)}</b>
        </span>
        <span>
          Loss at year end<b>{pc(r.loss)}</b>
        </span>
        <span>
          Drawdown ≥ 10%<b>{pc(r.dd10)}</b>
        </span>
        <span>
          Drawdown · 5th pct<b>{pct(r.dd05)}</b>
        </span>
        <span>
          Worst 5% avg P&amp;L
          <b>
            {r.es < 0 ? '−' : ''}${num(Math.abs(r.es) * capital, 0)}
          </b>
        </span>
      </div>
      <div className="demo-grid">
        <div>
          <div className="strip">
            Historical replay <span className="spacer" />
            Select a period for attribution
          </div>
          <div className="demo-table">
            <table>
              <thead>
                <tr>
                  {['Period', 'Close to close', 'Demo', 'SPY', 'Max DD', 'P&L USD'].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.history.map(({ name, start, end, result: x }) => (
                  <tr
                    key={name}
                    className={active?.name === name ? 'chosen' : ''}
                    onClick={() => x && pick(name)}
                  >
                    <td>
                      <button disabled={!x} className="link" aria-pressed={active?.name === name}>
                        {name}
                      </button>
                    </td>
                    <td>
                      {start} → {end}
                    </td>
                    {x ? (
                      <>
                        <td className={tone(x.ret)}>{pct(x.ret)}</td>
                        <td>{pct(x.spy)}</td>
                        <td>{pct(x.dd)}</td>
                        <td>{signed(x.ret * capital, 0)}</td>
                      </>
                    ) : (
                      <td colSpan={4}>Missing history</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <Distribution key={r.profile + r.years} r={r} />
        </div>
      </div>
      <div className="strip">
        Asset risk · {r.profile} <span className="spacer" />
        Event impact · {active?.name ?? 'Unavailable'}
      </div>
      <div className="demo-table">
        <table>
          <thead>
            <tr>
              {[
                'Asset',
                'Proxy',
                'USD',
                'Weight',
                'Ann. vol',
                'Risk share',
                'Loss odds',
                '5th pct',
                'Worst 5% USD',
                'Event return',
                'Event USD',
              ].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.details.map((a, i) => {
              const [symbol, name] = assets[i],
                move = active?.moves[i]
              return (
                <tr key={symbol}>
                  <td>{name}</td>
                  <td>{symbol}</td>
                  <td>{num(a.weight * capital, 0)}</td>
                  <td>{pc(a.weight, 0)}</td>
                  <td>{pc(a.vol)}</td>
                  <td>
                    <div className="demo-share">
                      <i style={{ width: Math.min(100, Math.abs(a.share || 0) * 160) + '%' }} />
                      {pc(a.share)}
                    </div>
                  </td>
                  <td>{pc(a.loss)}</td>
                  <td>{pct(a.p05)}</td>
                  <td className={tone(a.tail)}>{signed(a.tail * capital, 0)}</td>
                  <td className={tone(move)}>{pct(move)}</td>
                  <td>{move == null ? '—' : signed(move * a.weight * capital, 0)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="note">
        Each replay starts at $100,000 and holds the initial mix without rebalancing. Max DD measures the
        largest drop from a prior peak. Event USD shows each holding’s gain or loss in the selected period.
      </div>
      <div className="note">
        Monte Carlo samples {block}-session blocks jointly for {horizon} sessions. Risk share measures each
        holding’s contribution to historical portfolio variance at starting weights. Loss odds and 5th
        percentiles apply to each asset alone. Worst 5% USD averages contributions in the portfolio’s worst
        500 simulated years.
      </div>
      <div className="note">
        Adjusted closes on shared US trading dates. Bitcoin uses UTC closes, including weekend moves at the
        next session. No trading costs or taxes. Fixed seed for comparison. Historical sampling can miss new
        crises. These results are hypothetical.
      </div>
    </>
  )
}

export function DemoView() {
  const [selected, pick] = useState('Tariff selloff')
  const [profile, choose] = useState<Profile>('Balanced'),
    [years, sample] = useState(5)
  const [result, set] = useState<{ report?: Report; warnings?: string[]; error?: string }>({})
  const worker = useRef<Worker | null>(null),
    id = useRef(0)
  function run(refresh = false) {
    set({})
    worker.current?.postMessage({ id: ++id.current, profile, years, refresh })
  }
  useEffect(() => {
    const w = new Worker('/demo.worker.js')
    worker.current = w
    w.onmessage = ({ data }) => {
      if (data.id === id.current) set(data)
    }
    w.onerror = () => set({ error: 'Simulation worker unavailable. Reopen DEMO.' })
    return () => w.terminate()
  }, [])
  useEffect(() => run(), [profile, years])
  return (
    <div className="demo">
      <div className="tools">
        <b>DEMO · $100,000</b>
        <Nav items={['PERF']} />
        {(Object.keys(mixes) as Profile[]).map((x) => (
          <button className={x === profile ? 'chosen' : ''} key={x} onClick={() => choose(x)}>
            {x}
          </button>
        ))}
        <span className="spacer" />
        Sample{' '}
        <select aria-label="Sample years" value={years} onChange={(e) => sample(+e.target.value)}>
          {[3, 5, 8].map((x) => (
            <option key={x} value={x}>
              {x} years
            </option>
          ))}
        </select>
        <button disabled={!result.report && !result.error} onClick={() => run(true)}>
          Refresh prices
        </button>
      </div>
      {result.error ? (
        <Empty>{result.error}</Empty>
      ) : result.report ? (
        <Results selected={selected} pick={pick} r={result.report} warnings={result.warnings || []} />
      ) : (
        <Empty>Aligning 11 assets and running 10,000 simulated years…</Empty>
      )}
    </div>
  )
}
