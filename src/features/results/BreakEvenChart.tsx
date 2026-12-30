import { MeasuredResponsiveContainer } from '../../ui/charts/MeasuredResponsiveContainer'
import '../../ui/charts.css'
import './BreakEvenChart.css'
import { Fragment, useCallback, useMemo, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { TooltipContentProps } from 'recharts/types/component/Tooltip'
import { Hourglass } from 'lucide-react'
import { getProductMeta, GRV_COLOR } from '../../app/productPresentation'
import { formatCurrency, formatLifecycleAxisEuro } from '../../utils/format'
import { useChartDensity } from '../../ui/charts/useChartDensity'
import {
  buildLifecycleLineSeries,
  findLeibrenteCrossovers,
  type LifecycleSeriesResult,
  lifecycleLineKeys,
} from './breakEvenSeries'
import { LIFECYCLE_HORIZON_AGE } from './lifecycleHorizon'
import { lifecyclePickerLabel } from './lifecycleLabels'
import { qaTargetAttrs, useFeedbackTarget } from '../qa-feedback/useFeedbackTarget'
import { useQaMode } from '../qa-feedback/useQaMode'
import type { PensionBaselineType } from '../../domain'

const GRV_PAYOUT_KEY = 'grv__cumNetPayout'
const GRV_CONTRIBUTION_KEY = 'grv__cumContribution'
const GRV_CONTRIBUTION_COLOR = GRV_COLOR

// QA-14: the baseline pension is a reference line, not part of the selected
// product. Name it in full (no bare "GRV") and say it is only for comparison.
const BASELINE_PENSION_LABELS: Record<Exclude<PensionBaselineType, 'none'>, {
  legend: string
  tooltipName: string
  tooltipGroup: string
  /** Genitive name used in the explanatory note below the chart. */
  noteName: string
}> = {
  grv: {
    legend: 'Zum Vergleich: gesetzliche Rente, ausgezahlt',
    tooltipName: 'Zum Vergleich: gesetzliche Rente, ausgezahlt',
    tooltipGroup: 'Gesetzliche Rente (zum Vergleich)',
    noteName: 'deiner gesetzlichen Rente',
  },
  versorgungswerk: {
    legend: 'Zum Vergleich: Versorgungswerk, ausgezahlt',
    tooltipName: 'Zum Vergleich: Versorgungswerk, ausgezahlt',
    tooltipGroup: 'Versorgungswerk (zum Vergleich)',
    noteName: 'deiner Versorgungswerk-Rente',
  },
  beamtenpension: {
    legend: 'Zum Vergleich: Beamtenpension, ausgezahlt',
    tooltipName: 'Zum Vergleich: Beamtenpension, ausgezahlt',
    tooltipGroup: 'Beamtenpension (zum Vergleich)',
    noteName: 'deiner Beamtenpension',
  },
}

/** Legend / tooltip name of the statutory-pension contribution reference line. */
export const GRV_CONTRIBUTION_LABEL = 'Zum Vergleich: gesetzliche Rente, eingezahlt'

function baselineLabels(type: PensionBaselineType | undefined) {
  if (!type || type === 'none') return BASELINE_PENSION_LABELS.grv
  return BASELINE_PENSION_LABELS[type]
}

/**
 * QA-14: one plain-German sentence that explains the grey reference lines.
 * `payoutName` is null when only the contribution line is drawn.
 */
function baselineNote(payoutName: string | null, withContributions: boolean): string {
  const parts: string[] = []
  if (withContributions) parts.push('deine eigenen Beiträge zur gesetzlichen Rentenversicherung bis zum Rentenbeginn')
  if (payoutName) parts.push(`die Netto-Auszahlungen ${payoutName} ab Rentenbeginn`)
  return `Die grauen Linien zeigen nur zum Vergleich ${parts.join(' und ')}. `
    + 'Sie gehören nicht zum ausgewählten Produkt und sind in dessen Beträgen nicht enthalten.'
}

interface Props {
  selectedResults: LifecycleSeriesResult[]
  productColors: Record<string, string>
  startAge: number
  retirementAge: number
  retirementEndAge: number
  bestProductId?: string
  singleSelection?: boolean
  title?: string
  description?: string
  grvNetMonthlyPension?: number
  /**
   * Pre-computed GRV employee contribution timeline from
   * `projectGrvContributionTimeline`. When provided and non-empty, a separate
   * `GRV Netto-Einzahlung kumuliert` line is rendered during the accumulation
   * phase (current age → retirement age). The series is omitted when the array
   * is empty (e.g. non-GRV baselines or user already at retirement age).
   */
  grvContributionTimeline?: Array<{ ageYears: number; employeeAnnualEUR: number }>
  /**
   * Which mandatory pension system the cumulative-payout series represents.
   * Drives the legend / tooltip labels so the line is not mislabeled as
   * "GRV" for Beamtenpension or Versorgungswerk users. Defaults to 'grv'
   * for backwards-compatible callers.
   */
  pensionBaselineType?: PensionBaselineType
  /**
   * When `false`, the internal product-picker chip row is suppressed —
   * the chart renders `selectedResults` as-is without an in-component
   * toggle. Used by the `/kapital` page (PR 8), which surfaces a single
   * page-level filter chip row that drives both the chart and the
   * Wendepunkte table. Defaults to `true` for compare-mode callers.
   */
  showPicker?: boolean
}

const PAID_IN_COLOR = '#64748b'

export function BreakEvenChart({
  selectedResults,
  productColors,
  startAge,
  retirementAge,
  retirementEndAge,
  bestProductId,
  singleSelection = false,
  title = 'Kapital und Auszahlungen im Alter',
  description = 'Vergleicht Netto-Einzahlungen, Restkapital und kumulierte Netto-Auszahlungen über Anspar- und Rentenphase.',
  grvNetMonthlyPension,
  grvContributionTimeline,
  pensionBaselineType,
  showPicker = true,
}: Props) {
  const baselineLabel = baselineLabels(pensionBaselineType)
  // Default chart picker to the best product (or the first available).
  const defaultProductId = useMemo<string | undefined>(() => {
    if (bestProductId && selectedResults.some((r) => r.productId === bestProductId)) {
      return bestProductId
    }
    return selectedResults[0]?.productId
  }, [bestProductId, selectedResults])

  const [pickedIds, setPickedIds] = useState<Set<string>>(
    () => new Set(defaultProductId ? [defaultProductId] : []),
  )

  // If the visible-products list shrinks, drop any picked id that no longer exists,
  // and ensure at least one is picked when the user has products available.
  const availableIds = useMemo(
    () => new Set(selectedResults.map((r) => r.productId)),
    [selectedResults],
  )
  const effectivePicked = useMemo(() => {
    const next = new Set<string>()
    pickedIds.forEach((id) => {
      if (availableIds.has(id)) next.add(id)
    })
    if (next.size === 0 && defaultProductId) next.add(defaultProductId)
    return next
  }, [pickedIds, availableIds, defaultProductId])

  const horizonAge = Math.max(LIFECYCLE_HORIZON_AGE, retirementEndAge)
  const baseData = useMemo(
    () => buildLifecycleLineSeries(selectedResults, startAge, retirementAge, horizonAge),
    [selectedResults, startAge, retirementAge, horizonAge],
  )

  const showGrv = typeof grvNetMonthlyPension === 'number' && grvNetMonthlyPension > 0

  // Build a lookup map from ageYears → cumulative employee contribution so we
  // can merge it into the chart data in a single pass.
  const showGrvContribution =
    Array.isArray(grvContributionTimeline) && grvContributionTimeline.length > 0

  const grvContributionByAge = useMemo((): Map<number, number> => {
    if (!showGrvContribution || !grvContributionTimeline) return new Map()
    const map = new Map<number, number>()
    let cumulative = 0
    for (const { ageYears, employeeAnnualEUR } of grvContributionTimeline) {
      cumulative += employeeAnnualEUR
      map.set(ageYears, cumulative)
    }
    return map
  }, [showGrvContribution, grvContributionTimeline])

  const data = useMemo((): Record<string, number>[] => {
    if (!showGrv && !showGrvContribution) return baseData
    const annualGrv = showGrv ? (grvNetMonthlyPension ?? 0) * 12 : 0
    let cumGrv = 0
    return baseData.map((point) => {
      const age = point.age as number
      const extra: Record<string, number> = {}
      // GRV payout: accumulates year-by-year after retirement (undefined before)
      if (showGrv) {
        if (age > retirementAge) {
          cumGrv += annualGrv
          extra[GRV_PAYOUT_KEY] = Math.round(cumGrv)
        }
        // Before/at retirement: omit key so Recharts leaves a gap (connectNulls=false)
      }
      // GRV contribution: accumulation phase only — use precomputed cumulative map
      if (showGrvContribution && grvContributionByAge.has(age)) {
        extra[GRV_CONTRIBUTION_KEY] = Math.round(grvContributionByAge.get(age)!)
      }
      return Object.keys(extra).length > 0 ? { ...point, ...extra } : point
    })
  }, [baseData, showGrv, grvNetMonthlyPension, retirementAge, showGrvContribution, grvContributionByAge])

  const [chartWidth, setChartWidth] = useState(0)
  const handleChartResize = useCallback((w: number) => setChartWidth(w), [])
  // Density tokens drive every responsive Recharts knob (margins, axis
  // width, label visibility, callout font sizes). Picking the tokens off
  // the chart's measured width — not the viewport — keeps narrow asides on
  // desktop tuned like phone charts. See `src/ui/charts/useChartDensity.ts`.
  const density = useChartDensity(chartWidth || undefined)

  const { targetProps: containerTargetProps } = useFeedbackTarget({
    id: 'results.breakEvenChart.container',
    label: 'Break-Even-Chart',
    precision: 'section',
  })
  const { targetProps: legendTargetProps } = useFeedbackTarget({
    id: 'results.breakEvenChart.legend',
    label: 'Break-Even-Chart Legende',
    precision: 'section',
  })
  const { enabled: qaEnabled } = useQaMode()

  if (selectedResults.length === 0) return null

  // When the page suppresses the picker (PR 8 `/kapital`), render every
  // entry in `selectedResults` directly — the page's external chip row is
  // already the selection authority and `effectivePicked` would otherwise
  // collapse to the first product on every render.
  const renderedProducts = showPicker
    ? selectedResults.filter((r) => effectivePicked.has(r.productId))
    : selectedResults
  const paidInKey = renderedProducts[0] ? lifecycleLineKeys(renderedProducts[0].productId).paidIn : undefined
  const breakEvenPoints = paidInKey
    ? breakEvenMarkers(data, renderedProducts, paidInKey, productColors)
    : []
  const leibrenteCrossovers = findLeibrenteCrossovers(
    renderedProducts,
    startAge,
    retirementAge,
  )
  const inFrameCrossovers = leibrenteCrossovers.filter((c) => c.age <= horizonAge)
  const strokeOpacity = renderedProducts.length === 1 ? 1 : 0.82

  function togglePicked(id: string) {
    setPickedIds((prev) => {
      if (singleSelection) return new Set([id])
      const next = new Set(prev)
      // Drop stale ids first.
      Array.from(next).forEach((existing) => {
        if (!availableIds.has(existing)) next.delete(existing)
      })
      if (next.has(id)) {
        if (next.size > 1) next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  return (
    <section
      className="chart-panel"
      {...containerTargetProps}
    >
      <div className="section-heading">
        <Hourglass size={18} aria-hidden="true" />
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
      </div>

      {showPicker && (
      <div className="lifecycle-picker">
        {selectedResults.map((r) => {
          const isActive = effectivePicked.has(r.productId)
          const color = productColors[r.productId]
          return (
            <button
              key={r.productId}
              type="button"
              className={`lifecycle-chip ${isActive ? 'lifecycle-chip--active' : ''}`}
              onClick={() => togglePicked(r.productId)}
              style={{
                borderColor: color,
                boxShadow: isActive ? `inset 0 0 0 1px ${color}` : undefined,
              }}
              aria-pressed={isActive}
              {...qaTargetAttrs(qaEnabled, {
                id: `results.breakEvenChart.picker.${r.productId}`,
                label: lifecyclePickerLabel(r),
                precision: 'exact',
              })}
            >
              <i className="lifecycle-chip__swatch" style={{ background: color }} aria-hidden="true" />{lifecyclePickerLabel(r)}
            </button>
          )
        })}
      </div>
      )}

      <div className="break-even-frame-wrap">
        <div className="chart-frame break-even-frame">
          <MeasuredResponsiveContainer onResize={handleChartResize}>
            <LineChart data={data} margin={density.margins}>
              <CartesianGrid strokeDasharray="4 4" />
              <XAxis
                dataKey="age"
                tickLine={false}
                minTickGap={density.tier === 'phone' ? 18 : 12}
                tick={{ fontSize: density.axisLabelFontSize, fill: '#475569' }}
                label={density.axisLabelsVisible ? {
                  value: 'Alter (Jahre)',
                  position: 'insideBottom',
                  offset: -8,
                  fill: '#475569',
                  fontSize: density.axisLabelFontSize,
                } : undefined}
              />
              <YAxis
                tickFormatter={(value) => formatLifecycleAxisEuro(Number(value))}
                width={density.tier === 'phone' ? 78 : Math.max(82, density.yAxisWidth)}
                tick={{ fontSize: density.axisLabelFontSize, fill: '#475569' }}
                label={density.axisLabelsVisible ? {
                  value: 'EUR',
                  angle: -90,
                  position: 'insideLeft',
                  style: { textAnchor: 'middle', fill: '#475569' },
                  fontSize: density.axisLabelFontSize,
                } : undefined}
              />
              <Tooltip
                content={(props) => (
                  <BreakEvenTooltip
                    {...props}
                    renderedProducts={renderedProducts}
                    productColors={productColors}
                    paidInKey={paidInKey}
                    retirementAge={retirementAge}
                    showGrv={showGrv}
                    showGrvContribution={showGrvContribution}
                    baselineLabel={baselineLabel}
                  />
                )}
              />
              <ReferenceLine
                x={retirementAge}
                stroke="#94a3b8"
                strokeDasharray="3 3"
                label={density.calloutLabelsVisible ? { value: `Renteneintritt ${retirementAge}`, position: 'insideTop', fill: '#64748b', fontSize: density.calloutLabelFontSize } : undefined}
              />
              <ReferenceLine x={retirementEndAge} stroke="#cbd5e1" strokeDasharray="3 3" />
              {paidInKey && (
                <Line
                  type="monotone"
                  name="Netto eingezahlt"
                  dataKey={paidInKey}
                  stroke={PAID_IN_COLOR}
                  strokeWidth={2}
                  strokeDasharray="2 5"
                  dot={false}
                  activeDot={false}
                />
              )}
              {renderedProducts.map((r) => {
                const keys = lifecycleLineKeys(r.productId)
                const baseColor = productColors[r.productId]
                const meta = getProductMeta(r.productId)
                const shortLabel = meta?.shortLabel ?? r.label
                return (
                  <Fragment key={r.productId}>
                    <Line
                      type="monotone"
                      name={`${shortLabel} - Restkapital`}
                      dataKey={keys.balance}
                      stroke={baseColor}
                      strokeWidth={2.5}
                      strokeOpacity={strokeOpacity}
                      dot={false}
                      activeDot={false}
                    />
                    <Line
                      type="monotone"
                      name={`${shortLabel} - Netto ausgezahlt`}
                      dataKey={keys.payout}
                      stroke={baseColor}
                      strokeWidth={2}
                      strokeOpacity={strokeOpacity}
                      strokeDasharray="6 5"
                      dot={false}
                      activeDot={{ r: 3 }}
                    />
                  </Fragment>
                )
              })}
              {showGrv && (
                <Line
                  type="monotone"
                  name={baselineLabel.legend}
                  dataKey={GRV_PAYOUT_KEY}
                  stroke={GRV_COLOR}
                  strokeWidth={2}
                  strokeDasharray="8 4 2 4"
                  dot={false}
                  activeDot={{ r: 3 }}
                  connectNulls={false}
                />
              )}
              {showGrvContribution && (
                <Line
                  type="monotone"
                  name={GRV_CONTRIBUTION_LABEL}
                  dataKey={GRV_CONTRIBUTION_KEY}
                  stroke={GRV_CONTRIBUTION_COLOR}
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={false}
                  activeDot={{ r: 3 }}
                  connectNulls={false}
                />
              )}
              {breakEvenPoints.map((point) => (
                <ReferenceDot
                  key={point.productId}
                  x={point.age}
                  y={point.value}
                  r={5}
                  fill={point.color}
                  stroke="#ffffff"
                  strokeWidth={2}
                  label={density.calloutLabelsVisible ? {
                    value: `${point.label} ${point.age}`,
                    position: 'top',
                    fill: point.color,
                    fontSize: density.calloutLabelFontSize,
                    fontWeight: 700,
                    style: {
                      paintOrder: 'stroke',
                      stroke: '#ffffff',
                      strokeWidth: 4,
                      strokeLinejoin: 'round',
                      textShadow: '0 1px 3px rgba(15, 23, 42, 0.28)',
                    },
                  } : undefined}
                />
              ))}
              {inFrameCrossovers.map((cross) => {
                const drawDownLabel =
                  getProductMeta(cross.drawDownId)?.shortLabel ?? cross.drawDownId
                const color = productColors[cross.leibrenteId]
                return (
                  <ReferenceDot
                    key={`crossover-${cross.leibrenteId}-${cross.drawDownId}`}
                    x={cross.age}
                    y={cross.amount}
                    r={5}
                    fill="#ffffff"
                    stroke={color}
                    strokeWidth={2.5}
                    label={density.calloutLabelsVisible ? {
                      value: `holt ${drawDownLabel} ein · ${cross.age}`,
                      position: 'bottom',
                      fill: color,
                      fontSize: density.calloutLabelFontSize,
                      fontWeight: 700,
                      style: {
                        paintOrder: 'stroke',
                        stroke: '#ffffff',
                        strokeWidth: 4,
                        strokeLinejoin: 'round',
                        textShadow: '0 1px 3px rgba(15, 23, 42, 0.28)',
                      },
                    } : undefined}
                  />
                )
              })}
            </LineChart>
          </MeasuredResponsiveContainer>
        </div>
        <div className="lifecycle-legend lifecycle-legend--overlay" aria-hidden="true" {...legendTargetProps}>
          <span
            className="lifecycle-legend__item"
            {...qaTargetAttrs(qaEnabled, { id: 'results.breakEvenChart.legend.nettoEingezahlt', label: 'Netto eingezahlt', precision: 'exact' })}
          >
            <span className="lifecycle-legend__line lifecycle-legend__line--dotted" />
            Netto eingezahlt
          </span>
          <span
            className="lifecycle-legend__item"
            {...qaTargetAttrs(qaEnabled, { id: 'results.breakEvenChart.legend.restkapital', label: 'Restkapital', precision: 'exact' })}
          >
            <span className="lifecycle-legend__line lifecycle-legend__line--solid" />
            Restkapital
          </span>
          <span
            className="lifecycle-legend__item"
            {...qaTargetAttrs(qaEnabled, { id: 'results.breakEvenChart.legend.nettoAusgezahlt', label: 'Netto ausgezahlt', precision: 'exact' })}
          >
            <span className="lifecycle-legend__line lifecycle-legend__line--dashed" />
            Netto ausgezahlt
          </span>
          {showGrv && (
            <span className="lifecycle-legend__item lifecycle-legend__item--baseline">
              <span
                className="lifecycle-legend__line"
                style={{
                  // Dash-dot like the line itself, so it differs from the next entry.
                  borderTop: 0,
                  height: 2,
                  backgroundImage: `repeating-linear-gradient(90deg, ${GRV_COLOR} 0 8px, transparent 8px 11px, ${GRV_COLOR} 11px 13px, transparent 13px 16px)`,
                }}
              />
              {baselineLabel.legend}
            </span>
          )}
          {showGrvContribution && (
            <span className="lifecycle-legend__item lifecycle-legend__item--baseline">
              <span
                className="lifecycle-legend__line"
                style={{ borderTopStyle: 'dashed', borderTopColor: GRV_CONTRIBUTION_COLOR }}
              />
              {GRV_CONTRIBUTION_LABEL}
            </span>
          )}
          {/* Marker entries only when the marker is actually drawn, so a
              single ETF does not carry a "Leibrente überholt" legend row. */}
          {breakEvenPoints.length > 0 && (
            <span
              className="lifecycle-legend__item"
              {...qaTargetAttrs(qaEnabled, { id: 'results.breakEvenChart.legend.breakEven', label: 'Break-even', precision: 'exact' })}
            >
              <span className="lifecycle-legend__dot" />
              Break-even
            </span>
          )}
          {inFrameCrossovers.length > 0 && (
            <span
              className="lifecycle-legend__item"
              {...qaTargetAttrs(qaEnabled, { id: 'results.breakEvenChart.legend.leibrenteCrossover', label: 'Leibrente überholt Kapitalverzehr', precision: 'exact' })}
            >
              <span className="lifecycle-legend__dot lifecycle-legend__dot--ring" />
              Leibrente überholt Kapitalverzehr
            </span>
          )}
        </div>
      </div>
      {(showGrv || showGrvContribution) && (
        <details className="lifecycle-baseline-note" data-testid="lifecycle-baseline-note">
          <summary>Was die Vergleichslinien zeigen</summary>
          <p>{baselineNote(showGrv ? baselineLabel.noteName : null, showGrvContribution)}</p>
        </details>
      )}
      {leibrenteCrossovers.length > 0 && (
        <ul className="lifecycle-crossovers" aria-label="Leibrente überholt Kapitalverzehr">
          {leibrenteCrossovers.map((cross) => {
            const lbLabel = getProductMeta(cross.leibrenteId)?.shortLabel ?? cross.leibrenteId
            const ddLabel = getProductMeta(cross.drawDownId)?.shortLabel ?? cross.drawDownId
            return (
              <li
                key={`xover-${cross.leibrenteId}-${cross.drawDownId}`}
                style={{ borderLeftColor: productColors[cross.leibrenteId] }}
              >
                <strong>{lbLabel}</strong> holt <strong>{ddLabel}</strong> bei Alter{' '}
                <strong>{cross.age}</strong> ein
                {cross.age > horizonAge && (
                  <span className="lifecycle-crossovers__note"> (außerhalb der Grafik)</span>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {/* Visually-hidden data table for screen readers */}
      <BreakEvenAccessibleTable
        selectedResults={selectedResults}
        data={data}
        breakEvenPoints={breakEvenPoints}
        horizonAge={horizonAge}
      />
    </section>
  )
}

interface BreakEvenTooltipProps extends TooltipContentProps {
  renderedProducts: LifecycleSeriesResult[]
  productColors: Record<string, string>
  paidInKey?: string
  retirementAge: number
  showGrv?: boolean
  showGrvContribution?: boolean
  baselineLabel: { legend: string; tooltipName: string; tooltipGroup: string; noteName: string }
}

function BreakEvenTooltip({
  active,
  payload,
  label,
  renderedProducts,
  productColors,
  paidInKey,
  retirementAge,
  showGrv,
  showGrvContribution,
  baselineLabel,
}: BreakEvenTooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  const valuesByKey = new Map(payload.map((item) => [String(item.dataKey), Number(item.value ?? 0)]))
  const paidIn = paidInKey ? valuesByKey.get(paidInKey) ?? 0 : 0
  const grvCumPayout = valuesByKey.get(GRV_PAYOUT_KEY)
  const showGrvRow = showGrv && Number(label) > retirementAge && grvCumPayout !== undefined
  const grvCumContrib = valuesByKey.get(GRV_CONTRIBUTION_KEY)
  const showGrvContribRow = showGrvContribution && Number(label) < retirementAge && grvCumContrib !== undefined

  return (
    <div className="break-even-tooltip">
      <div className="break-even-tooltip__label">Alter {label}</div>
      <div className="break-even-tooltip__row break-even-tooltip__benchmark">
        <span className="break-even-tooltip__name">Netto eingezahlt</span>
        <span className="break-even-tooltip__value">{formatCurrency(paidIn, 0)}</span>
      </div>
      {showGrvContribRow && (
        <div className="break-even-tooltip__row break-even-tooltip__benchmark">
          <span className="break-even-tooltip__name">
            {GRV_CONTRIBUTION_LABEL}
          </span>
          <span className="break-even-tooltip__value">{formatCurrency(grvCumContrib ?? 0, 0)}</span>
        </div>
      )}
      <div className="break-even-tooltip__rows">
        {renderedProducts.map((result) => {
          const meta = getProductMeta(result.productId)
          const keys = lifecycleLineKeys(result.productId)
          const balance = valuesByKey.get(keys.balance) ?? 0
          const payout = valuesByKey.get(keys.payout) ?? 0
          const isModeledContractValue = Number(label) > retirementAge && result.productId !== 'etf'
          return (
            <div key={result.productId} className="break-even-tooltip__group">
              <div
                className="break-even-tooltip__product"
                style={{ borderLeftColor: productColors[result.productId] }}
              >
                {meta?.shortLabel ?? result.label}
              </div>
              <div className="break-even-tooltip__row">
                <span className="break-even-tooltip__name">
                  {isModeledContractValue ? 'Restkapital (Modellwert)' : 'Restkapital'}
                </span>
                <span className="break-even-tooltip__value">{formatCurrency(balance, 0)}</span>
              </div>
              <div className="break-even-tooltip__row">
                <span className="break-even-tooltip__name">Netto ausgezahlt</span>
                <span className="break-even-tooltip__value">{formatCurrency(payout, 0)}</span>
              </div>
            </div>
          )
        })}
        {showGrvRow && (
          <div className="break-even-tooltip__group">
            <div className="break-even-tooltip__product" style={{ borderLeftColor: GRV_COLOR }}>
              {baselineLabel.tooltipGroup}
            </div>
            <div className="break-even-tooltip__row">
              <span className="break-even-tooltip__name">{baselineLabel.tooltipName}</span>
              <span className="break-even-tooltip__value">{formatCurrency(grvCumPayout ?? 0, 0)}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

interface BreakEvenMarker {
  productId: string
  age: number
  value: number
  color: string
  label: string
}

function breakEvenMarkers(
  data: Record<string, number>[],
  products: LifecycleSeriesResult[],
  paidInKey: string,
  productColors: Record<string, string>,
): BreakEvenMarker[] {
  return products.flatMap((result) => {
    const payoutKey = lifecycleLineKeys(result.productId).payout
    const point = data.find((row) => {
      const paidIn = Number(row[paidInKey] ?? 0)
      const payout = Number(row[payoutKey] ?? 0)
      return paidIn > 0 && payout >= paidIn
    })
    if (!point) return []
    return [{
      productId: result.productId,
      age: Number(point.age),
      value: Number(point[paidInKey] ?? 0),
      color: productColors[result.productId],
      label: getProductMeta(result.productId)?.shortLabel ?? result.label,
    }]
  })
}

// ---------------------------------------------------------------------------
// Accessible table — visually hidden, screen-reader summary of lifecycle data
// ---------------------------------------------------------------------------

interface BreakEvenAccessibleTableProps {
  selectedResults: LifecycleSeriesResult[]
  data: Record<string, number>[]
  breakEvenPoints: BreakEvenMarker[]
  horizonAge: number
}

function BreakEvenAccessibleTable({
  selectedResults,
  data,
  breakEvenPoints,
  horizonAge,
}: BreakEvenAccessibleTableProps) {
  if (selectedResults.length === 0 || data.length === 0) return null

  // Use the last data point at the horizon age for cumulative totals.
  const lastPoint = data[data.length - 1] ?? {}
  const paidInKey = selectedResults[0] ? lifecycleLineKeys(selectedResults[0].productId).paidIn : undefined
  const totalPaidIn = paidInKey ? Number(lastPoint[paidInKey] ?? 0) : 0

  const breakEvenByProductId = new Map(breakEvenPoints.map((p) => [p.productId, p.age]))

  return (
    <table className="sr-only" aria-label="Lebenszyklus-Daten (Zusammenfassung)">
      <caption>
        Kumulierte Netto-Einzahlungen und Netto-Auszahlungen bis Alter {horizonAge}
      </caption>
      <thead>
        <tr>
          <th scope="col">Produkt</th>
          <th scope="col">Netto eingezahlt (kumuliert)</th>
          <th scope="col">Netto ausgezahlt (kumuliert, Alter {horizonAge})</th>
          <th scope="col">Break-Even-Alter</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Vergleichswert: eigene Beiträge</td>
          <td>{formatCurrency(totalPaidIn, 0)}</td>
          <td>-</td>
          <td>-</td>
        </tr>
        {selectedResults.map((result) => {
          const keys = lifecycleLineKeys(result.productId)
          const cumPayout = Number(lastPoint[keys.payout] ?? 0)
          const meta = getProductMeta(result.productId)
          const label = meta?.shortLabel ?? result.label
          const breakEvenAge = breakEvenByProductId.get(result.productId)
          return (
            <tr key={result.productId}>
              <td>{label}</td>
              <td>{formatCurrency(result.totalUserCost, 0)}</td>
              <td>{formatCurrency(cumPayout, 0)}</td>
              <td>{breakEvenAge !== undefined ? `Alter ${breakEvenAge}` : 'nicht erreicht'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
