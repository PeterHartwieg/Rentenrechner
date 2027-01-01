/**
 * Portfolio state hook (Group G issue 03 — milestone M1.4).
 * Extended in issue 07: auto-pinned baseline, lastEditedAt, rebaseWhatIf,
 * freezeWhatIf, archiveAndRestart.
 *
 * Workspace-level state container for combine-mode. Reads/writes the
 * `Workspace` shape (v2 schema) and exposes baseline + what-if mutators.
 *
 * Coexists with `useCalculatorState` (compare-mode singleton API). The mode
 * tag on the workspace tells the orchestration layer which hook to use.
 *
 * Plan §3 module map:
 *   - `src/app/portfolioState.ts`: this hook.
 *   - `useCalculatorState`: compare-mode keeps the singleton API.
 */

import { getCurrentYear } from '../rules/currentYear'
import { useCallback, useSyncExternalStore } from 'react'
import type {
  Scenario,
  WhatIfScenario,
  Workspace,
  WorkspaceAssumptionsV2,
} from '../domain/workspace'
import type { InputStatusMap } from '../domain/inputStatus'
import type {
  BavInstance,
  EtfInstance,
  InsuranceInstance,
  BasisrenteInstance,
  AltersvorsorgedepotInstance,
  RiesterInstance,
} from '../domain/instances'
import {
  defaultWorkspace,
  loadSavedWorkspaceWithSource,
  saveWorkspace,
} from '../storage'
import { hasShareStateInUrl } from '../utils/urlShareDetect'
import {
  addInstanceToWorkspace,
  removeInstanceFromWorkspace,
  newInstanceId,
  newScenarioId,
  deepCloneScenario,
  defaultInstanceLabel,
  isGeneratedInstanceLabel,
} from './workspaceIdentity'
import { INVENTORY_PRODUCT_REGISTRY } from '../features/inventory/inventoryProductRegistry'
import { scenarioDiff, applyDiff } from './scenarioDiff'
import type { SavedScenario } from '../data/scenarioLibrary'
import { addArchivedEntry } from '../data/scenarioLibrary'
import { singletonViewOfWorkspace } from '../engine/portfolioAdapter'
import { defaultAssumptions } from '../data/defaultScenario'
import { PRODUCT_REGISTRY } from '../engine/productRegistry'
import { INSTANCE_VALIDATOR_BY_PRODUCT } from '../utils/scenarioSchema'

/** Union of all per-product instance types for `addPopulatedInstance`. */
export type AnyInstance =
  | BavInstance
  | EtfInstance
  | InsuranceInstance
  | BasisrenteInstance
  | AltersvorsorgedepotInstance
  | RiesterInstance

/**
 * Give a freshly added contract the label it should carry once it lands in the
 * workspace.
 *
 * The rule (browser-verification finding 1, which produced "ETF #1 #1"):
 *
 *  - a provider name wins — "ETF – Trade Republic" is never numbered;
 *  - a label the user typed is never rewritten;
 *  - a generated label is the plain product name for the only contract of that
 *    product, and gains " #N" from the second one on.
 */
export function applyDisambiguatingLabel<T extends AnyInstance>(
  productId: MultiInstanceProductId,
  instance: T,
  count: number,
): T {
  if (instance.anbieter && instance.anbieter.trim() !== '') return instance
  if (!isGeneratedInstanceLabel(productId, instance.label ?? '')) return instance
  return { ...instance, label: defaultInstanceLabel(productId, count) }
}

// Re-export so existing callers (tests, recommender, ContractDecisionMenu, etc.)
// continue to work without changes.
export { newScenarioId, deepCloneScenario }

/**
 * Load the initial workspace for this session.
 *
 * When a valid `?s=` compare share URL is present the active view must show
 * the shared compare state, not the user's saved combine-mode workspace.
 * We override `mode` to `'compare'` in that case so `isCombineMode` is false
 * and `useCalculatorState` (which reads `readUrlState()`) wins for this view.
 * The underlying combine workspace remains untouched in localStorage — the
 * override is session-scoped (in-memory only).
 */
export function loadInitialWorkspace(): Workspace {
  const loaded = loadSavedWorkspaceWithSource()
  // A workspace migrated from STORAGE_KEY_V1 carries one `${productId}-singleton`
  // instance per product slot the *comparison* filled — ETF and private
  // Rentenversicherung unconditionally, because their contribution is derived
  // from the bAV net cost rather than stored. Those are a projection of the
  // comparison, never contracts the user entered, and only a combine-mode
  // write reaches STORAGE_KEY_V2, so a v1-only save can never hold a real one.
  //
  // Dropping them at hydration rather than at render is what makes the rule
  // hold: the store is the workspace every mutation reads and writes back, so
  // a phantom left in it is persisted by the first real edit — which is how a
  // user who visited `/vergleich` before adding their first ETF-Depot ended up
  // with "ETF-Depot", "ETF-Depot #2" and six contracts they never entered.
  // `hasStartedPlan` / `withoutPlanInstances` still guard the render path for
  // workspaces this function did not produce.
  const saved =
    loaded === null
      ? deepCloneScenario(defaultWorkspace)
      : loaded.source === 'v1'
        ? withoutPlanInstances(loaded.workspace)
        : loaded.workspace
  if (hasShareStateInUrl() && saved.mode === 'combine') {
    return { ...saved, mode: 'compare' }
  }
  return saved
}

/**
 * Has the user actually started a personal plan?
 *
 * The `/` dispatch uses this to decide between the plan's "not started" state
 * and the populated plan, and `/vergleich` uses it to decide whether offering
 * "Angaben aus meinem Plan verwenden" makes sense.
 *
 * Two signals:
 *
 *  1. `baseline.lastEditedAt` — every workspace mutation stamps it, including
 *     the wizard's `onComplete`, and only combine-mode writes reach
 *     STORAGE_KEY_V2, so a compare-only session can never produce one. This
 *     is the primary signal.
 *  2. Contracts in a workspace already tagged `mode: 'combine'` — the safety
 *     net for a legacy save that predates the edit stamp.
 *
 * The mode tag alone is not enough: the landing page's combine CTA flips the
 * mode *before* the wizard opens, and the wizard has to open in onboarding
 * mode, not edit mode.
 *
 * Counting instance arrays unconditionally is what produced the "six assumed contracts and a
 * 4.568 € total" surprise for a visitor who only ever used `/vergleich`:
 * compare-mode persists a v1 envelope, `loadSavedWorkspace` falls back to it,
 * and `migrateV1ToV2` synthesises one instance per meaningful product slot
 * (ETF + private Rente unconditionally). Those instances are a projection of
 * the comparison, not contracts the user entered — so they must not decide
 * whether a plan exists. A real contract always arrives through
 * `addInstanceToWorkspace` / `addPopulatedInstance`, both of which stamp
 * `lastEditedAt`, so nothing the user actually created is missed.
 *
 * Pure and React-free so route dispatch and tests can call it directly.
 */
export function hasStartedPlan(workspace: Workspace): boolean {
  if (workspace.baseline.lastEditedAt !== undefined) return true
  if (workspace.mode !== 'combine') return false
  const wsa = workspace.baseline.assumptions
  for (const entry of PRODUCT_REGISTRY) {
    const raw = (wsa as unknown as Record<string, unknown>)[entry.assumptionsKey]
    if (Array.isArray(raw) && raw.length > 0) return true
  }
  return false
}

/**
 * Strip every product instance from a workspace's baseline.
 *
 * Used by the `/` plan surface for the not-started state: the workspace that
 * `loadInitialWorkspace` hands back may carry compare-mode-derived instances
 * (see `hasStartedPlan`), and neither the simulation, the readiness verdict
 * nor `selectPlanSummary` may be computed against those — they would report a
 * household total for contracts the user never entered.
 *
 * Returns the same reference when there is nothing to strip, so callers can
 * use it inside `useMemo` without churning downstream dependencies.
 */
export function withoutPlanInstances(workspace: Workspace): Workspace {
  const wsa = workspace.baseline.assumptions
  const cleared: Record<string, unknown> = {}
  for (const entry of PRODUCT_REGISTRY) {
    const raw = (wsa as unknown as Record<string, unknown>)[entry.assumptionsKey]
    if (Array.isArray(raw) && raw.length > 0) cleared[entry.assumptionsKey] = []
  }
  if (Object.keys(cleared).length === 0) return workspace
  return {
    ...workspace,
    baseline: {
      ...workspace.baseline,
      assumptions: { ...wsa, ...cleared } as WorkspaceAssumptionsV2,
    },
  }
}

// ---------------------------------------------------------------------------
// Pure state-transition helpers (consumed by the React hook AND by tests)
// ---------------------------------------------------------------------------

/**
 * Fork a new what-if from the given baseline scenario. Sets
 * `derivedFromBaselineId` and `derivedFromBaselineSnapshot` (a frozen
 * structuredClone of the baseline) so re-base can reconstruct the user's
 * deltas later.
 */
export function forkBaselineScenario(
  baseline: Scenario,
  label: string,
  origin: Scenario['origin'] = 'manual',
): WhatIfScenario {
  return {
    id: newScenarioId('whatif'),
    label,
    riesterJointAssessment: baseline.riesterJointAssessment,
    profile: deepCloneScenario(baseline.profile),
    partner: baseline.partner ? deepCloneScenario(baseline.partner) : undefined,
    assumptions: deepCloneScenario(baseline.assumptions),
    createdAt: new Date().toISOString(),
    origin,
    derivedFromBaselineId: baseline.id,
    derivedFromBaselineSnapshot: deepCloneScenario(baseline),
  }
}

/**
 * Re-base a what-if against a new baseline.
 *
 * Algorithm (Plan §2.1 / Decision A3):
 *  1. Compute the diff between the what-if's current state and its stale
 *     `derivedFromBaselineSnapshot` (those are the user's deltas).
 *  2. Clone the new baseline.
 *  3. Apply the deltas onto the clone.
 *  4. Stamp a new `derivedFromBaselineSnapshot` pointing at the new baseline.
 *
 * The result carries the user's intentional changes on top of the fresh
 * baseline. Fields not touched by the user revert to the new baseline's values.
 */
export function rebaseWhatIf(
  whatIf: WhatIfScenario,
  newBaseline: Scenario,
): WhatIfScenario {
  // Step 1: compute the user's deltas
  const deltas = scenarioDiff(whatIf.derivedFromBaselineSnapshot, whatIf)

  // Step 2-3: fork from new baseline, apply deltas
  const rebased = applyDiff(deepCloneScenario(newBaseline), deltas)

  return {
    ...rebased,
    id: whatIf.id,
    label: whatIf.label,
    createdAt: whatIf.createdAt,
    origin: whatIf.origin,
    derivedFromBaselineId: newBaseline.id,
    derivedFromBaselineSnapshot: deepCloneScenario(newBaseline),
    // Clear any frozen marker — the what-if is now in sync with the new baseline.
    frozenAt: undefined,
  } as WhatIfScenario
}

// ---------------------------------------------------------------------------
// Undo, staleness and shape drift (pure; state contract §5)
// ---------------------------------------------------------------------------

/**
 * One level of undo for a workspace mutation.
 *
 * Deliberately a whole-workspace snapshot rather than an inverse operation:
 * removing a contract touches instance arrays, transfer events on *other*
 * contracts, pins, visibility and what-if staleness at once, and only a full
 * snapshot restores all of that together. In-memory and session-scoped — never
 * persisted (lead decision "Target and undo").
 */
export interface WorkspaceUndo {
  id: string
  /** German, supplied by the caller ("Vertrag entfernt"). */
  label: string
  /** Set when the mutation added, changed or removed one contract. */
  contract?: ContractChange
  createdAt: number
  /** The workspace as it was immediately before the mutation. */
  previous: Workspace
}

/** Which contract a mutation touched, so the UI can name it and mark its row. */
export interface ContractChange {
  kind: 'added' | 'updated' | 'removed'
  instanceId: string
  /** Its name at the time of the change. */
  label: string
}

const CONTRACT_CHANGE_VERB: Record<ContractChange['kind'], string> = {
  added: 'hinzugefügt',
  updated: 'geändert',
  removed: 'entfernt',
}

/** "„Mein Depot“ hinzugefügt", or the plain label for every other mutation. */
export function undoNoticeText(undo: WorkspaceUndo): string {
  return undo.contract
    ? `„${undo.contract.label}“ ${CONTRACT_CHANGE_VERB[undo.contract.kind]}`
    : undo.label
}

let undoCounter = 0

function newUndoId(): string {
  undoCounter += 1
  return `undo-${Date.now().toString(36)}-${undoCounter}`
}

/** Why `applyWhatIf` refused. */
export type WhatIfApplyFailure = 'stale' | 'shape-drift' | 'not-found'

export type ApplyWhatIfResult =
  | { ok: true; undo: WorkspaceUndo }
  | { ok: false; reason: WhatIfApplyFailure }

export type RebaseWhatIfResult =
  | { ok: true; undo: WorkspaceUndo }
  | { ok: false; reason: 'not-found' | 'shape-drift' }

/**
 * The point in time a what-if's frozen baseline snapshot represents.
 *
 * `forkBaselineScenario` clones the baseline wholesale, so the snapshot carries
 * the *baseline's* `createdAt` — which never moves. Re-basing replaces the
 * snapshot with a clone of the current baseline, and that clone carries the
 * baseline's `lastEditedAt`. Taking the later of the two is what makes "and has
 * not been rebased" work: without it a rebase could never clear staleness.
 */
export function whatIfSnapshotTime(whatIf: WhatIfScenario): number {
  const snapshot = whatIf.derivedFromBaselineSnapshot
  const createdAt = Date.parse(snapshot.createdAt)
  return Math.max(Number.isFinite(createdAt) ? createdAt : 0, snapshot.lastEditedAt ?? 0)
}

/**
 * `true` when the baseline moved after the what-if's snapshot was taken.
 *
 * Same convention as the existing `BaselineStaleBadge`: only a real timestamp
 * counts as an edit. Freezing does **not** clear staleness — keeping a snapshot
 * is a viewing decision, not an apply permission (journey map §2).
 */
export function whatIfIsStale(whatIf: WhatIfScenario, baseline: Scenario): boolean {
  const editedAt = baseline.lastEditedAt ?? 0
  if (editedAt <= 0) return false
  return editedAt > whatIfSnapshotTime(whatIf)
}

/**
 * `true` when both scenarios hold the same contracts, in the same order, in
 * every product array.
 *
 * `scenarioDiff` matches array entries **by index**, so a delta computed against
 * a snapshot with a different instance sequence would be written onto the wrong
 * contract. Apply and rebase both refuse rather than silently corrupting a
 * neighbouring contract.
 */
export function productArrayShapeMatches(a: Scenario, b: Scenario): boolean {
  for (const entry of PRODUCT_REGISTRY) {
    const key = entry.assumptionsKey as string
    const left = (a.assumptions as unknown as Record<string, unknown>)[key]
    const right = (b.assumptions as unknown as Record<string, unknown>)[key]
    if (!Array.isArray(left) || !Array.isArray(right)) continue
    if (left.length !== right.length) return false
    for (let i = 0; i < left.length; i++) {
      const leftId = (left[i] as { instanceId?: string } | undefined)?.instanceId
      const rightId = (right[i] as { instanceId?: string } | undefined)?.instanceId
      if (leftId !== rightId) return false
    }
  }
  return true
}

/**
 * Apply a what-if's user deltas onto the given baseline.
 *
 * The diff is taken against the what-if's own snapshot, never against the live
 * baseline, so only the fields the user actually changed are written. Baseline
 * identity (`id`, `label`, `createdAt`, `origin`) is preserved.
 */
export function applyWhatIfToBaseline(whatIf: WhatIfScenario, baseline: Scenario): Scenario {
  const deltas = scenarioDiff(whatIf.derivedFromBaselineSnapshot, whatIf)
  const applied = applyDiff(deepCloneScenario(baseline), deltas)
  return {
    ...applied,
    id: baseline.id,
    label: baseline.label,
    createdAt: baseline.createdAt,
    origin: baseline.origin,
    lastEditedAt: Date.now(),
  }
}

/**
 * @deprecated Use `rebaseWhatIf` instead. This stub only refreshes the
 * snapshot and is kept for backward compatibility with issue 03 tests.
 */
export function rebaseWhatIfStub(
  whatIf: WhatIfScenario,
  newBaseline: Scenario,
): WhatIfScenario {
  return {
    ...whatIf,
    derivedFromBaselineSnapshot: deepCloneScenario(newBaseline),
  }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/** Product types that support multiple instances (GRV stays singleton). */
export type MultiInstanceProductId =
  | 'bav'
  | 'versicherung'
  | 'riester'
  | 'basisrente'
  | 'altersvorsorgedepot'
  | 'etf'

export interface UsePortfolioStateApi {
  workspace: Workspace
  /**
   * True when the last workspace persist attempt failed (quota exceeded,
   * storage disabled by the browser). `saveWorkspace` returns a boolean since
   * Phase 1; before that the failure was swallowed and the user silently lost
   * their edits on reload. The shell surfaces this as a visible warning.
   */
  storageError: boolean
  baseline: Scenario
  whatIfs: WhatIfScenario[]
  mode: Workspace['mode']
  setMode: (mode: Workspace['mode']) => void
  /**
   * Atomically replace the entire workspace (e.g. after InventoryWizard
   * completes and hands back a freshly-built Workspace). Call this BEFORE
   * any subsequent `setMode` so the first re-render that reads `portfolioState`
   * sees the new data, not stale defaults.
   */
  replaceWorkspace: (workspace: Workspace) => void
  setBaseline: (scenario: Scenario) => void
  /** Update the baseline in-place (preserves id/createdAt). Stamps lastEditedAt. */
  patchBaseline: (patch: Partial<Omit<Scenario, 'id' | 'createdAt'>>) => void
  addWhatIf: (whatIf: WhatIfScenario, options?: { preserveUndo?: boolean }) => void
  updateWhatIf: (id: string, patch: Partial<Omit<WhatIfScenario, 'id'>>) => void
  /** Remove a saved alternative. Returns the undo handle (§5). */
  removeWhatIf: (id: string) => WorkspaceUndo
  /**
   * Fork a new what-if from the current baseline. Sets
   * `derivedFromBaselineId` and `derivedFromBaselineSnapshot` (a frozen
   * structuredClone of the current baseline) so re-base can reconstruct
   * the user's deltas.
   */
  forkBaseline: (label: string, origin?: Scenario['origin']) => WhatIfScenario
  /**
   * Re-base a what-if against the current baseline. Computes a structural
   * diff between the what-if's current state and its stale snapshot, then
   * re-applies those deltas onto the current baseline. Updates
   * `derivedFromBaselineId` + `derivedFromBaselineSnapshot`.
   */
  rebaseWhatIf: (id: string) => void
  /**
   * Same as `rebaseWhatIf`, but reports what happened. Refuses with
   * `'shape-drift'` when the contract sequence moved since the snapshot was
   * taken — an index-matched diff would then be re-applied onto the wrong
   * contract. The plain `rebaseWhatIf` is a no-op in that case.
   */
  tryRebaseWhatIf: (id: string) => RebaseWhatIfResult
  /**
   * Apply a saved alternative's deltas onto the current baseline.
   *
   * Only the fields the user changed inside the what-if are written. Refuses
   * when the alternative is out of date (`'stale'` — rebase and review first)
   * or when the contract sequence drifted (`'shape-drift'`). A frozen snapshot
   * is not an apply permission.
   */
  applyWhatIf: (id: string) => ApplyWhatIfResult
  /**
   * Restore the workspace captured in an undo handle.
   *
   * Undo is one level deep, so only the newest handle is honoured: returns
   * `false` (and changes nothing) when a later mutation has superseded
   * `handle` — restoring it would silently discard that mutation. `true` when
   * the workspace was restored.
   */
  undo: (handle: WorkspaceUndo) => boolean
  /**
   * The most recent undoable mutation, or `null`. One level, in memory, and
   * superseded by the next mutation — the status bar shows it until consumed.
   */
  lastUndo: WorkspaceUndo | null
  /**
   * Freeze a what-if to its current materialised state. Stamps `frozenAt` so
   * the "Baseline hat sich geändert" badge suppresses itself until the next
   * baseline mutation that post-dates the freeze.
   */
  freezeWhatIf: (id: string) => void
  /**
   * Archive the current baseline as a saved library entry named
   * "Baseline {currentYear}", clear all what-ifs, and stamp the workspace
   * so it continues editing the same (now archived) baseline.
   *
   * Returns the created `SavedScenario` so callers can display its name.
   */
  archiveAndRestart: () => SavedScenario
  /**
   * Add a new default instance of the given product type to the baseline.
   * GRV stays singleton and is not in scope.
   */
  addInstance: (productId: MultiInstanceProductId) => void
  /**
   * Add a fully-populated instance (built from draft inputs) to the baseline.
   * Unlike `addInstance`, this preserves user-entered draft values instead of
   * inserting engine defaults.
   */
  addPopulatedInstance: (
    productId: MultiInstanceProductId,
    instance: AnyInstance,
    status?: InputStatusMap,
  ) => { instanceId: string; undo: WorkspaceUndo } | null
  /**
   * Patch an existing instance in place. `patch` is shallow-merged, so nested
   * objects (`fees`, `eligibility`) must arrive complete — which is what
   * `draftToInstancePatch` produces. `status` is merged into the instance's
   * `inputStatus`; keys it does not mention survive untouched.
   *
   * `recordUndo: false` is for live controls: a dragged slider writes many
   * times, and an undo that takes back only the last step would mislead.
   */
  updateInstance: (
    productId: MultiInstanceProductId,
    instanceId: string,
    patch: Partial<AnyInstance>,
    status?: InputStatusMap,
    options?: { recordUndo?: boolean },
  ) => boolean
  /**
   * Remove an instance from the baseline by productId + instanceId, cleaning up
   * every reference to it in the same transaction (see
   * `removeInstanceFromWorkspace`). Returns the undo handle.
   */
  removeInstance: (productId: MultiInstanceProductId, instanceId: string) => WorkspaceUndo
}

/**
 * One line when a write is refused because the resulting instance would not
 * survive the load path. The editor already blocks this via `validateDraft`;
 * reaching here means a caller bypassed it, so make the refusal visible rather
 * than dropping the edit silently.
 */
function warnRejectedInstance(productId: string, instanceId: string): void {
  console.warn(
    `[portfolioState] Vertrag ${instanceId} (${productId}) nicht gespeichert: ` +
      'die Angaben verletzen das gespeicherte Schema.',
  )
}

// ---------------------------------------------------------------------------
// One-level undo store (lead decision: "one level, in memory, shown until
// consumed or superseded by the next mutation. Not persisted.")
//
// The handle deliberately lives *outside* React state. Two hosts mount their
// own `usePortfolioState` (the plan, and `/vertrag/:id/bearbeiten`), and a
// contract removed in the editor redirects back to the plan — so a per-mount
// `useState` would drop the handle exactly when the user needs it. The store is
// module-level and never persisted, so a reload still discards it.
// ---------------------------------------------------------------------------

let lastUndoHandle: WorkspaceUndo | null = null
const lastUndoListeners = new Set<() => void>()

function subscribeLastUndo(listener: () => void): () => void {
  lastUndoListeners.add(listener)
  return () => { lastUndoListeners.delete(listener) }
}

function publishLastUndo(next: WorkspaceUndo | null): void {
  if (lastUndoHandle === next) return
  lastUndoHandle = next
  for (const listener of lastUndoListeners) listener()
}

/** Test seam: drops the pending handle so module state cannot leak between tests. */
export function clearWorkspaceUndo(): void {
  publishLastUndo(null)
}

/**
 * Commit a fully-formed workspace in one store write and record the undo
 * handle for the state it replaced.
 *
 * Module-level so surfaces that do not mount `usePortfolioState` — currently
 * `useAngabenState`'s combine-mode mutators, which drive `/eingaben/produkte`
 * — commit through the same seam. Before this existed, "Entfernen" on that
 * page wrote straight through `updateWorkspaceStore` and left no handle, so
 * the removal had no "Rückgängig" anywhere.
 */
export function commitWorkspace(label: string, next: Workspace, contract?: ContractChange): WorkspaceUndo {
  const previous = getWorkspaceSnapshot()
  const undo: WorkspaceUndo = { id: newUndoId(), label, contract, createdAt: Date.now(), previous }
  writeWorkspace(next)
  publishLastUndo(undo)
  return undo
}

/** Remove one contract from the live workspace and keep the undo for it. */
export function removeContract(productId: MultiInstanceProductId, instanceId: string): WorkspaceUndo {
  const current = getWorkspaceSnapshot()
  const wsKey = INVENTORY_PRODUCT_REGISTRY[productId].wsKey
  const instances = (current.baseline.assumptions[wsKey] ?? []) as unknown as AnyInstance[]
  const label = instances.find((entry) => entry.instanceId === instanceId)?.label
    || defaultInstanceLabel(productId, 1)
  return commitWorkspace(
    'Vertrag entfernt',
    removeInstanceFromWorkspace(current, productId, instanceId),
    { kind: 'removed', instanceId, label },
  )
}

/**
 * Undo a handle. Only the newest one may be undone (see the hook's `undo`).
 */
export function undoWorkspace(handle: WorkspaceUndo): boolean {
  if (!lastUndoHandle || lastUndoHandle.id !== handle.id) return false
  writeWorkspace(lastUndoHandle.previous)
  publishLastUndo(null)
  return true
}

/**
 * Subscribe to the pending undo handle without pulling in the full
 * `usePortfolioState` API. Used by surfaces that only need to render the
 * "… · Rückgängig" status line (e.g. the `/eingaben/produkte` panel).
 */
export function useWorkspaceUndoNotice(): {
  lastUndo: WorkspaceUndo | null
  undo: (handle: WorkspaceUndo) => boolean
} {
  const lastUndo = useSyncExternalStore(
    subscribeLastUndo,
    () => lastUndoHandle,
    () => null,
  )
  return { lastUndo, undo: undoWorkspace }
}

// ---------------------------------------------------------------------------
// Workspace store (module-level, write-through)
//
// The workspace used to live in per-mount `useState` with a persist `useEffect`.
// Every route that mounts `usePortfolioState` (`/`, `/vorsorge/neu`,
// `/vertrag/:id/bearbeiten`, `/alternativen`, `/eingaben`) therefore owned a
// private copy, and a handler that committed and then navigated in the same
// tick unmounted before its persist effect ran — the next route's fresh mount
// re-read the *stale* storage value and its own effect wrote that back, eating
// the commit ("Vertrag hinzugefügt" with an empty plan).
//
// One module-level store fixes both halves: every mount observes the same
// value via `useSyncExternalStore`, and each mutation persists synchronously
// inside the setter, so no commit depends on the committing component still
// being mounted. `storageError` rides along as a published flag rather than
// per-mount state. Mirrors the `lastUndo` store above.
// ---------------------------------------------------------------------------

let workspaceStore: Workspace | null = null
let storageErrorFlag = false
const workspaceListeners = new Set<() => void>()

function emitWorkspace(): void {
  for (const listener of workspaceListeners) listener()
}

export function subscribeWorkspace(listener: () => void): () => void {
  workspaceListeners.add(listener)
  return () => { workspaceListeners.delete(listener) }
}

/**
 * The live workspace. Lazily initialised from storage once per page load —
 * later mounts reuse the in-memory value rather than re-reading localStorage,
 * which is what makes a commit survive an immediate route change.
 */
export function getWorkspaceSnapshot(): Workspace {
  if (workspaceStore === null) workspaceStore = loadInitialWorkspace()
  return workspaceStore
}

function getStorageErrorSnapshot(): boolean {
  return storageErrorFlag
}

/**
 * Publish a new workspace and persist it synchronously. `storageError` is
 * derived from `saveWorkspace`'s boolean, exactly as the old persist effect
 * did.
 *
 * Leaves the pending undo handle alone, so it is private to the three writers
 * that decide about it themselves: `commitWorkspace`, `undoWorkspace` and
 * `addWhatIf` with `preserveUndo`. Everyone else uses `setWorkspaceStore`.
 */
function writeWorkspace(next: Workspace): void {
  if (next === getWorkspaceSnapshot()) return
  workspaceStore = next
  storageErrorFlag = !saveWorkspace(next)
  emitWorkspace()
}

/**
 * Write a new workspace without recording an undo.
 *
 * The pending handle goes: it holds the whole workspace from before its own
 * change, so undoing it after this write would silently discard this write.
 * Doing that here rather than in each caller covers the writers outside
 * `usePortfolioState` too (`useAngabenState`, behind `/eingaben` and
 * `/eingaben/produkte`). A write that changes nothing keeps the handle.
 */
export function setWorkspaceStore(next: Workspace): void {
  if (next === getWorkspaceSnapshot()) return
  publishLastUndo(null)
  writeWorkspace(next)
}

/** Read-modify-write against the live workspace, in one atomic step. */
export function updateWorkspaceStore(updater: (prev: Workspace) => Workspace): Workspace {
  const next = updater(getWorkspaceSnapshot())
  setWorkspaceStore(next)
  return next
}

/**
 * Test seam: drop the in-memory workspace (and the pending undo handle) so a
 * test that seeds localStorage in `beforeEach` gets a store hydrated from its
 * own fixture. Called globally from `src/vitest.setup.ts`.
 */
export function resetPortfolioStore(): void {
  // Deliberately silent: notifying here would make any component still mounted
  // from the previous test re-read `getWorkspaceSnapshot()`, which re-hydrates
  // the store from the localStorage the test is about to clear. Dropping the
  // value is enough — the next mount reads the fresh fixture.
  workspaceStore = null
  storageErrorFlag = false
  lastUndoHandle = null
}

/** Subscribe to the shared workspace. */
export function useWorkspaceValue(): Workspace {
  return useSyncExternalStore(subscribeWorkspace, getWorkspaceSnapshot, getWorkspaceSnapshot)
}

export function usePortfolioState(): UsePortfolioStateApi {
  const workspace = useWorkspaceValue()
  const storageError = useSyncExternalStore(
    subscribeWorkspace,
    getStorageErrorSnapshot,
    getStorageErrorSnapshot,
  )
  const lastUndo = useSyncExternalStore(
    subscribeLastUndo,
    () => lastUndoHandle,
    () => null,
  )

  /**
   * Commit a fully-formed workspace in exactly one store write, recording an
   * undo handle for the state it replaced. Every §5 mutation goes through here,
   * which is what makes the atomicity and one-level-undo rules structural
   * rather than a convention.
   */
  const commit = useCallback(
    (label: string, next: Workspace, contract?: ContractChange): WorkspaceUndo =>
      commitWorkspace(label, next, contract),
    [],
  )

  const replaceWorkspace = useCallback((next: Workspace) => {
    setWorkspaceStore(next)
  }, [])

  const setMode = useCallback((mode: Workspace['mode']) => {
    updateWorkspaceStore((w) => ({ ...w, mode }))
  }, [])

  const setBaseline = useCallback((scenario: Scenario) => {
    updateWorkspaceStore((w) => ({ ...w, baseline: scenario }))
  }, [])

  const patchBaseline = useCallback(
    (patch: Partial<Omit<Scenario, 'id' | 'createdAt'>>) => {
      updateWorkspaceStore((w) => ({
        ...w,
        baseline: { ...w.baseline, ...patch, lastEditedAt: Date.now() },
      }))
    },
    [],
  )

  const addWhatIf = useCallback((whatIf: WhatIfScenario, options?: { preserveUndo?: boolean }) => {
    // A quote review must not clear an existing undo. If that edit is undone,
    // restore the original workspace, discarding reviews of the undone state.
    const current = getWorkspaceSnapshot()
    const next = { ...current, whatIfs: [...current.whatIfs, whatIf] }
    if (options?.preserveUndo) writeWorkspace(next)
    else setWorkspaceStore(next)
  }, [])

  const updateWhatIf = useCallback(
    (id: string, patch: Partial<Omit<WhatIfScenario, 'id'>>) => {
      updateWorkspaceStore((w) => ({
        ...w,
        whatIfs: w.whatIfs.map((wi) => (wi.id === id ? { ...wi, ...patch } : wi)),
      }))
    },
    [],
  )

  const removeWhatIf = useCallback(
    (id: string): WorkspaceUndo => {
      const w = getWorkspaceSnapshot()
      return commit('Alternative entfernt', {
        ...w,
        whatIfs: w.whatIfs.filter((wi) => wi.id !== id),
        pinnedComparisonIds: w.pinnedComparisonIds.filter((p) => p !== id),
      })
    },
    [commit],
  )

  const forkBaseline = useCallback(
    (label: string, origin: Scenario['origin'] = 'manual'): WhatIfScenario => {
      const whatIf = forkBaselineScenario(workspace.baseline, label, origin)
      updateWorkspaceStore((w) => ({ ...w, whatIfs: [...w.whatIfs, whatIf] }))
      return whatIf
    },
    [workspace.baseline],
  )

  const tryRebaseWhatIfCallback = useCallback(
    (id: string): RebaseWhatIfResult => {
      const w = getWorkspaceSnapshot()
      const whatIf = w.whatIfs.find((wi) => wi.id === id)
      if (!whatIf) return { ok: false, reason: 'not-found' }
      if (!productArrayShapeMatches(whatIf.derivedFromBaselineSnapshot, w.baseline)) {
        return { ok: false, reason: 'shape-drift' }
      }
      const undo = commit('Alternative neu berechnet', {
        ...w,
        whatIfs: w.whatIfs.map((wi) => (wi.id === id ? rebaseWhatIf(wi, w.baseline) : wi)),
      })
      return { ok: true, undo }
    },
    [commit],
  )

  const rebaseWhatIfCallback = useCallback(
    (id: string) => {
      tryRebaseWhatIfCallback(id)
    },
    [tryRebaseWhatIfCallback],
  )

  const applyWhatIfCallback = useCallback(
    (id: string): ApplyWhatIfResult => {
      const w = getWorkspaceSnapshot()
      const whatIf = w.whatIfs.find((wi) => wi.id === id)
      if (!whatIf) return { ok: false, reason: 'not-found' }
      // Drift is reported ahead of staleness: it is the more specific failure
      // and the one a rebase cannot fix, so the user needs to hear it first.
      if (!productArrayShapeMatches(whatIf.derivedFromBaselineSnapshot, w.baseline)) {
        return { ok: false, reason: 'shape-drift' }
      }
      if (whatIfIsStale(whatIf, w.baseline)) return { ok: false, reason: 'stale' }
      const undo = commit('Alternative übernommen', {
        ...w,
        baseline: applyWhatIfToBaseline(whatIf, w.baseline),
      })
      return { ok: true, undo }
    },
    [commit],
  )

  // Only the newest handle may be undone. A surface that holds a handle across
  // a later mutation (the contract editor keeps one while it shows "entfernt")
  // would otherwise restore a snapshot taken *before* that mutation and discard
  // it silently. Undo is one level deep, so a superseded handle is refused.
  const undo = useCallback((handle: WorkspaceUndo): boolean => undoWorkspace(handle), [])

  const freezeWhatIf = useCallback((id: string) => {
    updateWorkspaceStore((w) => ({
      ...w,
      whatIfs: w.whatIfs.map((wi) =>
        wi.id === id ? { ...wi, frozenAt: Date.now() } : wi,
      ),
    }))
  }, [])

  const archiveAndRestart = useCallback((): SavedScenario => {
    // Calendar year: the archive label records when the user saved it.
    const { calendarYear: currentYear } = getCurrentYear()
    const archiveName = `Baseline ${currentYear}`
    // Read the live workspace from the store rather than this render's
    // closure, so an archive that follows another mutation in the same tick
    // still sees that mutation's result.
    const currentWorkspace = getWorkspaceSnapshot()
    const projectedAssumptions = singletonViewOfWorkspace(currentWorkspace, {
      bav: defaultAssumptions.bav,
      etf: defaultAssumptions.etf,
      insurance: defaultAssumptions.insurance,
      basisrente: defaultAssumptions.basisrente,
      altersvorsorgedepot: defaultAssumptions.altersvorsorgedepot,
      riester: defaultAssumptions.riester,
    })
    const archived = addArchivedEntry(
      archiveName,
      currentWorkspace.baseline.profile,
      projectedAssumptions,
    )
    updateWorkspaceStore((w) => ({
      ...w,
      whatIfs: [],
    }))
    return archived
  }, [])

  const addInstance = useCallback((productId: MultiInstanceProductId) => {
    updateWorkspaceStore((w) => addInstanceToWorkspace(w, productId))
  }, [])

  const addPopulatedInstance = useCallback(
    (
      productId: MultiInstanceProductId,
      instance: AnyInstance,
      status?: InputStatusMap,
    ): { instanceId: string; undo: WorkspaceUndo } | null => {
      const w = getWorkspaceSnapshot()
      const wsa = w.baseline.assumptions
      const wsKey = INVENTORY_PRODUCT_REGISTRY[productId].wsKey
      const currentArray = (wsa[wsKey] ?? []) as unknown as AnyInstance[]
      const instanceId =
        instance.instanceId && instance.instanceId !== ''
          ? instance.instanceId
          : newInstanceId(productId)
      const labelled = applyDisambiguatingLabel(
        productId,
        { ...instance, instanceId },
        currentArray.length + 1,
      )
      const withStatus: AnyInstance = status
        ? { ...labelled, inputStatus: { ...(labelled.inputStatus ?? {}), ...status } }
        : labelled
      // Never persist an instance the load path would reject: a single invalid
      // instance is dropped on the next load, so writing one silently discards
      // what the user just typed. Callers surface the refusal instead.
      if (!INSTANCE_VALIDATOR_BY_PRODUCT[productId](withStatus)) {
        warnRejectedInstance(productId, instanceId)
        return null
      }
      const updated: WorkspaceAssumptionsV2 = {
        ...wsa,
        [wsKey]: [...currentArray, withStatus],
      }
      const undo = commit('Vertrag hinzugefügt', {
        ...w,
        baseline: { ...w.baseline, assumptions: updated, lastEditedAt: Date.now() },
      }, { kind: 'added', instanceId, label: withStatus.label })
      return { instanceId, undo }
    },
    [commit],
  )

  const updateInstance = useCallback(
    (
      productId: MultiInstanceProductId,
      instanceId: string,
      patch: Partial<AnyInstance>,
      status?: InputStatusMap,
      options?: { recordUndo?: boolean },
    ) => {
      const w = getWorkspaceSnapshot()
      const wsa = w.baseline.assumptions
      const wsKey = INVENTORY_PRODUCT_REGISTRY[productId].wsKey
      const currentArray = (wsa[wsKey] ?? []) as unknown as AnyInstance[]
      if (!currentArray.some((i) => i.instanceId === instanceId)) return false
      const nextArray = currentArray.map((existing) => {
        if (existing.instanceId !== instanceId) return existing
        // `instanceId` is identity, never patchable — a patch that carried a
        // different one would silently orphan every transfer event and pin
        // pointing at this contract.
        const merged = { ...existing, ...patch, instanceId } as AnyInstance
        // Undefined clears the optional contract return in a shallow editor patch.
        if (merged.expectedReturn === undefined) delete merged.expectedReturn
        const updated = status
          ? { ...merged, inputStatus: { ...(existing.inputStatus ?? {}), ...status } }
          : merged
        // A cleared override is not an unknown answer, so its status key goes too.
        if (updated.expectedReturn === undefined && updated.inputStatus?.expectedReturn !== undefined) {
          const inputStatus = { ...updated.inputStatus }
          delete inputStatus.expectedReturn
          return { ...updated, inputStatus }
        }
        // Offer status controls inclusion in the baseline simulation. Keep the
        // quoted contribution and its provenance for comparison/reactivation.
        return updated
      })
      const patched = nextArray.find((i) => i.instanceId === instanceId)
      // Same persisted-schema gate as `addPopulatedInstance`.
      if (!patched || !INSTANCE_VALIDATOR_BY_PRODUCT[productId](patched)) {
        warnRejectedInstance(productId, instanceId)
        return false
      }
      const updated: WorkspaceAssumptionsV2 = { ...wsa, [wsKey]: nextArray }
      const next: Workspace = {
        ...w,
        baseline: { ...w.baseline, assumptions: updated, lastEditedAt: Date.now() },
      }
      if (options?.recordUndo === false) setWorkspaceStore(next)
      else commit('Vertrag geändert', next, { kind: 'updated', instanceId, label: patched.label })
      return true
    },
    [commit],
  )

  const removeInstance = useCallback(
    (productId: MultiInstanceProductId, instanceId: string): WorkspaceUndo =>
      removeContract(productId, instanceId),
    [],
  )

  return {
    workspace,
    storageError,
    baseline: workspace.baseline,
    whatIfs: workspace.whatIfs,
    mode: workspace.mode,
    replaceWorkspace,
    setMode,
    setBaseline,
    patchBaseline,
    addWhatIf,
    updateWhatIf,
    removeWhatIf,
    forkBaseline,
    rebaseWhatIf: rebaseWhatIfCallback,
    tryRebaseWhatIf: tryRebaseWhatIfCallback,
    applyWhatIf: applyWhatIfCallback,
    undo,
    lastUndo,
    freezeWhatIf,
    archiveAndRestart,
    addInstance,
    addPopulatedInstance,
    updateInstance,
    removeInstance,
  }
}
