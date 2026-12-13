import { indicators, points, series, type Series } from './series.ts'
type Get = (url: string) => Promise<any>
export async function publicData(kind: string, id: string, json: Get) {
  if (kind === 'bls') {
    if (!Object.hasOwn(indicators.BLS, id)) throw Error('Unknown BLS series')
    const r = await json('https://api.bls.gov/publicAPI/v1/timeseries/data/' + id)
    const row = r.Results?.series?.find((x: any) => x.seriesID === id)
    if (!row || r.status !== 'REQUEST_SUCCEEDED')
      throw Error('BLS data unavailable. Check daily request limits.')
    return series('US Bureau of Labor Statistics', [
      {
        id,
        name: indicators.BLS[id as keyof typeof indicators.BLS],
        points: points(
          row.data
            .filter((x: any) => /^M(0[1-9]|1[0-2])$/.test(x.period))
            .map((x: any) => [x.year + '-' + x.period.slice(1), x.value]),
        ),
      },
    ])
  }
  if (kind === 'boc') {
    const codes = Object.keys(indicators.BOC)
    const data = await json(
      'https://www.bankofcanada.ca/valet/observations/' + codes.join(',') + '/JSON?recent=130',
    )
    return series(
      'Bank of Canada · daily averages and policy target',
      Object.entries(indicators.BOC).map(([id, name]) => ({
        id,
        name,
        points: points(data.observations.map((r: any) => [r.d, r[id]?.v])),
      })),
    )
  }
  if (kind === 'wb') {
    if (!Object.hasOwn(indicators.WB, id)) throw Error('Unknown World Bank indicator')
    const data = await json(
      'https://api.worldbank.org/v2/country/USA;CAN;GBR;DEU;FRA;JPN;CHN;IND;BRA;AUS;MEX;KOR;ITA;ESP;CHE;ZAF;IDN;RUS;SAU;TUR/indicator/' +
        id +
        '?format=json&mrnev=15&per_page=400',
    )
    if (!Array.isArray(data?.[1])) throw Error('No World Bank observations.')
    const groups = new Map<string, any[]>()
    for (const row of data[1]) {
      if (row.indicator?.id !== id || !row.countryiso3code) continue
      if (!groups.has(row.countryiso3code)) groups.set(row.countryiso3code, [])
      groups.get(row.countryiso3code)!.push(row)
    }
    return series(
      'World Bank · WDI · latest available year by country',
      Array.from(groups, ([id, values]) => ({
        id,
        name: values[0].country.value,
        points: points(values.map((r) => [r.date, r.value])),
      })).sort((a, b) => a.name.localeCompare(b.name)),
    )
  }
  if (kind === 'cot') {
    const params = new URLSearchParams({
      $select:
        'market_and_exchange_names,cftc_contract_market_code,report_date_as_yyyy_mm_dd,open_interest_all,noncomm_positions_long_all,noncomm_positions_short_all,comm_positions_long_all,comm_positions_short_all',
      $order: 'report_date_as_yyyy_mm_dd DESC,cftc_contract_market_code ASC',
      $limit: '4000',
    })
    const data = await json('https://publicreporting.cftc.gov/resource/6dca-aqww.json?' + params)
    return commitments(data)
  }
  throw Error('Unknown dataset')
}
export function commitments(data: any[]) {
  const contracts = new Map<
    string,
    Series & { long: number; short: number; open: number; commercial: number | null }
  >()
  const dates = [...new Set(data.map((x) => x.report_date_as_yyyy_mm_dd?.slice(0, 10)).filter(Boolean))]
    .sort()
    .reverse()
  for (const r of data) {
    const id = r.cftc_contract_market_code,
      name = r.market_and_exchange_names,
      date = r.report_date_as_yyyy_mm_dd?.slice(0, 10)
    const counts = [
      r.noncomm_positions_long_all,
      r.noncomm_positions_short_all,
      r.open_interest_all,
      r.comm_positions_long_all,
      r.comm_positions_short_all,
    ].map((v) => (v == null || String(v).trim() === '' ? NaN : Number(v)))
    const [long, short, open, cl, cs] = counts
    if (!id || !name || !date || !counts.slice(0, 3).every((n) => Number.isFinite(n) && n >= 0)) continue
    if (!contracts.has(id)) {
      if (date !== dates[0]) continue
      contracts.set(id, {
        id,
        name,
        long,
        short,
        open,
        commercial: Number.isFinite(cl - cs) ? cl - cs : null,
        points: [],
      })
    }
    const contract = contracts.get(id)!
    if (!contract.points.some((p) => p.date === date)) contract.points.push({ date, value: long - short })
  }
  const rows = Array.from(contracts.values()).sort((a, b) => b.open - a.open)
  if (!rows.length) throw Error('CFTC report unavailable.')
  return { source: 'CFTC · Legacy futures only · contracts', rows, previous: dates[1] }
}
