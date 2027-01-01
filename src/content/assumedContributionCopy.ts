import type { ProductId } from '../domain'

/** Why a new contract starts with the amount it does; one line under the field. */
export const assumedContributionCopy: Record<ProductId, string> = {
  etf: 'So viel fließt im Schnitt in einen ETF-Sparplan.',
  bav: 'Etwa 3 % vom Brutto.',
  versicherung: 'Eine übliche Rate.',
  basisrente: 'Üblich sind 100 bis 300 €.',
  altersvorsorgedepot: 'Bringt die volle Grundzulage.',
  riester: 'Bringt die vollen Zulagen.',
}

/** The same line for a high salary, where the share would leave the tax-free range. */
export const taxFreeLimitCopy = 'Bis hier ohne Steuern und Sozialabgaben.'

/** The same line when the usual amount would be a lot for this income. */
export const affordableContributionCopy = 'Etwa 5 % vom Brutto.'
