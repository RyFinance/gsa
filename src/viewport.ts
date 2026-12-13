import type { Bar, Quote } from './model.ts'

export function startIndex(bars: Bar[], range: string) {
  if (!bars.length) return 0
  if (/^\d+D$/.test(range)) {
    let days = parseInt(range)
    for (let i = bars.length - 1; i > 0; i--) if (bars[i].date !== bars[i - 1].date && !--days) return i
    return 0
  }
  if (range === 'All') return 0
  const end = bars.at(-1)!.date
  let from = end.slice(0, 4) + '-01-01'
  if (range !== 'YTD') {
    const date = new Date(end + 'T00:00:00Z'),
      day = date.getUTCDate()
    date.setUTCDate(1)
    date.setUTCMonth(date.getUTCMonth() - parseInt(range) * (range.endsWith('Y') ? 12 : 1))
    date.setUTCDate(
      Math.min(day, new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()),
    )
    from = date.toISOString().slice(0, 10)
  }
  return Math.max(
    0,
    bars.findIndex((b) => b.date >= from),
  )
}

// Long history is for display only. Keep the newest feed authoritative, including the partial bar.
export function extendQuote(recent: Quote, older?: Quote): Quote {
  if (!older || older.symbol !== recent.symbol || older.currency !== recent.currency || !recent.bars.length)
    return recent
  const first = recent.bars[0].date
  const earlier = older.bars.filter((b) => b.date < first)
  if (!earlier.length) return recent
  return {
    ...recent,
    bars: [...earlier, ...recent.bars],
    actions: [...older.actions.filter((a) => a.date < first), ...recent.actions],
  }
}
export function commonCloses(primary: Bar[], other: Bar[]) {
  const values = new Map(other.filter((b) => b.c > 0).map((b) => [b.date, b.c]))
  return primary.map((b) => (b.c > 0 ? values.get(b.date) : undefined))
}
export function shiftWindow(old: Bar[], bars: Bar[], range: { from: number; to: number }) {
  const end = Math.min(old.length - 1, Math.max(0, Math.floor(range.to)))
  const next = bars.findIndex((b) => b.t === old[end]?.t)
  if (next < 0) return
  const shift = range.to >= old.length - 1 ? bars.length - old.length : next - end
  return { from: range.from + shift, to: range.to + shift }
}
