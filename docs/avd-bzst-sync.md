# AV-Depot provider table: BZSt sync

The provider table (`src/features/publicPages/altersvorsorgedepot-anbieter.table.json`)
shows which certificates the BZSt has issued to each provider. The committed
snapshot `src/features/avdAnbieter/bzstZertifikate.json` holds every active
certificate from the 2027 generation. `anbieterStats.test.ts` fails if table and
snapshot disagree.

## Update

1. Download the CSV ("Liste aller erteilten Zertifikate") from the
   [BZSt page](https://www.bzst.de/DE/Unternehmen/RenteVorsorge/ZertifizierungAltersvorsorgeprodukte/ListeZertifikate/listezertifikate_node.html).
   Keep it outside the repository. Its `Last-Modified` header is the list date.
2. `node scripts/avd-bzst.mjs check <liste.csv>` lists new, vanished, duplicate
   and renamed certificates. Exit code 1 means something needs a decision.
3. Assign new certificates by hand:
   - add the number to `zertifikat_nr` of the matching row, or
   - add a new row, or
   - add the number to `ausgenommen` in the snapshot (Bauspar products only).

   Match by holder, by a brand in the product name, or by product names or
   certificate numbers on the provider's own page. Say in `zertifizierung_hinweis`
   when the holder is a partner bank. If the evidence is not clear, leave the
   certificate with its holder; use `unklar` for a possible but unproven link.
4. `node scripts/avd-bzst.mjs apply <liste.csv> --list-date YYYY-MM-DD --checked YYYY-MM-DD`
   refreshes product names, holders, status texts and dates.
5. Update by hand: the table's `stand`, the changelog in
   `altersvorsorgedepot-anbieter.body.mdx`, the literals in
   `src/content/avdDraftPageCopy.ts` and the two `.faq.json` files (tests name the
   expected numbers), and `dateModified` in `src/seo/publicRouteRegistry.ts`.
   Counts in the page text update themselves via `anbieterStats.ts`.

## Counts

The two counts in `zertifizierungQuelle` overlap but neither contains the other:

- `zertifikateWirksam2027` counts every certificate effective on or after
  01.01.2027, including Basisrenten and certificates given up again.
- `davonAltersvorsorgevertraegeOhneVerzicht` counts active certificates for
  Altersvorsorgeverträge from the 2027 generation (effective from 01.10.2026 on).

List of 23.12.2026: 265 = 261 active + 2 Basisrenten + 2 given up (Allianz 006639
and 006641). 262 = the same 261 + Upvest 006843, effective since 10.12.2026.
The page text names that one early certificate (`BZST_EFFECTIVE_SPLIT` in
`anbieterStats.ts`); a test fails if a later list has none or more than one.

The script never changes costs, links or provider status. `/go/` redirects in
`public/_redirects` only change when a row gains or loses its `url`.

A row's `stand` is the date its costs and minimums were last read on the
provider's page. A BZSt sync alone does not change it.
