import './ProductIcon.css'
import { BadgePercent, BriefcaseBusiness, ChartLine, Landmark, PiggyBank, Sprout, Umbrella, type LucideIcon } from 'lucide-react'
import type { ProductId } from '../domain'

/** Every source of retirement income that has a colour and a symbol of its own. */
export type IncomeKind = ProductId | 'grv'

const ICONS: Record<IncomeKind, LucideIcon> = {
  grv: Landmark,
  etf: ChartLine,
  bav: BriefcaseBusiness,
  versicherung: Umbrella,
  basisrente: BadgePercent,
  altersvorsorgedepot: Sprout,
  riester: PiggyBank,
}

/**
 * The badge of a product type: its colour (the token that mirrors the registry) with its symbol. It always stands
 * next to the name, so neither colour nor symbol has to be understood alone,
 * and it is hidden from assistive technology.
 */
export function ProductIcon({ kind, size = 'md' }: { kind: IncomeKind; size?: 'sm' | 'md' | 'lg' }) {
  const Icon = ICONS[kind]
  return (
    <span className={`rw-product-icon rw-product-icon--${size}`} style={{ background: `var(--rw-product-${kind})` }} aria-hidden="true">
      <Icon />
    </span>
  )
}
