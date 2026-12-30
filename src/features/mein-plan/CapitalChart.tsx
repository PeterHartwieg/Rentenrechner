import { useMemo } from 'react'
import { Area, AreaChart, CartesianGrid, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts'
import type { TooltipContentProps } from 'recharts/types/component/Tooltip'
import type { ProductId, ProductResult } from '../../domain'
import type { Workspace } from '../../domain/workspace'
import { buildPortfolioLifecycleViews, PORTFOLIO_LIFECYCLE_ID } from '../results/portfolioLifecycle'
import { MeasuredResponsiveContainer } from '../../ui/charts/MeasuredResponsiveContainer'
import { useFeedbackTarget } from '../qa-feedback'
import { formatCurrency, formatLifecycleAxisEuro } from '../../utils/format'
import { sourceColor } from './planColors'
import { getProductMeta } from '../../app/productPresentation'
import { realDeflator } from '../../engine/moneyBasis'
import type { MoneyBasis } from '../../ui/moneyBasis'

interface CapitalRow {
  age: number
  total: number
  layers: Record<string, number>
}

export interface CapitalChartProps {
  workspace: Workspace
  perInstance: Record<string, ProductResult[]>
  scenarioId: string
  moneyBasis: MoneyBasis
}

/** What the contracts grow to until the Rentenbeginn, one layer per product. */
export function CapitalChart({ workspace, perInstance, scenarioId, moneyBasis }: CapitalChartProps) {
  const { profile, assumptions } = workspace.baseline
  const { targetProps } = useFeedbackTarget({ id: 'results.capital', label: 'Vermögen bis zur Rente', precision: 'section' })
  const rows = useMemo<CapitalRow[]>(() => {
    const view = buildPortfolioLifecycleViews({
      workspace, perInstance, scenarioId,
      startAge: profile.age, retirementAge: profile.retirementAge, horizonAge: assumptions.retirementEndAge,
    }).find(({ id }) => id === PORTFOLIO_LIFECYCLE_ID)
    return (view?.savingsStackRows ?? []).map(({ age, totalBalance, layers }) => {
      // Balances are nominal; each year is brought back to today's prices.
      const factor = moneyBasis === 'real' ? realDeflator(assumptions.inflationRate, age - profile.age) : 1
      return {
        age, total: totalBalance * factor,
        layers: Object.fromEntries(layers.map(({ productId, balance }) => [productId, balance * factor])),
      }
    })
  }, [workspace, perInstance, scenarioId, moneyBasis, profile.age, profile.retirementAge, assumptions.retirementEndAge, assumptions.inflationRate])
  const last = rows.at(-1)
  if (!last || rows.length < 2 || !(last.total > 0)) return null
  // Round ages, but never one that crowds the first or the last.
  const first = rows[0].age
  const step = last.age - first > 25 ? 10 : 5
  const ageTicks = [first, ...rows.map(({ age }) => age).filter((age) => age % step === 0 && age - first >= 3 && last.age - age >= 3), last.age]
  const products = Object.keys(last.layers) as ProductId[]
  return (
    <section className="plan-card" aria-labelledby="plan-capital-title" {...targetProps}>
      <header className="plan-card__head">
        <h2 id="plan-capital-title">Dein Vermögen bis zur Rente</h2>
        <p>Mit {last.age} sind es rund <strong>{formatCurrency(last.total)}</strong> vor Steuern{moneyBasis === 'real' ? ', in heutigen Euro' : ''}.</p>
      </header>
      <div className="plan-chart__frame plan-chart__frame--capital" role="img"
        aria-label={`Vermögen aus deiner Vorsorge mit ${last.age}: ${formatCurrency(last.total)}.`}>
        <MeasuredResponsiveContainer>
          <AreaChart data={rows} margin={{ top: 10, right: 10, bottom: 4, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--rw-rule-soft)" />
            <XAxis dataKey="age" type="number" domain={['dataMin', 'dataMax']} ticks={ageTicks} interval={0}
              tickLine={false} axisLine={{ stroke: 'var(--rw-rule)' }} tick={{ fontSize: 13, fill: 'var(--rw-ink-soft)' }} />
            <YAxis width={74} tickLine={false} axisLine={false} tickCount={4} tickFormatter={formatLifecycleAxisEuro}
              tick={{ fontSize: 13, fill: 'var(--rw-ink-soft)' }} />
            <Tooltip isAnimationActive={false} cursor={{ stroke: 'var(--rw-ink-soft)' }} content={(props) => <CapitalTooltip {...props} />} />
            {products.map((productId) => <Area key={productId} stackId="capital" type="monotone"
              dataKey={(row: CapitalRow) => row.layers[productId] ?? 0} name={getProductMeta(productId)?.shortLabel ?? productId}
              stroke={sourceColor({ key: productId, productId })} strokeWidth={2} fill={sourceColor({ key: productId, productId })} fillOpacity={0.22}
              isAnimationActive={false} />)}
            <ReferenceLine y={0} stroke="var(--rw-rule)" />
          </AreaChart>
        </MeasuredResponsiveContainer>
      </div>
      {products.length > 1 && <ul className="plan-legend">
        {products.map((productId) => <li key={productId}>
          <i className="plan-swatch" style={{ background: sourceColor({ key: productId, productId }) }} aria-hidden="true" />
          {getProductMeta(productId)?.shortLabel ?? productId}
        </li>)}
      </ul>}
    </section>
  )
}

function CapitalTooltip({ active, payload }: TooltipContentProps) {
  const row = payload?.[0]?.payload as CapitalRow | undefined
  if (!active || !row) return null
  return (
    <div className="plan-tooltip">
      <p><strong>Mit {row.age}: {formatCurrency(row.total)}</strong></p>
      <ul>
        {(Object.keys(row.layers) as ProductId[]).map((productId) => <li key={productId}>
          <i className="plan-swatch" style={{ background: sourceColor({ key: productId, productId }) }} aria-hidden="true" />
          {getProductMeta(productId)?.shortLabel ?? productId}<span>{formatCurrency(row.layers[productId])}</span>
        </li>)}
      </ul>
    </div>
  )
}
