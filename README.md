# RentenWiki.de

Interactive German retirement comparison tool evaluating:

- private ETF investing
- betriebliche Altersversorgung (bAV)
- private fund/ETF insurance (Schicht 3)
- Basisrente / Rürup (Schicht 1)
- Altersvorsorgedepot / AVD (Schicht 2, Reform 2026)
- Riester Altvertrag (Schicht 2)
- gesetzliche Rente (GRV baseline)

Live at [rentenwiki.de](https://rentenwiki.de). Local-first React/Vite app — runs entirely in the browser; no telemetry, no accounts. The calculator is frontend-only (localStorage + share-URLs). The QA feedback Worker (`qa.rentenwiki.de`) is the first sanctioned backend exception (ADR-0001, opt-in, QA mode only). Compares products by monthly net burden, projected retirement capital, and estimated monthly net retirement income using official 2026 German tax and social-security values.

## Important Limitation

**Modellrechnung — keine Anlage-, Steuer- oder Rechtsberatung.**

This app produces illustrations, not advice. All calculations use German statutory values for the year 2026 (tax tariffs, social-security contributions, Rentenwert; sources: BMF, Deutsche Rentenversicherung, GKV-Spitzenverband). Results are estimates under your assumptions — returns, inflation, life expectancy, and future legislative changes are unknown. Do not rely on the output for investment, tax, or legal decisions; consult an independent advisor before signing a contract.

The model is intentionally transparent but not complete. Some German tax, social-security, and retirement-phase rules are simplified. See `BACKLOG.md` for details.

## License

Source-available under [PolyForm Noncommercial 1.0.0](LICENSE.md). Personal, research, and internal-evaluation use is free.

**Commercial use requires a separate paid license.** Insurance brokers, investment advisors, employers, and any other commercial use must contact `peter@hartwieg.com` — see [COMMERCIAL_LICENSE.md](COMMERCIAL_LICENSE.md).

## Support development

[RentenWiki.de unterstützen](https://rentenwiki.de/#unterstuetzen)

Alle Unterstützungsbeiträge fließen nach Abzug der Zahlungsgebühren zurück in die Weiterentwicklung von RentenWiki.de. Deine Unterstützung ist freiwillig. Die öffentliche Nutzung bleibt kostenlos.

All contributions, after payment processing fees, go back into developing RentenWiki.de. Support does not grant a commercial license.

## Development

```bash
npm install
npm run dev         # local dev server
npm run verify:focused # PR checks against origin/main (-- --base <sha> supported)
npm run verify      # full checks before deploy / broad or high-risk changes
npm test            # unit tests only
```

## CI

Every PR runs the required `verify` check with `npm run verify:focused`: changed
code lint, `tsc -b`, related Vitest tests and changed tests. Route coverage,
worker checks and build/dist checks run only for their relevant inputs;
Workers Builds supplies the preview build. Documentation-only diffs skip checks
after installation and the blocking production dependency audit.

Changes to package manifests/locks, tsconfig, Vite/Vitest/ESLint config, test setup,
`src/test/**`, `src/rules/**`, `src/domain/**`, `.github/workflows/**`, or >40 files
automatically run full verification and explain why in the job summary. Use the
`full-ci` label for other broad/high-risk PRs and explain the choice in the PR body.
PR dispatch offers `suite: focused|full`, defaulting to full.

Main gets full verification and both dependency audits on every push (the
pre-deploy full run), at 11:17 / 23:17 UTC, and by manual dispatch on main.
Schedules skip a SHA that this workflow already verified successfully. The
weekly property/mutation sweep also skips unchanged main. Scenario reports are
artifacts of main full runs; push artifact generation is limited to scenario
inputs. Main full failures open/update an assigned `ci-red` issue; the next green
full run comments and closes it. PR tokens remain read-only. Production deploys
are gated on full verification: the Workers Builds production trigger runs
`npm run verify` before `npx wrangler deploy`, so a failing main commit is not
deployed. Branch preview builds keep the cheaper `npm run build`.

## Project Documents

| Doc | Purpose |
|-----|---------|
| `AGENTS.md` (imported by `CLAUDE.md`) | Short guide for AI coding agents: judgment rules the lints and tests cannot check. |
| `docs/model-decisions.md` | Model decisions with legal sources and reproduction numbers |
| `docs/design-decisions.md` | Product and UI decisions from the simplification redesign |
| `docs/agent-text-audit/REPORT.md` | Agent-text audit and ablation (#510) |
| `docs/context/products.md` | Product routing table: simulator, validator, types, tests, UI input per product |
| `docs/context/rules-and-tax.md` | Legal area → engine file mapping |
| `docs/context/ui.md` | UI section → component and CSS mapping (incl. legal pages, reusable input sections, provenance primitives) |
| `docs/golden-coverage-audit.md` | What every external oracle pins; the standing safety net for math-touching changes |
| `docs/portfolio-schema-design.md` | Binding design for the singleton-to-instance migration (`schemaVersion: 1 → 2`); historical reference + invariants |
| `DESIGN.md` | Design vision, architecture, product assumptions |
| `BACKLOG.md` | Prioritized accuracy and product backlog |
| `LICENSE.md` | PolyForm Noncommercial 1.0.0 (free use scope) |
| `COMMERCIAL_LICENSE.md` | Paid commercial license terms (brokers / advisors / employers) |
| `LEGAL_REVIEW.md` | Source links and legal interpretation notes |
| `BAV_RESEARCH.md` | bAV-specific research |
| `PRIVATE_RENTENVERSICHERUNG_RESEARCH.md` | Private insurance research |
| `ALTERSVORSORGEDEPOT_2027_RESEARCH.md` | AVD Reform 2026 research |

## Source Structure

```
src/
  rules/          de2026.ts, legalConstants.ts, index.ts
  domain/         index.ts, profile.ts, results.ts, fees.ts, rules.ts, salary.ts, retirementTax.ts
  domain/products/ bav.ts, etf.ts, insurance.ts, basisrente.ts, altersvorsorgedepot.ts, riester.ts, grv.ts
  data/           defaultScenario.ts, presets.ts, scenarioLibrary.ts
  content/        terms.ts, productFocus.ts, triggers.ts
  engine/         tax.ts, salary.ts, salaryPhaseFunding.ts, retirementTax.ts, retirementPayout.ts,
                  fees.ts, grv.ts, basisrente.ts, altersvorsorgedepot.ts, riester.ts, bavWarnings.ts,
                  simulationContext.ts, buildResult.ts, simulate.ts, productManifest.ts
  engine/products/ etf.ts/.validation.ts/.test.ts, bav, insurance, basisrente, altersvorsorgedepot, riester
  app/            useCalculatorState.ts, useSimulationResult.ts, useWorkspaceUiState.ts,
                  useDerivedViews.ts, simulationSelectors.ts, useSimulationViewModel.ts (facade),
                  productPresentation.ts, useRoute.ts
  features/       inputs/ (+ productUiRegistry.tsx, + sections/), results/ (+ provenance.tsx), cashflows/, assumptions/, legal/, workspace/, guidance/
  ui/             NumberField.tsx, ResultMetric.tsx, BavWaterfall.tsx, InfoTip.tsx, formatting.ts, helpers.ts
  utils/          scenarioSchema.ts, urlShare.ts, csvExport.ts, format.ts
  test/           factories.ts, externalGoldenFixtures.ts
  storage.ts, App.tsx, App.css, index.css
public/
  _redirects                # Netlify SPA fallback (Workers uses asset binding + not_found_handling)
vercel.json                 # Vercel SPA fallback
LICENSE.md, COMMERCIAL_LICENSE.md
```
