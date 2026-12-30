/** The DOM id of a contract's card, so an open question can lead to its field. */
export function contractCardId(instanceId: string): string {
  return `vorsorge-${instanceId}`
}
