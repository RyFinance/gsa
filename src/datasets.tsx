import React, { useEffect, useState } from 'react'
import { type Fn } from './model.ts'
import { indicators, type Series } from './series.ts'
import { compact, dataset, Empty, num, signed, Source, Spark, stamp, tone, useData, useDesk } from './ui.tsx'

const connections = [
  ['massive', 'Massive', 'GIP', 'massive', 'AAPL', 'US intraday bars'],
  ['fmp', 'FMP', 'FMP', 'profile', 'AAPL', 'Profiles and financials'],
  ['fred', 'FRED', 'FRED', 'fred', 'FEDFUNDS', 'Economic time series'],
  ['finnhub', 'Finnhub', 'WIRE', 'finnhub', 'AAPL', 'Company headlines'],
  ['alpaca', 'Alpaca IEX', 'TAPE', 'alpaca', 'AAPL', 'US bid, ask and last trade'],
  ['sec', 'SEC EDGAR', 'FIL', 'filings', 'AAPL', 'Issuer and insider filings'],
  ['treasury', 'US Treasury', 'YC', 'curve', 'US', 'Par yields and spreads'],
  ['boc', 'Bank of Canada', 'BOC', 'boc', 'CA', 'CAD rates and policy target'],
  ['bls', 'US BLS', 'BLS', 'bls', 'CUUR0000SA0', 'CPI, employment and earnings'],
  ['wb', 'World Bank', 'WB', 'wb', 'NY.GDP.MKTP.KD.ZG', '20 economies'],
  ['cot', 'CFTC', 'COT', 'cot', 'US', 'Futures positioning'],
]
export function Connections() {
  const { run, state } = useDesk()
  const [checks, set] = useState<Record<string, string>>({})
  const status = (id: string) => state.connections?.[id as keyof typeof state.connections]
  const ready = (id: string) =>
    id === 'sec'
      ? state.secContact
      : (status(id)?.configured ?? !['massive', 'fmp', 'fred', 'finnhub', 'alpaca'].includes(id))
  async function verify([id, , , kind, s]: string[]) {
    if (!ready(id)) return
    set((prev) => ({ ...prev, [id]: 'Checking…' }))
    try {
      const d = await dataset(kind, s, true)
      if (d.error) throw Error(d.error)
      set((prev) => ({ ...prev, [id]: 'OK · ' + stamp(d.fetched).slice(11) + ' UTC' }))
    } catch (e) {
      set((prev) => ({ ...prev, [id]: String((e as Error).message) }))
    }
  }
  return (
    <>
      <div className="tools">
        <b>Data connections</b>
        <span className="spacer" />
        <button
          className="primary"
          disabled={Object.values(checks).includes('Checking…')}
          onClick={() => connections.forEach((row) => void verify(row))}
        >
          Check all
        </button>
      </div>
      <div className="note">
        Manage credentials in GSA → Data Connections. Checks use a sample request per source and respect local
        caches. Open a function to inspect observation times.
      </div>
      <table>
        <thead>
          <tr>
            <th>Source</th>
            <th>Function</th>
            <th>Coverage</th>
            <th>Access</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {connections.map((row) => {
            const [id, name, fn, , , info] = row,
              st = status(id),
              ok = ready(id)
            const label = !ok
              ? id === 'sec'
                ? 'Contact needed'
                : 'Key needed'
              : checks[id] ||
                st?.error ||
                (st?.checked
                  ? 'OK · ' + stamp(st.checked).slice(11) + ' UTC'
                  : st || id === 'sec'
                    ? 'Configured'
                    : 'Public')
            return (
              <tr key={id}>
                <td>{name}</td>
                <td>
                  <button className="link" onClick={() => run(fn)}>
                    {fn}
                  </button>
                </td>
                <td>{info}</td>
                <td className={label.startsWith('OK') ? 'up' : ''} style={{ whiteSpace: 'normal' }}>
                  {label}
                </td>
                <td>
                  <button disabled={!ok || label === 'Checking…'} onClick={() => verify(row)}>
                    Check
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="strip">Daily market history · Yahoo Finance</div>
    </>
  )
}
export function Dataset({ fn, s }: { fn: Fn; s: string }) {
  if (fn === 'TAPE') return <Tape s={s} />
  if (fn === 'FMP') return <Profile s={s} />
  return <Observations fn={fn as 'BOC' | 'WB' | 'FRED' | 'BLS' | 'COT'} />
}
function Observations({ fn }: { fn: keyof typeof indicators | 'COT' }) {
  const options: Record<string, string> = fn === 'COT' ? {} : indicators[fn]
  const [id, change] = useState(fn === 'BOC' ? 'CA' : Object.keys(options)[0] || 'US')
  const [query, filter] = useState(''),
    [selected, select] = useState(''),
    [sort, order] = useState('default')
  const [custom, edit] = useState('')
  const { data: d, error } = useData(fn.toLowerCase(), id)
  const cot = fn === 'COT',
    multi = cot || fn === 'BOC' || fn === 'WB'
  const rows = (d?.rows || []).filter((r: Series) =>
    (r.id + ' ' + r.name).toLowerCase().includes(query.toLowerCase()),
  )
  const delta = (r: Series) =>
    cot && r.points[1]?.date !== d.previous ? NaN : r.points[0].value - r.points[1]?.value
  if (sort === 'value') rows.sort((a: Series, b: Series) => b.points[0].value - a.points[0].value)
  if (sort === 'change')
    rows.sort((a: Series, b: Series) => (Math.abs(delta(b)) || 0) - (Math.abs(delta(a)) || 0))
  const row = rows.find((r: Series) => r.id === selected) || rows[0]
  const yearChange = (r: Series) => {
    const p = r.points[0],
      year = Number(p.date.slice(0, 4)) - 1,
      prior = r.points.find((x) => x.date === year + p.date.slice(4))
    return prior?.value && prior.value > 0 ? signed((p.value / prior.value - 1) * 100, 2) + '%' : '—'
  }
  const fmt = (v: number, k = 4) => (Math.abs(v) >= 1e6 && !cot ? compact(v) : num(v, cot ? 0 : k))
  return (
    <>
      <div className="tools">
        {fn !== 'COT' && fn !== 'BOC' && (
          <select aria-label="Indicator" value={id} onChange={(e) => change(e.target.value)}>
            {!Object.hasOwn(options, id) && <option>{id}</option>}
            {Object.entries(options).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        )}
        {fn === 'FRED' && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (custom) change(custom.toUpperCase().trim())
            }}
          >
            <input
              placeholder="Series ID"
              aria-label="FRED series ID"
              value={custom}
              onChange={(e) => edit(e.target.value)}
            />
            <button>Load</button>
          </form>
        )}
        {multi && (
          <>
            <input
              aria-label="Filter series"
              placeholder={cot ? 'Contract or code' : 'Filter'}
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
            <select aria-label="Rank series" value={sort} onChange={(e) => order(e.target.value)}>
              <option value="default">{cot ? 'Open interest' : 'Default'}</option>
              <option value="value">Latest value</option>
              <option value="change">Largest move</option>
            </select>
          </>
        )}
        {fn === 'FRED' && (
          <a
            className="link"
            target="_blank"
            rel="noreferrer"
            href={'https://fred.stlouisfed.org/series/' + encodeURIComponent(id)}
          >
            Series notes ↗
          </a>
        )}
      </div>
      {!d ? (
        <Empty>{error}</Empty>
      ) : !row ? (
        <Empty>No matching series.</Empty>
      ) : (
        <>
          <Source d={d} />
          <div className="strip">
            {row.name} · {row.id} {cot ? ' · Noncommercial net' : ''}
            <span className="spacer" />
            {row.points[0].date} <b>{fmt(row.points[0].value, fn === 'BOC' ? 6 : 3)}</b>
            <span className={tone(delta(row))}>{signed(delta(row), cot ? 0 : 4)}</span>
          </div>
          <div className="curve">
            <Spark w={520} h={88} values={row.points.map((p: any) => p.value).reverse()} color="#92b5ff" />
          </div>
          <div className="source">
            {row.points.at(-1).date} — {row.points[0].date} · {row.points.length} observations · change in
            series units
            {(fn === 'BLS' && id.startsWith('CU')) || (fn === 'FRED' && id === 'CPIAUCSL')
              ? ' · YoY ' + yearChange(row)
              : ''}
            {cot ? ' · net = long − short, spreads excluded' : ''}
          </div>
          {multi && (
            <div className="seriesGrid">
              <table>
                <thead>
                  <tr>
                    <th>{cot ? 'Contract' : 'Series'}</th>
                    <th>Date</th>
                    {cot && (
                      <>
                        <th>Open int.</th>
                        <th>Long</th>
                        <th>Short</th>
                        <th>Comm. net</th>
                      </>
                    )}
                    <th>{cot ? 'Noncomm. net' : 'Latest'}</th>
                    <th>Δ</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r: any) => (
                    <tr key={r.id} className={row.id === r.id ? 'chosen' : ''} onClick={() => select(r.id)}>
                      <td>
                        <button onClick={() => select(r.id)} title={r.name}>
                          {r.name}
                        </button>
                      </td>
                      <td>{r.points[0].date}</td>
                      {cot && (
                        <>
                          <td>{num(r.open, 0)}</td>
                          <td>{num(r.long, 0)}</td>
                          <td>{num(r.short, 0)}</td>
                          <td>{num(r.commercial, 0)}</td>
                        </>
                      )}
                      <td>{fmt(r.points[0].value, fn === 'BOC' ? 6 : 3)}</td>
                      <td className={tone(delta(r))}>{signed(delta(r), cot ? 0 : 4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="strip">{row.name} · History</div>
          <table>
            <thead>
              <tr>
                <th>Period</th>
                <th>Value</th>
                <th>Δ prior observation</th>
              </tr>
            </thead>
            <tbody>
              {row.points.map((p: any, i: number) => (
                <tr key={p.date}>
                  <td>{p.date}</td>
                  <td>{num(p.value, cot ? 0 : fn === 'BOC' ? 6 : 3)}</td>
                  <td>{signed(p.value - row.points[i + 1]?.value, cot ? 0 : 4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  )
}
function Tape({ s }: { s: string }) {
  const { watch, pick, run } = useDesk()
  const [auto, setAuto] = useState(true),
    [tick, refresh] = useState(0)
  const symbols = [...new Set([s, ...watch])]
    .filter((x) => /^[A-Z][A-Z0-9.\-]{0,14}$/.test(x))
    .slice(0, 16)
    .join(',')
  const { data, error } = useData('alpaca', symbols, tick)
  useEffect(() => {
    if (!auto || error) return
    const timer = setInterval(() => {
      if (!document.hidden) refresh((t) => t + 1)
    }, 10000)
    return () => clearInterval(timer)
  }, [auto, error])
  return (
    <>
      <div className="tools">
        IEX · linked US symbol + watchlist
        <span className="spacer" />
        <button onClick={() => setAuto(!auto)}>{auto ? 'Pause 10s polling' : 'Resume polling'}</button>
        <button onClick={() => refresh((t) => t + 1)}>Refresh</button>
      </div>
      {!data ? (
        <Empty>{error}</Empty>
      ) : (
        <>
          <Source d={data} />
          <table>
            <thead>
              <tr>
                {['Symbol', 'Last', 'Trade UTC', 'Bid', 'Ask', 'Spread bp', 'Quote UTC', 'Day vol'].map(
                  (k) => (
                    <th key={k}>{k}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r: any) => (
                <tr key={r.symbol} onClick={() => pick(r.symbol)} onDoubleClick={() => run(r.symbol + ' GP')}>
                  <td>{r.symbol}</td>
                  <td>{num(r.last)}</td>
                  <td>{r.trade ? stamp(r.trade).slice(5) : '—'}</td>
                  <td>{num(r.bid)}</td>
                  <td>{num(r.ask)}</td>
                  <td>
                    {r.bid && r.ask >= r.bid ? num((20000 * (r.ask - r.bid)) / (r.bid + r.ask), 1) : '—'}
                  </td>
                  <td className={Date.now() - r.at > 30000 ? 'dn' : ''}>
                    {r.at ? stamp(r.at).slice(5) : '—'}
                  </td>
                  <td>{compact(r.volume)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="note">
            Single venue. Red timestamps are older than 30 seconds. Quotes and trades can differ in age.
            Double-click a symbol for its daily chart.
          </div>
        </>
      )}
    </>
  )
}
function Profile({ s }: { s: string }) {
  const { data, error } = useData('profile', s)
  if (!data) return <Empty>{error}</Empty>
  return (
    <>
      <Source d={data} />
      <table>
        <tbody>
          {data.rows.map((x: any) => (
            <tr key={x.field}>
              <td>{x.field.replace(/([a-z])([A-Z])/g, '$1 $2')}</td>
              <td style={{ whiteSpace: 'normal', textAlign: 'left' }}>
                {typeof x.value === 'number' ? num(x.value) : x.value}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
