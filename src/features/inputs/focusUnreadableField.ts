/**
 * A number field whose typed text cannot be read keeps its draft; saving then
 * would persist the last valid value instead of what the user sees. Focuses the
 * first such field on the page and returns `true`, so the caller stays put.
 *
 * Untouched stored values never block, even when this editor's range is
 * narrower than the onboarding form's.
 */
export function focusUnreadableField(trigger: HTMLElement): boolean {
  const invalid = trigger
    .closest('.angaben-main')
    ?.querySelector<HTMLInputElement>('input[data-number-unreadable]')
  if (!invalid) return false
  // A field in a folded section cannot take focus or show its message.
  for (let fold = invalid.closest('details'); fold; fold = fold.parentElement?.closest('details') ?? null) fold.open = true
  invalid.focus()
  invalid.reportValidity()
  return true
}
