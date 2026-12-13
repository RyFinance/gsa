import { valid, type Book } from '../model.ts'
import type { Snapshot } from './types.ts'

// Isolated analysis inputs. Broker equity and buying power are never simulator cash.
export function analysisBook(
  s: Omit<Snapshot, 'account'>,
  name: string,
  rules: Book['rules'],
): Book | undefined {
  if (
    !s.usdStocks ||
    s.cash == null ||
    !Number.isFinite(s.cash) ||
    s.cash < 0 ||
    !Number.isFinite(s.turnover) ||
    s.positions.some(
      (p) => !valid(p.symbol) || !Number.isFinite(p.qty) || p.qty <= 0 || !Number.isFinite(p.cost),
    ) ||
    new Set(s.positions.map((p) => p.symbol)).size !== s.positions.length
  )
    return
  return {
    name,
    broker: true,
    id: 'broker',
    cash: s.cash,
    realized: 0,
    orders: [],
    positions: s.positions.map(({ symbol, qty, cost }) => ({ symbol, qty, cost })),
    rules: { ...rules },
    version: 1,
    rev: 0,
    day: new Date().toISOString().slice(0, 10),
    traded: s.turnover,
  }
}
