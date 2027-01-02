import { germanDate } from '../utils/format'

/**
 * Date of the last check of the site's own values and copy, shown as
 * "Stand 01.01.2027". In the yearly update, bump it together with the registry
 * `dateModified` fields. Between updates a single page may carry a later
 * `dateModified` (e.g. an AV-Depot sync); that is not a new site-wide check.
 * Dates on which a source or provider was checked are separate and stay as they are.
 */
export const SITE_STAND_ISO = '2027-01-01'
export const SITE_STAND = germanDate(SITE_STAND_ISO)
