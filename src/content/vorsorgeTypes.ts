import type { ProductId } from '../domain'
import { activeRules } from '../rules'

/**
 * One plain line per type for "Vorsorge hinzufügen": what it is and how
 * someone who never read a policy recognises their own. No tax layers and no
 * ratings; those live in the guides.
 */
export const vorsorgeTypeCopy: Record<ProductId, string> = {
  etf: 'Dein Fonds-Sparplan bei Bank oder Broker.',
  bav: 'Über den Arbeitgeber, direkt vom Gehalt.',
  versicherung: 'Selbst abgeschlossen, klassisch oder mit Fonds.',
  basisrente: 'Beiträge mit Steuervorteil, später eine Monatsrente.',
  altersvorsorgedepot: `Depot mit staatlichen Zulagen, erhältlich ab ${activeRules.altersvorsorgedepot.productStartYear}.`,
  riester: 'Sparvertrag mit staatlichen Zulagen.',
}
