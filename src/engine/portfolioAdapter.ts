/**
 * PortfolioAdapter — thin orchestration layer for combine-mode simulation.
 *
 * Iterates over per-product instance arrays and drives per-instance simulation
 * without modifying per-product simulators or the registry. The legacy engine
 * `ScenarioAssumptions` stays singleton-shaped; per-instance projection adapts
 * each instance into that shape before simulation, then tags the result with
 * `instanceId`.
 *
 * Focused sub-modules handle the heavy lifting:
 *  - `portfolioProjection.ts` — neutralised defaults, slot detection, key
 *    stripping, paid-up overrides, `projectInstanceToScenarioAssumptions`,
 *    and `singletonViewOfWorkspace`.
 *  - `portfolioFunding.ts` — paid-up funding helpers, cross-instance bAV /
 *    Basisrente / AVD / Riester cap aggregation, `buildPortfolioFunding`.
 *  - `portfolioTransfer.ts` — transfer event collection, calendar-year to
 *    contract-year conversion, surrender-tax computation,
 *    `buildInstanceCapitalPolicy`.
 *  - `portfolioAllowance.ts` — §20 Abs. 9 EStG demand calculation, per-year
 *    apportionment, ETF re-run orchestration.
 *
 * Per-instance retirement-tax + KV/PV aggregation lives in
 * `portfolioCombine.ts`, which consumes the `perInstance` map produced here.
 */

import type {
  GermanRules,
  ProductResult,
  ReturnScenario,
} from '../domain'
import type { PortfolioFunding, Workspace } from '../domain/workspace'
import type { EtfInstance, TransferEvent } from '../domain/instances'
import {
  buildContext,
  buildEtfCalculationContext,
  type BuildContextOverrides,
  type EtfCalculationContext,
  type InstanceCapitalPolicy,
} from './simulationContext'
import {
  buildInstanceCapitalPolicy,
  collectTransferEvents,
  eventCalendarYearToContractYear,
  findInstanceById,
  requestedSourceDebit,
  settleTransferEvents,
  transferSettlementsFor,
  type TransferSettlementMap,
} from './portfolioTransfer'
import { simulate as simulateBav } from './products/bav'
import { simulateEtf } from './products/etf'
import { simulate as simulateInsurance } from './products/insurance'
import { simulate as simulateBasisrente } from './products/basisrente'
import { simulate as simulateAvd } from './products/altersvorsorgedepot'
import { simulate as simulateRiester } from './products/riester'
import { confidenceForResult } from '../utils/evidence'
import {
  NEUTRALISED_BAV,
  NEUTRALISED_ETF,
  NEUTRALISED_INSURANCE,
  NEUTRALISED_BASISRENTE,
  NEUTRALISED_ALTERSVORSORGEDEPOT,
  NEUTRALISED_RIESTER,
  detectProductSlot,
  slotToProductId,
  applyPaidUpOverridesToProjection,
  projectEtfInstanceToAssumptions,
  projectInstanceToScenarioAssumptions,
  singletonViewOfWorkspace,
  scenarioForInstance,
  type AnyInstance,
} from './portfolioProjection'
import { buildPortfolioFunding } from './portfolioFunding'
import { certifiedUnterschiedsbetragIsHalved } from './certifiedPensionTaxSplit'
import { legalConstants } from '../rules/legalConstants'
import { applyCrossInstanceSparerpauschbetrag } from './portfolioAllowance'

// Re-export the public API that callers currently import from this module.
export {
  NEUTRALISED_BAV,
  NEUTRALISED_ETF,
  NEUTRALISED_INSURANCE,
  NEUTRALISED_BASISRENTE,
  NEUTRALISED_ALTERSVORSORGEDEPOT,
  NEUTRALISED_RIESTER,
  projectInstanceToScenarioAssumptions,
  singletonViewOfWorkspace,
  buildPortfolioFunding,
  type AnyInstance,
}

// Transfer event collection, surrender-tax computation, and instance
// capital-policy construction live in `portfolioTransfer.ts`.
// Re-exported here for back-compat with callers that imported from this module.
export { buildInstanceCapitalPolicy } from './portfolioTransfer'

// ---------------------------------------------------------------------------
// `simulatePortfolio`
// ---------------------------------------------------------------------------

/**
 * Run the full per-instance portfolio simulation for a v2 workspace.
 *
 * For each active instance:
 *  1. Look up its portfolio-funding share.
 *  2. Project to a singleton-shaped `ScenarioAssumptions` via
 *     `projectInstanceToScenarioAssumptions`.
 *  3. Build a per-call `SimulationContext` with the funding share via
 *     `BuildContextOverrides` (additive — see `simulationContext.ts`).
 *  4. Call the relevant per-product simulator DIRECTLY (NOT the registry loop).
 *  5. Tag the resulting `ProductResult` with `instanceId`.
 *
 * Surrendered instances are skipped entirely.
 *
 * Returns:
 *   - `perInstance`: keyed by instance id, value is the array of
 *     `ProductResult` entries (one per `returnScenario`) for that instance.
 *   - `portfolioFunding`: the cross-instance funding aggregates (consumed by
 *     the dashboard view-model).
 */
export function simulatePortfolio(
  workspace: Workspace,
  rules: GermanRules,
): {
  perInstance: Record<string, ProductResult[]>
  portfolioFunding: PortfolioFunding
} {
  const profile = workspace.baseline.profile
  const wsa = workspace.baseline.assumptions
  const portfolioFunding = buildPortfolioFunding(workspace, rules)
  const perInstance: Record<string, ProductResult[]> = {}
  const firstActiveBav = wsa.bav.find(b => b.status !== 'surrendered' && b.status !== 'paid_up')
  const bavFundingAnchor = firstActiveBav
    ? portfolioFunding.bavByInstanceId[firstActiveBav.instanceId]
    : undefined
  const withBavFundingAnchor = (overrides: BuildContextOverrides): BuildContextOverrides =>
    ({
      ...(bavFundingAnchor ? { bavFundingOverride: bavFundingAnchor } : {}),
      salaryForOtherFundingOverride: portfolioFunding.salaryAfterBasisrenteDeduction,
      ...overrides,
    })

  // Collect all transfer events once so per-instance lookup is O(1).
  const { outboundBy, inboundBy, events: transferEvents } = collectTransferEvents(wsa)
  const capitalPolicyFor = (
    inst: AnyInstance,
    settled: TransferSettlementMap,
  ): InstanceCapitalPolicy | undefined =>
    buildInstanceCapitalPolicy(
      inst,
      workspace,
      rules,
      outboundBy.get(inst.instanceId) ?? [],
      inboundBy.get(inst.instanceId) ?? [],
      settled,
    )
  const requestedDebit = (event: TransferEvent): number =>
    findInstanceById(workspace, event.sourceInstanceId) ? requestedSourceDebit(event) : 0

  /**
   * Untagged per-instance simulator for one scenario and one capital policy.
   * Contexts are built once per instance; only the capital policy varies, so
   * transfer settlement can re-run a source cheaply.
   */
  type InstanceSimulator = (
    scenario: ReturnScenario,
    policy: InstanceCapitalPolicy | undefined,
  ) => ProductResult
  const simulators = new Map<string, InstanceSimulator>()
  const simulatedInstances: AnyInstance[] = []

  const registerFor = <T extends AnyInstance>(
    instances: readonly T[],
    productSimulate: (ctx: ReturnType<typeof buildContext>, scenario: ReturnScenario) => ProductResult,
    fundingOverrideFor: (instance: T) => BuildContextOverrides,
  ) => {
    for (const inst of instances) {
      if (inst.status === 'surrendered' || inst.status === 'offered') continue
      const projectedRaw = projectInstanceToScenarioAssumptions(inst, wsa)
      // Paid-up: switch the active product slot to phase-2 fees (no acquisition /
      // contribution / fixed-admin fees; wrapper / fund / pension-payout fees
      // continue). ETF has no `fees` field; the simulator ignores paid-up status
      // (no contributions are honored anyway; the user just stops contributing).
      const projected = inst.status === 'paid_up'
        ? applyPaidUpOverridesToProjection(projectedRaw, detectProductSlot(inst))
        : projectedRaw
      // The capital policy is the only per-scenario input; it is attached below.
      const ctx = buildContext(profile, projected, rules, fundingOverrideFor(inst))
      simulators.set(inst.instanceId, (scenario, instanceCapitalPolicy) =>
        productSimulate({ ...ctx, instanceCapitalPolicy }, scenarioForInstance(scenario, inst)))
      simulatedInstances.push(inst)
    }
  }

  // ---------------------------------------------------------------------------
  // ETF instances — narrow per-instance path (issue #380)
  //
  // ETF is the first product simulated WITHOUT the six-product singleton
  // reconstruction: the per-instance context carries only the fields the ETF
  // math reads (profile, rules, ETF assumption slice, payout horizon, explicit
  // monthly cost, capital policy, optional shared allowance). No
  // `projectInstanceToScenarioAssumptions`, no `buildContext` funding
  // pre-pass, therefore no neutralised bAV / Basisrente / AVD / Riester
  // inputs. Numbers are pinned against the pre-change engine freeze by
  // `etfContextParity.test.ts` (full precision, last-digit drift only).
  // ---------------------------------------------------------------------------
  const fullEtfAllowance = rules.capitalGains.saverAllowance
    * (workspace.baseline.partner !== undefined ? 2 : 1)
  const buildEtfInstanceContext = (
    inst: EtfInstance,
    instanceCapitalPolicy: InstanceCapitalPolicy | undefined,
    saverAllowanceOverride?: (yearIndex: number) => number,
  ): EtfCalculationContext =>
    buildEtfCalculationContext({
      profile,
      rules,
      assumptions: {
        etf: projectEtfInstanceToAssumptions(inst),
        inflationRate: wsa.inflationRate,
        retirementEndAge: wsa.retirementEndAge,
      },
      // Paid-up stops contributions. An instance without `monthlyContribution`
      // gets 0 — byte-identical to the previous path, where the override stayed
      // undefined and the ETF fell back to `bavFunding.monthlyNetCost` of the
      // neutralised bAV projection, which is 0.
      monthlyUserCost: inst.status === 'paid_up' ? 0 : inst.monthlyContribution ?? 0,
      instanceCapitalPolicy,
      saverAllowanceOverride: saverAllowanceOverride ?? (() => fullEtfAllowance),
    })

  registerFor(wsa.bav, simulateBav, (inst) => ({
    bavFundingOverride: portfolioFunding.bavByInstanceId[inst.instanceId],
  }))
  // Settlement probes for ETF sources. With ≥2 active ETF instances the final
  // run shares the §20 Abs. 9 EStG allowance (`applyCrossInstanceSparerpauschbetrag`),
  // so a source can owe more Vorabpauschale tax than under the full allowance.
  // Probing with a zero allowance measures a lower bound of the capital the
  // final run holds, so the settled gross never exceeds the actual source
  // debit and the target is never credited more than the source loses.
  const settlementProbes = new Map<string, InstanceSimulator>()
  const sharesEtfAllowance =
    wsa.etf.filter((e) => e.status !== 'surrendered' && e.status !== 'offered').length >= 2
  for (const inst of wsa.etf) {
    if (inst.status === 'surrendered' || inst.status === 'offered') continue
    simulators.set(inst.instanceId, (scenario, policy) =>
      simulateEtf(buildEtfInstanceContext(inst, policy), scenarioForInstance(scenario, inst)))
    if (sharesEtfAllowance) {
      settlementProbes.set(inst.instanceId, (scenario, policy) =>
        simulateEtf(buildEtfInstanceContext(inst, policy, () => 0), scenarioForInstance(scenario, inst)))
    }
    simulatedInstances.push(inst)
  }
  // Combine-mode honors per-instance insurance `monthlyContribution` via the
  // override. Compare-mode falls back to `bavFunding.monthlyNetCost` — see
  // insurance simulator and CLAUDE.md.
  registerFor(wsa.insurance, simulateInsurance, (inst) => ({
    insuranceMonthlyUserCostOverride: inst.status === 'paid_up' ? 0 : inst.monthlyContribution,
  }))
  registerFor(wsa.basisrente, simulateBasisrente, (inst) => withBavFundingAnchor({
    basisrenteFundingOverride: portfolioFunding.basisrenteByInstanceId[inst.instanceId],
  }))
  registerFor(wsa.altersvorsorgedepot, simulateAvd, (inst) => withBavFundingAnchor({
    altersvorsorgedepotFundingOverride: portfolioFunding.altersvorsorgedepotByInstanceId[inst.instanceId],
    altersvorsorgedepotFundingScheduleOverride:
      portfolioFunding.altersvorsorgedepotYearlyByInstanceId[inst.instanceId],
  }))
  registerFor(wsa.riester, simulateRiester, (inst) => withBavFundingAnchor({
    certifiedContractStartYear: inst.contractStartYear,
    riesterFundingOverride: portfolioFunding.riesterByInstanceId[inst.instanceId],
    riesterFundingScheduleOverride:
      portfolioFunding.riesterYearlyByInstanceId[inst.instanceId],
  }))

  // ---------------------------------------------------------------------------
  // Transfer settlement (audit C1) — once per scenario, against the capital
  // each source actually holds at the event's year start in THAT scenario.
  // The settled gross drives both the source withdrawal and the target
  // credit, so a transfer can never create household capital.
  // ---------------------------------------------------------------------------
  const contractYearsSimulated = Math.ceil(Math.max(0, profile.retirementAge - profile.age))
  const settleScenario = (scenario: ReturnScenario): TransferSettlementMap => {
    if (transferEvents.length === 0) return new Map()
    const contractYearOf = (event: TransferEvent) => Math.max(1, event.year - rules.year + 1)
    return settleTransferEvents({
      events: transferEvents,
      rulesYear: rules.year,
      requestedDebit,
      capitalAvailableAtYearStart: (sourceId, contractYear, settled) => {
        if (contractYear > contractYearsSimulated) return undefined
        const source = findInstanceById(workspace, sourceId)
        if (!source) return 0
        const simulateSource = settlementProbes.get(sourceId) ?? simulators.get(sourceId)
        if (!simulateSource) {
          // Surrendered / offered sources are not projected forward: they hold
          // today's value plus settled inflows, less earlier settled outflows.
          // Inflows are the net injections from the shared capital policy
          // (after haircut and surrender tax), not the gross the upstream
          // source gave up — otherwise a pass-through creates capital.
          let capital = source.currentValueEUR ?? 0
          for (const injection of capitalPolicyFor(source, settled)?.capitalInjections ?? []) {
            if (injection.year <= contractYear) capital += injection.amount
          }
          for (const [event, amount] of settled) {
            if (event.sourceInstanceId === sourceId && contractYearOf(event) < contractYear) capital -= amount
          }
          return Math.max(0, capital)
        }
        // Probe: a zero-amount withdrawal makes the accumulation record the
        // capital available to year-start withdrawals in `contractYear`.
        const base = capitalPolicyFor(source, settled)
        const probe: InstanceCapitalPolicy = {
          ...(base ?? {}),
          capitalWithdrawals: [...(base?.capitalWithdrawals ?? []), { year: contractYear, amount: 0 }],
        }
        const row = simulateSource(scenario, probe).rows.find((r) => r.year === contractYear)
        return row ? Math.max(0, row.capitalBeforeTransferWithdrawals ?? 0) : undefined
      },
    })
  }
  const settledByScenarioId = new Map<string, TransferSettlementMap>()
  const settlementFor = (scenario: ReturnScenario): TransferSettlementMap => {
    let settled = settledByScenarioId.get(scenario.id)
    if (!settled) {
      settled = settleScenario(scenario)
      settledByScenarioId.set(scenario.id, settled)
    }
    return settled
  }

  const tagResult = (
    inst: AnyInstance,
    result: ProductResult,
    settled: TransferSettlementMap,
  ): ProductResult => {
    const inputConfidence = confidenceForResult(
      { productId: slotToProductId(detectProductSlot(inst)) },
      inst.evidenceMap ?? {},
    )
    const transferSettlements = transferSettlementsFor(inst.instanceId, transferEvents, settled, requestedDebit)
    // Tag with instanceId after the simulator returns so the simulator code
    // stays untouched. Attach inputConfidence from the instance's evidenceMap.
    return {
      ...result,
      instanceId: inst.instanceId,
      inputConfidence,
      ...(transferSettlements.length > 0 ? { transferSettlements } : {}),
    }
  }

  // ---------------------------------------------------------------------------
  // Certified transfers between AV-Depot / Riester contracts carry the
  // source's known §22 Nr. 5 split (#498). §3 Nr. 55c EStG exempts the
  // transfer only as far as it would be taxable today: the subsidised value
  // and the gain on unsubsidised contributions. The target taxes payouts
  // resting on that exempt amount under Satz 1 (§22 Nr. 5 Satz 2 excludes it
  // from the Satz 2 split); only the unsubsidised principal keeps its basis.
  //
  // A transfer's split depends only on the source's history before the
  // event, so the components are settled as a fixed point: every round
  // re-simulates the ledger contracts with the previous round's components.
  // Chronological chains (A → B, later B → A) settle within one round per
  // event, independent of inventory order.
  // ---------------------------------------------------------------------------
  const isCertifiedLedgerSlot = (inst: AnyInstance) => {
    const slot = detectProductSlot(inst)
    return slot === 'altersvorsorgedepot' || slot === 'riester'
  }
  type Components = NonNullable<InstanceCapitalPolicy['certifiedInjectionComponents']>
  const ledgerTransfers = transferEvents.filter((event) => {
    if (event.type !== 'certified') return false
    const source = findInstanceById(workspace, event.sourceInstanceId)
    const target = findInstanceById(workspace, event.targetInstanceId)
    return !!source && !!target && isCertifiedLedgerSlot(source) && isCertifiedLedgerSlot(target)
      && simulators.has(source.instanceId)
  })
  const withComponents = (
    policy: InstanceCapitalPolicy | undefined,
    components: Components | undefined,
  ): InstanceCapitalPolicy | undefined =>
    policy && components && components.length > 0
      ? { ...policy, certifiedInjectionComponents: components }
      : policy
  const componentsFrom = (
    results: ReadonlyMap<string, ProductResult>,
    settled: TransferSettlementMap,
  ): Map<string, Components> => {
    const byTarget = new Map<string, Components>()
    for (const event of ledgerTransfers) {
      const amount = settled.get(event)
      if (amount === undefined || amount <= 0) continue
      const sourceResult = results.get(event.sourceInstanceId)
      const split = sourceResult && (sourceResult.productId === 'altersvorsorgedepot' || sourceResult.productId === 'riester')
        ? sourceResult.certifiedPayoutTaxSplit
        : undefined
      const year = eventCalendarYearToContractYear(event.year, rules.year)
      const out = split?.transfersOut.find((t) => t.year === year)
      if (!out || out.amount <= 0) continue
      // Several events leaving the source in one year share its withdrawal.
      const scale = Math.min(1, amount / out.amount)
      const unsubCapital = out.unsubsidisedCapital * scale
      const unsubContributions = out.unsubsidisedContributions * scale
      // §3 Nr. 55c exempts the gain only as far as it would be taxable at
      // transfer: half of it once the source meets the age and twelve-year
      // test (BMF Rn. 167). The exempt part joins the target's Satz 1 part;
      // the untaxed rest stays unsubsidised value and becomes basis.
      const source = findInstanceById(workspace, event.sourceInstanceId)!
      const gain = Math.max(0, unsubCapital - unsubContributions)
      const exemptGain = gain * (certifiedUnterschiedsbetragIsHalved({
        ageAtPayout: profile.age + (event.year - rules.year),
        payoutYear: event.year,
        // An AV-Depot cannot predate the product start.
        contractStartYear: detectProductSlot(source) === 'altersvorsorgedepot'
          ? Math.max(source.contractStartYear, rules.altersvorsorgedepot.productStartYear)
          : source.contractStartYear,
      })
        ? legalConstants.insurance.halbeinkuenfteFactor
        : 1)
      const list = byTarget.get(event.targetInstanceId) ?? []
      list.push({
        year,
        amount,
        unsubsidisedCapital: unsubCapital - exemptGain,
        unsubsidisedContributions: unsubContributions + (gain - exemptGain),
        // The transferred Satz 2 balance is a new tranche for the
        // twelve-year test at the target (BMF Rn. 161–162).
        startYear: event.year,
      })
      byTarget.set(event.targetInstanceId, list)
    }
    return byTarget
  }
  const finalResultsByScenario = new Map<string, Map<string, ProductResult>>()
  const finalResultsFor = (scenario: ReturnScenario): Map<string, ProductResult> => {
    const cached = finalResultsByScenario.get(scenario.id)
    if (cached) return cached
    const settled = settlementFor(scenario)
    const results = new Map<string, ProductResult>()
    for (const inst of simulatedInstances) {
      results.set(inst.instanceId, simulators.get(inst.instanceId)!(scenario, capitalPolicyFor(inst, settled)))
    }
    const ledgerInstances = simulatedInstances.filter(isCertifiedLedgerSlot)
    let signature = ''
    for (let round = 0; round < ledgerTransfers.length; round++) {
      const components = componentsFrom(results, settled)
      const nextSignature = JSON.stringify([...components.entries()].sort(([a], [b]) => a.localeCompare(b)))
      if (nextSignature === signature) break
      signature = nextSignature
      for (const inst of ledgerInstances) {
        results.set(inst.instanceId, simulators.get(inst.instanceId)!(
          scenario,
          withComponents(capitalPolicyFor(inst, settled), components.get(inst.instanceId)),
        ))
      }
    }
    finalResultsByScenario.set(scenario.id, results)
    return results
  }

  for (const inst of simulatedInstances) {
    // Initial ETF pass uses the full household Sparerpauschbetrag;
    // `applyCrossInstanceSparerpauschbetrag` below re-runs when ≥2 ETF
    // instances are present so they share the §20 Abs. 9 EStG allowance.
    perInstance[inst.instanceId] = wsa.returnScenarios.map((scenario) => {
      const settled = settlementFor(scenario)
      return tagResult(inst, finalResultsFor(scenario).get(inst.instanceId)!, settled)
    })
  }

  const simulateEtfInstance = (
    inst: EtfInstance,
    scenario: ReturnScenario,
    saverAllowanceOverride?: (yearIndex: number) => number,
  ): ProductResult => {
    const settled = settlementFor(scenario)
    const ctx = buildEtfInstanceContext(inst, capitalPolicyFor(inst, settled), saverAllowanceOverride)
    return tagResult(inst, simulateEtf(ctx, scenarioForInstance(scenario, inst)), settled)
  }

  // §20 Abs. 9 EStG grants ONE saver allowance per taxpayer per year (€1 000
  // single / €2 000 joint), not one per account. Re-run ETF instances with a
  // shared per-year schedule when ≥2 are active. Length-1 workspaces skip the
  // re-run (schedule reduces to the full allowance — byte-identical results).
  // The re-run reuses `simulateEtfInstance`, so it goes through the exact same
  // narrow per-instance context assembly as the initial pass — the allowance
  // schedule is the only delta.
  applyCrossInstanceSparerpauschbetrag({
    wsa,
    perInstance,
    rules,
    profile,
    fullAllowance: fullEtfAllowance,
    resimulateEtfInstance: simulateEtfInstance,
  })

  return { perInstance, portfolioFunding }
}

// Cross-instance Sparerpauschbetrag re-run lives in portfolioAllowance.ts.
