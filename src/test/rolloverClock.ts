/**
 * Setup file for the rollover rehearsal (`vitest.rollover.config.ts`): moves
 * the wall clock to `ROLLOVER_DATE` and lets it tick from there. Only `Date`
 * changes, so timers, `userEvent` and `waitFor` behave normally, and a test's
 * own `vi.useFakeTimers()` / `vi.useRealTimers()` nests on top as usual.
 */
import { activeRules } from '../rules/active'

const expectedYear = process.env.ROLLOVER_RULES
if (expectedYear && activeRules.year !== Number(expectedYear)) {
  throw new Error(`Rollover rehearsal is not active: rules are ${activeRules.year}, expected ${expectedYear}.`)
}

const target = process.env.ROLLOVER_DATE
if (target) {
  const RealDate = Date
  const offset = new RealDate(target).getTime() - RealDate.now()
  if (!Number.isFinite(offset)) throw new Error(`Invalid ROLLOVER_DATE: ${target}`)
  globalThis.Date = new Proxy(RealDate, {
    construct: (ctor, args, newTarget) =>
      Reflect.construct(ctor, args.length ? args : [ctor.now() + offset], newTarget),
    apply: (ctor) => new ctor(ctor.now() + offset).toString(),
    get: (ctor, key, receiver) =>
      key === 'now' ? () => ctor.now() + offset : Reflect.get(ctor, key, receiver),
  })
}
