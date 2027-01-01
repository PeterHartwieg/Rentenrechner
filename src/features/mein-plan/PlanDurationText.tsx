import type { DurationDescriptor } from '../../app/planSummary'

/** Shared copy component: duration is supplied by state, never inferred from product. */
export function PlanDurationText({ duration }: { duration: DurationDescriptor }) {
  switch (duration.kind) {
    case 'lifelong': return <>Lebenslang</>
    case 'fixed-term': return <>Bis Alter {duration.endAge} ({duration.years} Jahre)</>
    case 'drawdown-shared-horizon': return <>Entnahme bis Alter {duration.endAge}</>
    case 'avd-plan': return <>Auszahlplan bis Alter {duration.endAge}</>
  }
}
