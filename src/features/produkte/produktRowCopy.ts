/** Sidebar caption for contracts that do not count, so an unsigned offer never claims to. */
export function produktRowAsideCopy(status: 'active' | 'paid_up' | 'surrendered' | 'offered'): string | undefined {
  switch (status) {
    case 'offered':
      return 'Angebot: zählt noch nicht zu deinem Ergebnis.'
    case 'surrendered':
      return 'Gekündigt: zahlt keine Rente in dein Ergebnis.'
    default:
      return undefined
  }
}
