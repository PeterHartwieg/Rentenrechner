import { useMemo } from 'react'
import './anbieter.css'
import { parseAnbieterTable } from './anbieterTable'
import { germanDate } from './bzstKennzahlen'
import { parseKindervertraege } from './kindervertraege'

interface Props {
  /** `kindervertraege.json` */
  readonly data: unknown
  /** The provider table object; supplies the provider names. */
  readonly table: unknown
}

/** Provider statements on children's contracts: static, A–Z, no controls. */
export function KindervertragListe({ data, table }: Props) {
  const rows = useMemo(() => parseKindervertraege(data, parseAnbieterTable(table)), [data, table])
  return (
    <dl className="avd-punkte avd-kinder">
      {rows.map((row) => (
        <div key={row.slug}>
          <dt>
            {row.anbieter}{' '}
            <span className="avd-kinder-start">Start: {row.start ?? 'kein Termin genannt'}</span>
          </dt>
          <dd>
            {row.angabe}{' '}
            <span className="avd-notiz">
              <a
                href={row.source_url}
                rel="nofollow noopener"
                aria-label={`Quelle zu Kinderverträgen bei ${row.anbieter} (externe Seite)`}
              >
                Quelle
              </a>
              , Stand {germanDate(row.stand)}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  )
}
