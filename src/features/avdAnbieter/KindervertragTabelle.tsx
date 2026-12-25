import { useMemo } from 'react'
import './AnbieterTabelle.css'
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
export function KindervertragTabelle({ data, table }: Props) {
  const rows = useMemo(() => parseKindervertraege(data, parseAnbieterTable(table)), [data, table])
  return (
    <div
      className="article-table-scroll kindervertraege"
      role="region"
      aria-label="Angaben der Anbieter zu Kinderverträgen, horizontal scrollbar"
      tabIndex={0}
    >
      <table>
        <thead>
          <tr>
            <th scope="col">Anbieter</th>
            <th scope="col">Start laut Anbieter</th>
            <th scope="col">Angabe des Anbieters</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.slug}>
              <th scope="row">{row.anbieter}</th>
              <td>{row.start ?? 'kein Termin genannt'}</td>
              <td>
                {row.angabe}
                <span className="kindervertraege-quelle">
                  <a
                    href={row.source_url}
                    rel="nofollow noopener"
                    aria-label={`Quelle zu Kinderverträgen bei ${row.anbieter} (externe Seite)`}
                  >
                    Quelle
                  </a>
                  , Stand {germanDate(row.stand)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
