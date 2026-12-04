/**
 * The one place that may fall back to a scenario by array position.
 *
 * `defaultAssumptions.returnScenarios` is ordered
 * `[konservativ, basis, optimistisch]`, so `returnScenarios[0]` is the 3 %
 * scenario, not basis. Every caller that wants "the selected scenario, else
 * basis, else whatever exists" goes through `pickReturnScenario`; the
 * `no-restricted-syntax` rule in `eslint.config.js` rejects positional
 * indexing anywhere else.
 */
export function pickReturnScenario<T extends { readonly id: string }>(
  scenarios: ReadonlyArray<T>,
  preferredId?: string,
): T | undefined {
  return (
    (preferredId === undefined ? undefined : scenarios.find((s) => s.id === preferredId)) ??
    scenarios.find((s) => s.id === 'basis') ??
    // eslint-disable-next-line no-restricted-syntax -- sanctioned last-resort fallback
    scenarios[0]
  )
}
