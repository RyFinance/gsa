import React, { useEffect, useState } from 'react'
import { type Fn, groups, labels, change, last, stale, valid } from './model.ts'
import {
  useData,
  useDesk,
  Empty,
  num,
  pct,
  signed,
  pc,
  tone,
  compact,
  stamp,
  Tabs,
  Spark,
  Source,
  Nav,
} from './ui.tsx'
import { sd } from './quant.ts'
import { ArrowUpRight, Star } from 'lucide-react'
export function Monitor({ fn, s }: { fn: Fn; s: string }) {
  const { feed, pick, watch, star, need, errors, run } = useDesk()
  const [fold, foldSet] = useState<string[]>([])
  const [group, set] = useState('Global'),
    [sort, order] = useState(''),
    [filter, setFilter] = useState(''),
    [asc, dir] = useState(false)
  const names = Object.keys(groups)
  const lists: Record<string, string> = { ...groups, Watch: watch.join(' ') }
  const sections =
    fn === 'MON'
      ? ['Watch']
      : fn === 'WEI'
        ? names.slice(0, 2)
        : fn === 'FX'
          ? ['Rates & FX']
          : fn === 'EQS'
            ? ['Equities', 'Funds', 'Sectors', 'Watch']
            : group === 'Global'
              ? names.slice(0, 5)
              : [group]
  const symbols = [...new Set(sections.flatMap((k) => lists[k].split(' ').filter(Boolean)))]
  useEffect(() => {
    symbols.forEach((s) => need(s))
  }, [symbols.join()])
  const extended = fn === 'EQS'
  const metrics = [
    'Security',
    'Last',
    'Chg',
    '% Chg',
    '20D',
    ...(extended ? ['63D', 'Vol 20', 'Volume'] : []),
  ]
  const vals = (x: string) => {
    const q = feed[x],
      p = last(q),
      a = q?.bars.slice(-21) ?? []
    return [
      labels[x] || x,
      p,
      p && a.length > 1 ? p - a.at(-2)!.c : undefined,
      change(q),
      change(q, 20),
      change(q, 63),
      a.length === 21 ? sd(a.slice(1).map((v, i) => v.c / a[i].c - 1)) * Math.sqrt(252) : undefined,
      a.at(-1)?.v,
    ]
  }
  const rows = sort || extended ? ['Results'] : sections
  const moves = symbols.map((x) => change(feed[x])).filter((x) => x != null)
  const up = moves.filter((x) => x > 0).length,
    dn = moves.filter((x) => x < 0).length
  return (
    <div className="column">
      <div className="tools market-filter">
        {fn === 'WORLD' && (
          <select aria-label="Market group" value={group} onChange={(e) => set(e.target.value)}>
            {['Global', ...names, 'Watch'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        )}
        {fn === 'MON' ? (
          <button onClick={() => star(s)}>
            {watch.includes(s) ? 'Remove' : 'Add'} {s}
          </button>
        ) : (
          <input
            placeholder="Filter…"
            aria-label="Filter market"
            value={filter}
            onChange={(e) => setFilter(e.target.value.toUpperCase())}
          />
        )}
        <span className="spacer" />
        <small className="up">▲ {up}</small>
        <small className="dn">▼ {dn}</small>
        <small>
          {moves.length} / {symbols.length}
        </small>
      </div>
      <div className="scroll">
        <table className="monitor">
          <thead>
            <tr>
              {metrics.map((k) => (
                <th
                  key={k}
                  onClick={() => {
                    order(k === sort && asc ? '' : k)
                    dir(k === sort && !asc)
                  }}
                >
                  {k}
                  {k === sort ? (asc ? ' ↑' : ' ↓') : ''}
                </th>
              ))}
              {fn === 'MON' && <th />}
            </tr>
          </thead>
          {rows.map((k) => {
            const a = (k === 'Results' ? symbols : lists[k].split(' ').filter(Boolean)).filter((x) =>
              (x + ' ' + labels[x] + ' ' + feed[x]?.name).toUpperCase().includes(filter),
            )
            if (sort)
              a.sort((x, y) => {
                const v = vals(x)[metrics.indexOf(sort)],
                  w = vals(y)[metrics.indexOf(sort)]
                return v == null ? 1 : w == null ? -1 : (asc ? 1 : -1) * (v > w ? 1 : v === w ? 0 : -1)
              })
            if (!a.length) return null
            return (
              <tbody key={k}>
                {rows.length > 1 && (
                  <tr className="group">
                    <td colSpan={metrics.length}>
                      <button
                        aria-expanded={!fold.includes(k)}
                        onClick={() =>
                          foldSet((old) => (old.includes(k) ? old.filter((v) => v !== k) : [...old, k]))
                        }
                      >
                        <span>{fold.includes(k) ? '▸' : '▾'}</span>
                        {k}
                        <small>{a.length}</small>
                      </button>
                    </td>
                  </tr>
                )}
                {(rows.length === 1 || !fold.includes(k)) &&
                  a.map((x) => {
                    const q = feed[x],
                      p = last(q),
                      d = change(q),
                      v = vals(x)
                    return (
                      <tr
                        key={x}
                        tabIndex={0}
                        className={s === x ? 'selected' : ''}
                        title={
                          q
                            ? q.name +
                              ' • ' +
                              q.currency +
                              ' • ' +
                              stamp(q.asof) +
                              ' UTC • ' +
                              q.source +
                              (q.error ? ' • ' + q.error : '')
                            : errors[x] || x
                        }
                        onDoubleClick={() => run(x + ' GP')}
                        onClick={() => pick(x)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') pick(x)
                        }}
                      >
                        <td>
                          {labels[x] || x}{' '}
                          {q && stale(q) ? (
                            <small className="dn">OLD</small>
                          ) : q?.partial ? (
                            <small>~</small>
                          ) : null}
                        </td>
                        <td>{p == null ? (errors[x] ? 'N/A' : '…') : num(p, x.includes('=X') ? 4 : 2)}</td>
                        <td className={tone(d)}>{signed(v[2] as number, x.includes('=X') ? 4 : 2)}</td>
                        <td className={tone(d)}>{pct(d)}</td>
                        {extended ? (
                          <>
                            {[20, 63].map((n) => (
                              <td key={n} className={tone(change(q, n))}>
                                {pct(change(q, n))}
                              </td>
                            ))}
                            <td>{pc(v[6] as number)}</td>
                            <td>{compact(q?.bars.at(-1)?.v)}</td>
                          </>
                        ) : (
                          <td className="spark-cell">
                            {q && <Spark values={q.bars.slice(-21).map((b) => b.c)} w={62} h={17} />}
                          </td>
                        )}
                        {fn === 'MON' && (
                          <td>
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                star(x)
                              }}
                            >
                              ×
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
              </tbody>
            )
          })}
        </table>
        {!symbols.length && <Empty>Use the star on a chart to add an instrument.</Empty>}
      </div>
      <div className="source">
        Yahoo Finance · daily · ~ partial <button onClick={() => run('DATA')}>Sources</button>
      </div>
    </div>
  )
}
export function Sectors() {
  const { feed, pick, need } = useDesk()
  const [range, set] = useState('1D')
  const keys = groups.Sectors.split(' ')
  useEffect(() => {
    keys.forEach((s) => need(s))
  }, [])
  const vals = keys
    .map((s) => ({ s, d: change(feed[s], range === '1D' ? 1 : range === '1M' ? 21 : 63) }))
    .sort((x, y) => (y.d ?? -Infinity) - (x.d ?? -Infinity))
  const max = Math.max(0.001, ...vals.map((v) => Math.abs(v.d || 0)))
  return (
    <>
      <div className="tools">
        <Tabs items={['1D', '1M', '3M']} value={range} set={set} />
        <span className="spacer" />
        <small>US ETFs</small>
      </div>
      <table className="sector">
        <tbody>
          {vals.map(({ s, d }) => (
            <tr key={s} title={s + ' · ' + feed[s]?.bars.at(-1)?.date} onClick={() => pick(s)}>
              <td>
                <small>{s}</small>
                {labels[s]}
              </td>
              <td className={tone(d)}>
                <div className="track">
                  <div
                    style={{
                      width: (Math.abs(d || 0) / max) * 50 + '%',
                      left: d && d < 0 ? 50 + (d / max) * 50 + '%' : '50%',
                    }}
                  />
                </div>
              </td>
              <td className={tone(d)}>{pct(d)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="source">Yahoo Finance · daily price change</div>
    </>
  )
}
const fieldOrder =
  'TotalRevenue OperatingRevenue CostOfRevenue GrossProfit ResearchAndDevelopment OperatingIncome NetIncome DilutedEPS OperatingCashFlow CapitalExpenditure FreeCashFlow CashAndCashEquivalents TotalAssets TotalDebt StockholdersEquity OrdinarySharesNumber'.split(
    ' ',
  )
export function Intelligence({ s, fn }: { s: string; fn: Fn }) {
  const { feed, errors, star, watch, run } = useDesk(),
    q = feed[s]
  const [freq, set] = useState('Annual')
  const { state } = useDesk()
  const [financialSource, chooseSource] = useState(state.connections?.fmp.configured ? 'FMP' : 'Yahoo')
  const [form, filter] = useState('')
  const [date, choose] = useState('')
  const sourceToggle =
    fn === 'FA' ? (
      <div className="tools">
        {financialSource === 'SEC' ? (
          <span>Annual</span>
        ) : (
          <Tabs items={['Annual', 'Quarterly']} value={freq} set={set} />
        )}
        <select
          aria-label="Statement source"
          value={financialSource}
          onChange={(e) => chooseSource(e.target.value)}
        >
          <option>Yahoo</option>
          <option>FMP</option>
          <option value="SEC">SEC XBRL</option>
        </select>
        <Nav items={['FMP', 'FIL']} s={s} />
      </div>
    ) : null
  const kind =
    fn === 'FA'
      ? financialSource === 'SEC'
        ? 'xbrl'
        : financialSource === 'FMP'
          ? 'fmp' + freq
          : freq.toLowerCase()
      : fn === 'WIRE'
        ? 'finnhub'
        : fn === 'FIL'
          ? 'filings'
          : fn === 'YC'
            ? 'curve'
            : ['NEWS', 'DES'].includes(fn)
              ? 'search'
              : ''
  const { data: d, error } = useData(kind, fn === 'YC' ? 'US' : s)
  if (kind && !d)
    return (
      <>
        {sourceToggle}
        <Empty>
          {error || 'Retrieving ' + kind + '…'}{' '}
          {fn === 'FIL' && (
            <a
              target="_blank"
              rel="noreferrer"
              href={'https://www.sec.gov/edgar/search/#/q=' + encodeURIComponent(s)}
            >
              Open EDGAR ↗
            </a>
          )}
        </Empty>
      </>
    )
  if (fn === 'NEWS' || fn === 'WIRE')
    return (
      <>
        {state.connections?.finnhub.configured && (
          <div className="tools">
            <Tabs
              items={['Yahoo', 'Finnhub']}
              value={fn === 'WIRE' ? 'Finnhub' : 'Yahoo'}
              set={(v) => run(s + (v === 'Yahoo' ? ' NEWS' : ' WIRE'))}
            />
          </div>
        )}
        <div className="news">
          {!d.news.length && <Empty>No headlines returned.</Empty>}
          {d.news.map((n: any) => (
            <a key={n.url} href={n.url} target="_blank" rel="noreferrer">
              <time title={stamp(n.t) + ' UTC'}>
                {stamp(n.t).slice(5, 10)} <b>{stamp(n.t).slice(-5)}</b>
              </time>
              <small title={n.source}>{n.source}</small>
              <span>{n.title}</span>
              <ArrowUpRight size={12} />
            </a>
          ))}
        </div>
        <Source d={d} />
      </>
    )
  if (fn === 'YC') {
    const period = Math.max(
      0,
      d.rows.findIndex((r: any) => r.date === date),
    )
    const a = d.rows[period],
      b = d.rows[period + 1],
      keys = Object.keys(a).slice(1)
    return (
      <>
        <div className="tools">
          Treasury par yields · %{' '}
          <select aria-label="Yield date" value={a.date} onChange={(e) => choose(e.target.value)}>
            {d.rows.map((r: any) => (
              <option key={r.date} value={r.date}>
                {r.date}
              </option>
            ))}
          </select>{' '}
          10Y − 2Y {signed((a.BC_10YEAR - a.BC_2YEAR) * 100, 0)} bp
        </div>
        <div className="curve">
          <Spark values={keys.map((k) => a[k])} color="#92b5ff" w={450} h={88} />
        </div>
        <table>
          <thead>
            <tr>
              <th>Tenor</th>
              <th>Yield</th>
              <th>Prior</th>
              <th>Δ bp</th>
              <th>20 obs bp</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k}>
                <td>{k.slice(3)}</td>
                <td>{num(a[k])}</td>
                <td>{num(b?.[k])}</td>
                <td>{signed((a[k] - b?.[k]) * 100, 0)}</td>
                <td>{signed((a[k] - d.rows[period + 20]?.[k]) * 100, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Source d={d} />
      </>
    )
  }
  if (fn === 'FIL') {
    const forms = d.rows.filter((r: any) =>
      form === 'insider' ? /^[345](\/A)?$/.test(r.form) : r.form.startsWith(form),
    )
    return (
      <>
        <div className="strip">
          {d.name} · {d.sic}
          <span className="spacer" />
          <select aria-label="Filing form" value={form} onChange={(e) => filter(e.target.value)}>
            <option value="">All forms</option>
            <option value="insider">Insider · 3 / 4 / 5</option>
            <option value="13F">13F</option>
            <option value="10-K">10-K</option>
            <option value="10-Q">10-Q</option>
            <option value="8-K">8-K</option>
          </select>
        </div>
        <table>
          <thead>
            <tr>
              <th>Form</th>
              <th>Filed</th>
              <th>Report date</th>
            </tr>
          </thead>
          <tbody>
            {!forms.length && (
              <tr>
                <td colSpan={3}>
                  No matching recent forms. For 13F enter the filing manager’s CIK with FIL.
                </td>
              </tr>
            )}
            {forms.map((v: any, i: number) => (
              <tr key={i}>
                <td>
                  <a target="_blank" href={v.url} rel="noreferrer">
                    {v.form} ↗
                  </a>
                </td>
                <td>{v.date}</td>
                <td>{v.report}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Source d={d} />
      </>
    )
  }
  if (fn === 'FA') {
    const dates = Object.keys(d.rows).sort().reverse(),
      keys = Array.from(new Set<string>(dates.flatMap((k) => Object.keys(d.rows[k])))).sort(
        (a, b) => fieldOrder.indexOf(a) - fieldOrder.indexOf(b),
      )
    const ratios: Record<string, (x: any) => number> = {
      'Operating margin': (x) => x.OperatingIncome / (x.TotalRevenue ?? x.OperatingRevenue),
      'Net margin': (x) => x.NetIncome / (x.TotalRevenue ?? x.OperatingRevenue),
      'Debt / equity': (x) => x.TotalDebt / x.StockholdersEquity,
      'FCF margin': (x) => x.FreeCashFlow / (x.TotalRevenue ?? x.OperatingRevenue),
    }
    return (
      <>
        {sourceToggle}
        <div className="tools">
          <small>{d.units} MM · shares MM · EPS units</small>
        </div>
        <table>
          <thead>
            <tr>
              <th>Period end</th>
              {dates.map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...keys, ...Object.keys(ratios)].map((key) => (
              <tr key={key}>
                <td>{key.replace(/([a-z])([A-Z])/g, '$1 $2')}</td>
                {dates.map((k) => {
                  const x = d.rows[k]
                  return (
                    <td key={k}>
                      {ratios[key] ? pc(ratios[key](x)) : num(x[key] / (key.endsWith('EPS') ? 1 : 1e6))}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <Source d={d} />
        <div className="note">
          Latest provider revisions. Period dates are provider labels. Missing fields are omitted. Not
          point-in-time statements.
        </div>
      </>
    )
  }
  if (!q) return <Empty>{errors[s]}</Empty>
  if (fn === 'HP')
    return (
      <>
        <Source d={q} />
        <table>
          <thead>
            <tr>
              {['Date', 'Open', 'High', 'Low', 'Close', 'Adj close', 'Volume'].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {q.bars
              .slice()
              .reverse()
              .map((b) => (
                <tr key={b.t}>
                  <td>{b.date}</td>
                  {[b.o, b.h, b.l, b.c, b.a, b.v].map((v, i) => (
                    <td key={i}>{num(v, i === 5 ? 0 : 4)}</td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </>
    )
  if (fn === 'DVD')
    return (
      <>
        <Source d={q} />
        {!q.actions.length && <Empty>No reported events in the price window.</Empty>}
        <table>
          <tbody>
            {q.actions.map((a, i) => (
              <tr key={i}>
                <td>{a.date}</td>
                <td>{a.type}</td>
                <td>
                  {a.value} {a.type === 'Distribution' ? q.currency : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    )
  const m = d.matches.find((x: any) => x.symbol === s),
    bars = q.bars.slice(-252)
  return (
    <>
      <div className="strip">
        <button onClick={() => star(s)}>
          <Star size={14} fill={watch.includes(s) ? 'currentColor' : 'none'} />
        </button>
        {q.name}
      </div>
      <div className="tools">
        <Nav items={['GP', 'HP', 'FA', 'RV', 'DVD', 'FIL', 'NEWS', 'ORD']} s={s} />
      </div>
      <table>
        <tbody>
          {Object.entries({
            Type: q.kind,
            Venue: q.exchange,
            Currency: q.currency,
            'Time zone': q.zone,
            Sector: m?.sector,
            Industry: m?.industry,
            Last: num(last(q)),
            'As of UTC': stamp(q.asof),
            '252 bar high': num(Math.max(...bars.map((b) => b.h))),
            '252 bar low': num(Math.min(...bars.map((b) => b.l))),
            '1M price return': pct(change(q, 21)),
            '1Y price return': pct(change(q, 252)),
            'Last volume': compact(bars.at(-1)?.v),
          }).map(([k, v]) => (
            <tr key={k}>
              <td>{k}</td>
              <td>{String(v ?? '—')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="strip">Related search results</div>
      {d.matches.slice(0, 6).map((o: any) => (
        <button className="result" key={o.symbol} onClick={() => run(o.symbol + ' DES')}>
          {o.symbol} · {o.shortname} · {o.exchange}
        </button>
      ))}
      <Source d={q} />
    </>
  )
}
export function Alerts() {
  const { alerts, setAlerts, feed, need } = useDesk()
  return (
    <>
      <form
        className="tools"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget),
            s = String(f.get('sym')).toUpperCase()
          if (valid(s)) {
            setAlerts([...alerts, { s, above: f.get('way') === 'Above', price: Number(f.get('price')) }])
            need(s)
          }
        }}
      >
        <input required name="sym" placeholder="Symbol" pattern="[a-zA-Z0-9^][a-zA-Z0-9.=\-]{0,20}" />
        <select name="way">
          <option>Above</option>
          <option>Below</option>
        </select>
        <input required type="number" step="any" name="price" placeholder="Price" />
        <button className="primary">Add</button>
      </form>
      <div className="note">
        Checked against daily marks while this window is open. The bell counts triggered levels. Stale marks
        are excluded.
      </div>
      <table>
        <tbody>
          {alerts.map(({ s, above, price }, i) => (
            <tr key={i}>
              <td>{s}</td>
              <td>
                {above ? 'Above' : 'Below'} {price}
              </td>
              <td>{num(last(feed[s]))}</td>
              <td>
                {stale(feed[s])
                  ? 'Unavailable'
                  : (above ? last(feed[s])! > price : last(feed[s])! < price)
                    ? 'Hit'
                    : 'Watching'}
              </td>
              <td>
                <button onClick={() => setAlerts(alerts.filter((_, j) => i !== j))}>Remove</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
