import type { ProductId } from '../../domain'
import { getProductMeta, GRV_COLOR } from '../../app/productPresentation'

/**
 * Fill of one income source in every chart on the result page. A contract keeps
 * its product's registry colour and the statutory pension its own. Colour is
 * never the only cue: each source is also named in the legend and the tooltip.
 */
export function sourceColor(source: { key: string; productId?: ProductId }): string {
  const product = source.productId && getProductMeta(source.productId)?.color
  return product ?? GRV_COLOR
}
