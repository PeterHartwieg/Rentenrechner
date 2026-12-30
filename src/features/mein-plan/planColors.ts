import type { ProductId } from '../../domain'
import { getProductMeta } from '../../app/productPresentation'

/**
 * Fill of one income source in every chart on the result page. A contract keeps
 * its product's registry colour; the statutory pension is a neutral, because it
 * is the base every plan starts from and not something to compare. Colour is
 * never the only cue: each source is also named in the legend and the tooltip.
 */
export function sourceColor(source: { key: string; productId?: ProductId }): string {
  const product = source.productId && getProductMeta(source.productId)?.color
  return product ?? 'var(--rw-chart-base)'
}
