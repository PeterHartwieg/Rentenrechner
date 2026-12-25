/**
 * Project line at the very bottom of every page: site, project status, build
 * date. It used to be a black ribbon above the header, where it pushed the
 * page down without telling a reader anything they need first.
 *
 * Build date is injected by Vite (see vite.config.ts `define`) so the
 * prerendered HTML and the hydrated bundle agree on the same UTC date.
 *
 * PolyForm Noncommercial is source-available, not an OSI open-source licence.
 * Keep the public label precise and avoid implying recognised charitable
 * status unless the project actually obtains it.
 */
declare const __RW_BUILD_DATE__: string

const BUILD_DATE = __RW_BUILD_DATE__

export function StatusBar() {
  return (
    <p className="rw-status-bar">
      <span>rentenwiki.de</span>
      <span>Unabhängiges Projekt</span>
      <span>Quellcode offen</span>
      <span>Stand {BUILD_DATE}</span>
    </p>
  )
}
