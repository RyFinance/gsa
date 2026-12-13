import React, { useEffect, useState } from 'react'
import { type Fn, valid, last, stale } from './model.ts'
import { useData, useDesk, Empty, num, pc, compact, Source, Tabs } from './ui.tsx'
import { align, corr } from './quant.ts'

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' }).format(new Date())
function Calendar({ earnings }: { earnings: boolean }) {
  const { pick, run } = useDesk()
  const [day, set] = useState(today),
    [filter, search] = useState('')
  const { data, error } = useData(earnings ? 'earnings' : 'economy', earnings ? day : 'US')
  const rows = data?.rows?.filter(
    (r: any) =>
      (earnings || r.date >= day) &&
      [r.name, r.symbol].join(' ').toLowerCase().includes(filter.toLowerCase()),
  )
  return (
    <>
      <div className="tools">
        {earnings ? 'On' : 'From'}
        <input type="date" style={{ width: '12em' }} value={day} onChange={(e) => set(e.target.value)} />
        <input placeholder="Filter" value={filter} onChange={(e) => search(e.target.value)} />
        <button onClick={() => set(today())}>Today</button>
      </div>
      {!data ? (
        <Empty>{error}</Empty>
      ) : (
        <>
          <Source d={data} />
          {!rows.length ? (
            <Empty>No releases returned for this selection.</Empty>
          ) : earnings ? (
            <table>
              <thead>
                <tr>
                  {['Symbol', 'Session', 'Market cap', 'Qtr', 'EPS est', 'Analysts', 'Prior EPS'].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r: any, i: number) => (
                  <tr
                    key={i}
                    title={r.name}
                    onClick={() => valid(r.symbol) && pick(r.symbol)}
                    onDoubleClick={() => valid(r.symbol) && run(r.symbol + ' DES')}
                  >
                    <td>{r.symbol}</td>
                    <td>{r.time?.replace('time-', '')}</td>
                    <td>{r.marketCap}</td>
                    <td>{r.fiscalQuarterEnding}</td>
                    <td>{r.epsForecast}</td>
                    <td>{r.noOfEsts}</td>
                    <td>{r.lastYearEPS}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Release</th>
                  <th>Date</th>
                  <th>ET</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r: any, i: number) => (
                  <tr key={i}>
                    <td style={{ whiteSpace: 'normal' }}>{r.name}</td>
                    <td>{r.date}</td>
                    <td>{r.time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="note">
            Scheduled releases can change.{' '}
            {earnings
              ? 'Nasdaq calendar estimates. Double-click a symbol to research it.'
              : 'US Bureau of Labor Statistics calendar only. Times are Eastern.'}
          </div>
        </>
      )}
    </>
  )
}
function Peer({ s }: { s: string }) {
  const { feed, pick } = useDesk(),
    q = feed[s]
  const { data, error } = useData(q?.kind === 'EQUITY' ? 'annual' : '', s)
  if (q && q.kind !== 'EQUITY')
    return (
      <tr>
        <td>{s}</td>
        <td colSpan={8}>{q.kind} · company accounts unavailable</td>
      </tr>
    )
  if (!q)
    return (
      <tr>
        <td>{s}</td>
        <td colSpan={8}>Waiting for instrument details</td>
      </tr>
    )
  const dates = Object.keys(data?.rows ?? {})
    .sort()
    .reverse()
  const x = data?.rows[dates[0]],
    prior = data?.rows[dates[1]]
  const sales = (v: any) => v?.TotalRevenue ?? v?.OperatingRevenue
  const cap = q && data && q.currency === data.units ? last(q)! * x?.OrdinarySharesNumber : NaN
  const growth = prior && sales(prior) > 0 ? sales(x) / sales(prior) - 1 : NaN
  return (
    <tr onClick={() => pick(s)} title={error || data?.error || q?.name}>
      <td>
        {s}
        {q && stale(q) ? ' *' : ''}
      </td>
      <td>{dates[0] || (error ? 'N/A' : '…')}</td>
      <td>{data?.units}</td>
      <td>{compact(cap)}</td>
      <td>{pc(growth)}</td>
      <td>{pc(x?.OperatingIncome / sales(x))}</td>
      <td>{num(cap / sales(x))}</td>
      <td>{num(x?.NetIncome > 0 ? cap / x.NetIncome : undefined)}</td>
      <td>{pc(x?.FreeCashFlow / cap)}</td>
    </tr>
  )
}
function Peers({ s, relative }: { s: string; relative: boolean }) {
  const { feed, need, watch, b } = useDesk()
  const [symbols, set] = useState<string[]>([...new Set([s, ...watch])].slice(0, 8))
  const [window, range] = useState('126')
  useEffect(() => {
    symbols.forEach((k) => need(k))
  }, [symbols.join()])
  return (
    <>
      <div className="tools">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const value = String(new FormData(e.currentTarget).get('symbols'))
            const list = [...new Set(value.trim().toUpperCase().split(/[ ,]+/).filter(valid))]
            if (list.length) set(list.slice(0, 12))
          }}
        >
          <input
            style={{ width: '21em' }}
            aria-label="Peer tickers"
            name="symbols"
            key={symbols.join()}
            defaultValue={symbols.join(' ')}
          />
          <button>Apply</button>
        </form>
        <button onClick={() => set(watch.slice(0, 12))} disabled={!watch.length}>
          Watchlist
        </button>
        <button
          onClick={() => set(b.positions.map((p) => p.symbol).slice(0, 12))}
          disabled={!b.positions.length}
        >
          Holdings
        </button>
      </div>
      {relative ? (
        <>
          <table>
            <thead>
              <tr>
                {[
                  'Symbol',
                  'FY end',
                  'CCY',
                  'Est. cap',
                  'Sales YoY',
                  'Op margin',
                  'P/S',
                  'P/E',
                  'FCF yield',
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {symbols.map((k) => (
                <Peer s={k} key={k} />
              ))}
            </tbody>
          </table>
          <div className="note">
            Yahoo Finance · up to 12 names. Estimated market cap uses latest daily price × fiscal year-end
            ordinary shares, with matching currencies. Latest annual fundamentals, not trailing twelve months.
            Sales use total revenue or operating revenue when absent. Later share changes, ADRs and splits can
            distort multiples. * stale mark.
          </div>
        </>
      ) : (
        <>
          <div className="tools">
            Paired returns
            <Tabs items={['21', '63', '126', '252']} value={window} set={range} />
          </div>
          <table>
            <thead>
              <tr>
                <th>ρ</th>
                {symbols.map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {symbols.map((k) => (
                <tr key={k}>
                  <td>{k}</td>
                  {symbols.map((j) => {
                    const a = feed[k],
                      b = feed[j]
                    const pair = a && b && align([a, b], Number(window))
                    const v =
                      pair && pair.dates.length === Number(window)
                        ? corr(pair.series[0], pair.series[1])
                        : NaN
                    return (
                      <td
                        key={j}
                        title={
                          pair
                            ? pair.dates[0] + ' – ' + pair.dates.at(-1) + ' · n=' + pair.dates.length
                            : 'Unavailable'
                        }
                        style={{
                          backgroundColor:
                            v >= 0
                              ? 'rgba(54,159,210,' + v * 0.42 + ')'
                              : 'rgba(206,125,49,' + Math.abs(v) * 0.45 + ')',
                        }}
                      >
                        {num(v)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="note">
            Pearson correlations · adjusted returns on identical local date intervals. Hover for period. Each
            pair may cover different dates. No time-zone adjustment or inference of causation.
          </div>
        </>
      )}
    </>
  )
}
export function Discovery({ s, fn }: { s: string; fn: Fn }) {
  if (fn === 'ECO' || fn === 'ERN') return <Calendar earnings={fn === 'ERN'} />
  return <Peers s={s} relative={fn === 'RV'} />
}
