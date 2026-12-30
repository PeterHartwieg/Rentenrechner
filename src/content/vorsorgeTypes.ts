import type { ProductId } from '../domain'

/**
 * One plain line per type for "Vorsorge hinzufügen", short enough for one line on a phone: what it is and how
 * someone who never read a policy recognises their own. No tax layers and no
 * ratings; those live in the guides.
 */
export const vorsorgeTypeCopy: Record<ProductId, string> = {
  etf: 'Fonds-Sparplan bei Bank oder Broker.',
  bav: 'Über den Arbeitgeber, vom Gehalt.',
  versicherung: 'Vertrag mit einem Versicherer.',
  basisrente: 'Steuervorteil, später Monatsrente.',
  altersvorsorgedepot: 'Depot mit staatlichen Zulagen.',
  riester: 'Sparvertrag mit staatlichen Zulagen.',
}
