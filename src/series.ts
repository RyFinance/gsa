export const indicators = {
  BLS: {
    CUUR0000SA0: 'CPI-U · index, NSA',
    CUSR0000SA0: 'CPI-U · index, SA',
    LNS14000000: 'Unemployment · %',
    CES0000000001: 'Nonfarm payrolls · thousands',
    CES0500000003: 'Hourly earnings · USD',
  },
  WB: {
    'NY.GDP.MKTP.KD.ZG': 'Real GDP growth · %',
    'NY.GDP.MKTP.CD': 'GDP · current USD',
    'NY.GDP.PCAP.CD': 'GDP per capita · USD',
    'FP.CPI.TOTL.ZG': 'Consumer inflation · %',
    'SL.UEM.TOTL.ZS': 'Unemployment · %',
    'SP.POP.TOTL': 'Population',
  },
  FRED: {
    FEDFUNDS: 'Fed funds · %',
    DGS10: '10Y Treasury · %',
    T10Y2Y: '10Y − 2Y · pp',
    CPIAUCSL: 'CPI-U · index',
    UNRATE: 'Unemployment · %',
    PAYEMS: 'Nonfarm payrolls · thousands',
    GDPC1: 'Real GDP · USD bn',
    BAMLH0A0HYM2: 'US high yield spread · %',
    VIXCLS: 'VIX · close',
  },
  BOC: {
    FXUSDCAD: 'USD/CAD',
    FXEURCAD: 'EUR/CAD',
    FXGBPCAD: 'GBP/CAD',
    FXJPYCAD: 'JPY/CAD',
    FXCNYCAD: 'CNY/CAD',
    FXAUDCAD: 'AUD/CAD',
    V39079: 'Overnight target · %',
  },
}
export type Point = { date: string; value: number }
export type Series = { id: string; name: string; points: Point[] }
export function points(items: [string, unknown][]) {
  const result = new Map<string, number>()
  for (const [date, raw] of items) {
    if (
      !/^\d{4}(-\d\d(-\d\d)?)?$/.test(date) ||
      !(typeof raw === 'number' || (typeof raw === 'string' && raw.trim()))
    )
      continue
    const n = Number(raw)
    if (Number.isFinite(n)) result.set(date, n)
  }
  return Array.from(result, ([date, value]) => ({ date, value })).sort((a, b) => b.date.localeCompare(a.date))
}
export function series(source: string, rows: Series[]) {
  const valid = rows.filter((r) => r.points.length)
  if (!valid.length) throw Error('No observations returned by ' + source)
  return { source, rows: valid }
}
