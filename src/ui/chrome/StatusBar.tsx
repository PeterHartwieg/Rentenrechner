import { SITE_STAND } from '../../content/siteStand'

/**
 * Project line at the very bottom of every page: site, project status, Stand
 * of the values. It used to be a black ribbon above the header, where it pushed the
 * page down without telling a reader anything they need first.
 *
 * PolyForm Noncommercial is source-available, not an OSI open-source licence.
 * Keep the public label precise and avoid implying recognised charitable
 * status unless the project actually obtains it.
 */
export function StatusBar() {
  return (
    <p className="rw-status-bar">
      <span>rentenwiki.de</span>
      <span>Unabhängiges Projekt</span>
      <span>Quellcode offen</span>
      <span>Stand {SITE_STAND}</span>
    </p>
  )
}
