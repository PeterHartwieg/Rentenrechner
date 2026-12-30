import type { ReactNode } from 'react'
import { ProductIcon, type IncomeKind } from '../../ui/ProductIcon'

export interface ProduktRowField {
  /** Display key (left column, label-soft colour). */
  key: string
  /** Display value (right column, mono font). Already-formatted string. */
  value: string
}

interface Props {
  /** Type of income; its badge stands before the title. */
  icon?: IncomeKind
  /** Type label above the title; omit it when the title already says it. */
  kind?: string
  /** Headline; omit it when the section heading already names the card. */
  title?: string
  /** Field rows shown in a 2-col grid with dotted underlines. */
  fields: readonly ProduktRowField[]
  /** How many fields stay in view; the rest folds under "Mehr Details". Default: all. */
  visibleFields?: number
  /** Status badge top-right (uppercase mono, bordered). */
  status?: string
  /** Optional italic accent line below the fields. */
  accent?: ReactNode
  /** Primary CTA label (right sidebar, paper background). Omit to render no
   *  primary affordance at all — used by the DRV card when the disclosure
   *  behind the only sensible action cannot mount (combine-mode without a
   *  baseline patcher / statutory-pension result). */
  primary?: string
  /** Primary CTA click handler. */
  onPrimary?: () => void
  /** Optional secondary CTA label. */
  secondary?: string
  /** Secondary CTA click handler. */
  onSecondary?: () => void
  /** When true, the secondary CTA is rendered as destructive (accent ink). */
  destructive?: boolean
  /** Disable the primary CTA and prevent its clicks. The secondary CTA is
   *  unaffected (e.g. DRV card keeps "Manuell überschreiben" clickable). */
  primaryDisabled?: boolean
  /** Tooltip for the primary button (e.g. when disabled). */
  primaryTitle?: string
  /**
   * Sidebar caption above the CTAs, for rows that do not count toward the
   * result (offers and surrendered contracts).
   */
  asideCopy?: string
}

/**
 * `DProduktRow` — Sober D contract / DRV card for the new `/eingaben/produkte`
 * compare-mode body. Ported from `direction-d-pages.jsx` L525-600 of the v3
 * design bundle.
 *
 * IMPORTANT: the bundle's implementation uses `dangerouslySetInnerHTML` on the
 * title because the source string contains a `&nbsp;` HTML entity. In React
 * we receive the title as a plain string with the literal non-breaking space
 * character (`' '`), so we can render it inside a normal `<div>` — no
 * sanitisation hazard and no XSS surface.
 *
 * Layout (CSS-driven, no inline styles): 2-col grid `1fr 240px`. Left card
 * carries the kind kicker, status badge, title, 2-col field grid with
 * dotted-underline rows, and an optional italic accent line. Right sidebar
 * (paper background, left border) carries a short caption + primary CTA +
 * optional secondary CTA (destructive variant uses accent colour).
 */
export function DProduktRow({
  icon,
  kind,
  title,
  fields,
  status,
  accent,
  primary,
  onPrimary,
  secondary,
  onSecondary,
  destructive,
  primaryDisabled,
  primaryTitle,
  asideCopy,
  visibleFields = fields.length,
}: Props) {
  const moreFields = fields.slice(visibleFields)
  return (
    <div className="d-produkt-row">
      <div className="d-produkt-row__main">
        <div className="d-produkt-row__topline">
          <div>
            {kind && <span className="d-produkt-row__kind">{kind}</span>}
            {title && <div className="d-produkt-row__title">{icon && <ProductIcon kind={icon} />}{title}</div>}
          </div>
          {status && <span className="d-produkt-row__status">{status}</span>}
        </div>
        <FieldGrid fields={fields.slice(0, visibleFields)} />
        {moreFields.length > 0 && (
          <details className="d-produkt-row__more">
            <summary>Mehr Details</summary>
            <FieldGrid fields={moreFields} />
          </details>
        )}
        {accent && <div className="d-produkt-row__accent">{accent}</div>}
      </div>
      <div className="d-produkt-row__aside">
        {asideCopy && <div className="d-produkt-row__aside-copy">{asideCopy}</div>}
        <div className="d-produkt-row__aside-actions">
          {primary && (
            <button
              type="button"
              className="d-produkt-row__btn d-produkt-row__btn--primary"
              onClick={onPrimary}
              disabled={primaryDisabled}
              title={primaryTitle}
            >
              {primary}
            </button>
          )}
          {secondary && (
            <button
              type="button"
              className={
                destructive
                  ? 'd-produkt-row__btn d-produkt-row__btn--secondary d-produkt-row__btn--destructive'
                  : 'd-produkt-row__btn d-produkt-row__btn--secondary'
              }
              onClick={onSecondary}
            >
              {secondary}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function FieldGrid({ fields }: { fields: readonly ProduktRowField[] }) {
  return (
    <div className="d-produkt-row__fields">
      {fields.map((field) => (
        <div key={field.key} className="d-produkt-row__field">
          <span className="d-produkt-row__field-key">{field.key}</span>
          <span className="d-produkt-row__field-val">{field.value}</span>
        </div>
      ))}
    </div>
  )
}
