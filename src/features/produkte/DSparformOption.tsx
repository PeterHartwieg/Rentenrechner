import { ProductIcon, type IncomeKind } from '../../ui/ProductIcon'

interface Props {
  icon: IncomeKind
  /** Product label (left-aligned headline, bold). */
  name: string
  /** Short subtitle / Schicht hint underneath. */
  sub: string
  /** Click handler — usually toggles the product onto `visibleProducts`. */
  onClick?: () => void
}

/**
 * `DSparformOption` — Sober D quick-add tile for the compare-mode § 3
 * "Weitere Sparformen vergleichen" grid. Ported from `direction-d-pages.jsx` L629-650
 * of the v3 design bundle.
 *
 * Rendered as a real `<button>` (not a `<div>` with `cursor: pointer`) so it
 * picks up keyboard activation (Enter / Space) and announces correctly to AT.
 * `aria-label` says where the product goes, so a screen reader cannot take the
 * tile for "Vorsorge hinzufügen", which adds an own contract.
 */
export function DSparformOption({ icon, name, sub, onClick }: Props) {
  return (
    <button
      type="button"
      className="d-sparform-option"
      onClick={onClick}
      aria-label={`${name} in den Vergleich aufnehmen`}
    >
      <ProductIcon kind={icon} />
      <span className="d-sparform-option__body">
        <span className="d-sparform-option__name">{name}</span>
        <span className="d-sparform-option__sub">{sub}</span>
      </span>
      <span className="d-sparform-option__plus" aria-hidden="true">+</span>
    </button>
  )
}
