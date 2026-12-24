import type { ProductId } from '../domain'
import { activeRules } from '../rules'

/**
 * One plain sentence per type for "Vorsorge hinzufügen": what it is and how
 * someone who never read a policy recognises their own. No tax layers and no
 * ratings; those live in the guides.
 */
export const vorsorgeTypeCopy: Record<ProductId, string> = {
  etf: 'Du legst selbst Geld in Fonds an, zum Beispiel mit einem Sparplan bei deiner Bank.',
  bav: 'Vorsorge über deinen Arbeitgeber. Der Beitrag geht direkt von deinem Gehalt ab.',
  versicherung: 'Eine Rentenversicherung, die du selbst abgeschlossen hast, klassisch oder mit Fonds.',
  basisrente: 'Eine private Rente mit Steuervorteil auf die Beiträge. Ausgezahlt wird sie später monatlich.',
  altersvorsorgedepot: `Ein Depot für die Rente mit staatlichen Zulagen. Gibt es ab ${activeRules.altersvorsorgedepot.productStartYear}.`,
  riester: 'Ein geförderter Vertrag, für den du staatliche Zulagen bekommst.',
}
