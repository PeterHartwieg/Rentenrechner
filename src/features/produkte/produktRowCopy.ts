export const PRODUKT_ROW_ASIDE_DEFAULT = 'Diese Werte fließen direkt in dein Ergebnis ein.'

/** Sidebar caption by instance status, so an unsigned offer never claims to count. */
export function produktRowAsideCopy(status: 'active' | 'paid_up' | 'surrendered' | 'offered'): string {
  switch (status) {
    case 'offered':
      return 'Angebot, noch nicht abgeschlossen: zählt noch nicht zu deinem Ergebnis. Prüfen kannst du es dort unter „Angebote“.'
    case 'surrendered':
      return 'Gekündigt: dieser Vertrag zahlt keine Rente mehr in dein Ergebnis.'
    default:
      return PRODUKT_ROW_ASIDE_DEFAULT
  }
}
