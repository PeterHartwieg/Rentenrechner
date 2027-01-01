import { useCallback, useMemo, useState } from 'react'
import { Bar, CartesianGrid, ComposedChart, Rectangle, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts'
import type { BarShapeProps } from 'recharts'
import type { TooltipContentProps } from 'recharts/types/component/Tooltip'
import type { IncomeByAge } from '../../app/incomeByAge'
import type { MoneyBasis } from '../../ui/moneyBasis'
import { MeasuredResponsiveContainer } from '../../ui/charts/MeasuredResponsiveContainer'
import { useFeedbackTarget } from '../qa-feedback'
import { formatCurrency, formatNumber } from '../../utils/format'
import { sourceColor } from './planColors'
import { statutoryNotCountedText } from './statutoryStartCopy'

const TODAY = 'Heute'

/** Round axis steps (500, 1.000, …) up to the first one that covers `max`. */
function axisTicks(max: number): number[] {
  const rough = Math.max(1, max) / 4
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rough)!
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, index) => index * step)
}

interface ChartRow {
  /** Category on the x axis: "Heute" or the age. */
  x: string
  age: number | null
  total: number
  today?: number
  amounts: Record<string, number>
}

export interface IncomeByAgeChartProps {
  income: IncomeByAge
  moneyBasis: MoneyBasis
  /** Net income today in the chosen money basis; `null` leaves the bar out. */
  netToday: number | null
  /** Wunschrente in the chosen money basis. */
  target: number | null
}

/** The chart in words: the amount each stretch of years starts and ends with. */
function describeIncome(income: IncomeByAge, moneyBasis: MoneyBasis): string {
  const amount = (at: { totalReal: number; totalNominal: number }) => formatCurrency(moneyBasis === 'real' ? at.totalReal : at.totalNominal)
  const notCounted = statutoryNotCountedText(income)
  const stretches = income.phases.map((phase, index) => {
    // Without the statutory pension, what is left later is not an income to state.
    if (notCounted && index > 0) return `Ab ${phase.fromAge} endet eine Auszahlung.`
    const last = income.years.find(({ age }) => age === phase.toAge - 1)
    const later = last && amount(last) !== amount(phase) ? `, mit ${last.age}: ${amount(last)}` : ''
    return `${index === 0 ? 'Ab' : 'Danach ab'} ${phase.fromAge}: ${amount(phase)} netto im Monat${later}.`
  })
  return [notCounted, ...stretches].filter(Boolean).join(' ')
}

/**
 * One stacked column per year of retirement, next to today's income: the steps
 * down are the payouts that end. The dashed line is the Wunschrente.
 */
export function IncomeByAgeChart({ income, moneyBasis, netToday, target }: IncomeByAgeChartProps) {
  const [width, setWidth] = useState(0)
  const onResize = useCallback((next: number) => setWidth(next), [])
  const narrow = width > 0 && width < 420
  const { targetProps } = useFeedbackTarget({ id: 'results.incomeByAge', label: 'Einkommen nach Alter', precision: 'section' })
  const { sources, years } = income
  const rows = useMemo<ChartRow[]>(() => {
    const byAge = years.map((year): ChartRow => ({
      x: String(year.age),
      age: year.age,
      total: moneyBasis === 'real' ? year.totalReal : year.totalNominal,
      amounts: moneyBasis === 'real' ? year.real : year.nominal,
    }))
    if (netToday === null) return byAge
    return [
      { x: TODAY, age: null, total: netToday, today: netToday, amounts: {} },
      // Empty slots keep today's income apart from the years of retirement,
      // and its label clear of the first age.
      ...(narrow ? ['', ' ', '  '] : ['']).map((x) => ({ x, age: null, total: 0, amounts: {} })),
      ...byAge,
    ]
  }, [years, moneyBasis, netToday, narrow])

  const ticks = useMemo(() => {
    const start = years[0]?.age ?? 0
    const step = narrow ? 10 : 5
    const ages = rows.flatMap(({ age }) =>
      age !== null && (age === start || (age % step === 0 && age - start >= 3)) ? [String(age)] : [])
    return netToday === null ? ages : [TODAY, ...ages]
  }, [rows, years, narrow, netToday])

  const yTicks = axisTicks(Math.max(target ?? 0, ...rows.map(({ total }) => total)))

  return (
    <figure className="plan-chart" {...targetProps}>
      <div className="plan-chart__frame plan-chart__frame--income" role="img" aria-label={`Einkommen nach Alter. ${describeIncome(income, moneyBasis)}`}>
        <MeasuredResponsiveContainer onResize={onResize}>
          <ComposedChart data={rows} margin={{ top: 22, right: 4, bottom: 4, left: 0 }} barCategoryGap={narrow ? 1 : 2}>
            <CartesianGrid vertical={false} stroke="var(--rw-rule-soft)" />
            <XAxis dataKey="x" ticks={ticks} interval={0} tickLine={false} axisLine={{ stroke: 'var(--rw-rule)' }}
              tick={{ fontSize: 13, fill: 'var(--rw-ink-soft)' }} />
            <YAxis width={52} tickLine={false} axisLine={false} interval={0} ticks={yTicks} domain={[0, yTicks.at(-1)!]}
              tickFormatter={(value: number) => formatNumber(value)}
              tick={{ fontSize: 13, fill: 'var(--rw-ink-soft)' }} />
            <Tooltip isAnimationActive={false} cursor={{ fill: 'var(--rw-ink)', fillOpacity: 0.06 }}
              content={(props) => <IncomeTooltip {...props} income={income} />} />
            <Bar dataKey="today" stackId="income" fill="var(--rw-chart-today)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            {sources.map((source) => (
              <Bar key={source.key} stackId="income" dataKey={(row: ChartRow) => row.amounts[source.key] ?? 0}
                name={source.label} fill={sourceColor(source)} maxBarSize={24} isAnimationActive={false}
                shape={(props: BarShapeProps) => <Segment {...props} sourceKey={source.key} stackOrder={sources.map(({ key }) => key)} />} />
            ))}
            {target !== null && <ReferenceLine y={target} stroke="var(--rw-ink)" strokeWidth={1.5} strokeDasharray="5 4"
              label={{ value: `Wunsch ${formatCurrency(target)}`, position: 'insideBottomRight', offset: 6, fontSize: 13, fill: 'var(--rw-ink)', className: 'plan-chart__target-label' }} />}
          </ComposedChart>
        </MeasuredResponsiveContainer>
      </div>
    </figure>
  )
}

/** A stack segment with a surface gap below it; only the top one is rounded. */
function Segment({ sourceKey, stackOrder, ...props }: BarShapeProps & { sourceKey: string; stackOrder: readonly string[] }) {
  const { x, y, width, height, fill, payload } = props as BarShapeProps & { payload: ChartRow }
  if (!(Number(height) > 0)) return null
  const paying = stackOrder.filter((key) => (payload.amounts[key] ?? 0) > 0)
  const isTop = paying.at(-1) === sourceKey
  const gap = paying[0] === sourceKey || Number(height) < 4 ? 0 : 1.5
  return <Rectangle x={Number(x)} y={Number(y)} width={Number(width)} height={Number(height) - gap} fill={fill}
    radius={isTop ? [Math.min(4, Number(width) / 2), Math.min(4, Number(width) / 2), 0, 0] : 0} />
}

function IncomeTooltip({ active, payload, income }: TooltipContentProps & { income: IncomeByAge }) {
  const row = payload?.[0]?.payload as ChartRow | undefined
  if (!active || !row || row.x.trim() === '') return null
  return (
    <div className="plan-tooltip">
      <p><strong>{row.age === null ? 'Heute' : `Mit ${row.age}`}: {formatCurrency(row.total)}</strong></p>
      {row.age !== null && <ul>
        {income.sources.filter(({ key }) => (row.amounts[key] ?? 0) > 0).map((source) => <li key={source.key}>
          <i className="plan-swatch" style={{ background: sourceColor(source) }} aria-hidden="true" />
          {source.label}<span>{formatCurrency(row.amounts[source.key])}</span>
        </li>)}
        {income.statutoryNotCounted && <li>Gesetzliche Rente<span>nicht eingerechnet</span></li>}
      </ul>}
    </div>
  )
}
