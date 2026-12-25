// ---------------------------------------------------------------------------
// extremwerte.ts — lowest and highest known value per numeric column of the
// AV-Depot provider list, for a neutral tint. A mark says where a figure lies,
// never whether it is good: no ranking, no recommendation.
// ---------------------------------------------------------------------------

import { kostenBasis, type AnbieterRow } from './anbieterTable'

export type Extrem = 'niedrigster' | 'hoechster'

export const EXTREM_SPALTEN = ['kosten_pct_jahr', 'depotgebuehr_eur_jahr', 'mindestbeitrag_eur_jahr'] as const
export type ExtremSpalte = typeof EXTREM_SPALTEN[number]

/** Marks of one provider; a column without a mark is absent. */
export type Marken = Readonly<Partial<Record<ExtremSpalte, Extrem>>>

/**
 * Values are only compared within the same basis; `null` is comparable with
 * nothing. The two amounts are yearly by definition of their field: a minimum
 * known only per month, or only as text, has no yearly field and stays out.
 */
function basis(row: AnbieterRow, spalte: ExtremSpalte): string | null {
  return spalte === 'kosten_pct_jahr' ? kostenBasis(row) : 'EUR im Jahr'
}

/**
 * Marks by provider slug. Pass every provider, not the filtered rows: a filter
 * must not turn some provider into "the lowest".
 *
 * All tied values are marked. When a basis has a single figure, or the same
 * figure throughout, nothing stands out and nothing is marked.
 */
export function extremwerte(rows: readonly AnbieterRow[]): ReadonlyMap<string, Marken> {
  const marken = new Map<string, Marken>()
  for (const spalte of EXTREM_SPALTEN) {
    const gruppen = new Map<string, { slug: string; wert: number }[]>()
    for (const row of rows) {
      const wert = row[spalte]
      const key = basis(row, spalte)
      if (wert === null || key === null) continue
      gruppen.set(key, [...(gruppen.get(key) ?? []), { slug: row.slug, wert }])
    }
    for (const gruppe of gruppen.values()) {
      const werte = gruppe.map(({ wert }) => wert)
      const min = Math.min(...werte)
      const max = Math.max(...werte)
      if (min === max) continue
      for (const { slug, wert } of gruppe) {
        if (wert !== min && wert !== max) continue
        marken.set(slug, { ...marken.get(slug), [spalte]: wert === min ? 'niedrigster' : 'hoechster' })
      }
    }
  }
  return marken
}
