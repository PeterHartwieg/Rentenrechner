// ---------------------------------------------------------------------------
// bzstKennzahlen.ts — the few figures from the BZSt certificate list that both
// AV-Depot pages quote. The law page needs only these, so they live apart from
// `anbieterStats.ts`, which pulls in the whole provider table and snapshot.
//
// `bzstKennzahlen.json` is written by `scripts/avd-bzst.mjs apply`;
// `anbieterStats.test.ts` checks it against the snapshot.
// ---------------------------------------------------------------------------

import kennzahlen from './bzstKennzahlen.json'

export function germanDate(iso: string): string {
  return iso.split('-').reverse().join('.')
}

const { zertifikate, vorRegelstart } = kennzahlen
const early = vorRegelstart[0]

export const BZST_LIST_DATE = germanDate(kennzahlen.listeVom)
export const BZST_CERTIFICATES = zertifikate

/** Certificates effective from the start of the new rules on. */
export const BZST_EFFECTIVE_2027 = zertifikate - vorRegelstart.length

/** Worded for the single early certificate; `anbieterStats.test.ts` fails if that changes. */
export const BZST_EFFECTIVE_SPLIT =
  `davon ${BZST_EFFECTIVE_2027} ab dem ${germanDate(kennzahlen.regelstart)} und eines ` +
  `(Upvest, ${early?.nr}) bereits seit dem ${germanDate(early?.wirksamAb ?? '')} wirksam`
