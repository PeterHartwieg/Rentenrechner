/**
 * Parse what a user typed into a numeric field, accepting German notation.
 *
 * QA-03 (#506): the fields used to be `<input type="number">`. Browsers drop
 * characters they do not expect there, so `50.000,50` reached the app as
 * `50.00050` (EUR 50) and `45,5` as `455`. The fields now read the raw text
 * and parse it here, so a German amount is read as meant or rejected — never
 * silently scaled.
 *
 * Accepted (returns the number):
 *   - plain digits, optional leading sign:            `50000`, `-3`
 *   - comma decimal:                                  `50000,50`, `45,5`
 *   - dot decimal (how the fields display values):    `50000.50`, `45.5`
 *   - dot thousands with comma decimal:               `50.000,50`, `1.000.000`
 *   - comma thousands with dot decimal:               `50,000.50`
 *   - one dot followed by exactly three digits, when `groupingDot` is set:
 *     `50.000` → 50000 (German thousands). Without `groupingDot` it is a
 *     decimal (`1.250` → 1.25), which keeps 3-decimal fields round-tripping.
 *   - spaces / non-breaking spaces as thousands separators: `50 000`
 *
 * Rejected (returns `null`): anything else, e.g. `50,000,00`, `5.0.0`,
 * `50.00,5`, letters, or an empty string.
 */
export function parseNumberInput(
  raw: string,
  options: { groupingDot?: boolean } = {},
): number | null {
  const s = raw.replace(/[\s\u00a0\u202f]/g, '')
  if (s === '') return null
  const match = /^([+-]?)(.*)$/.exec(s)!
  const sign = match[1] === '-' ? -1 : 1
  const body = match[2]
  if (body === '' || /[^\d.,]/.test(body)) return null

  const lastDot = body.lastIndexOf('.')
  const lastComma = body.lastIndexOf(',')
  let intPart: string
  let fracPart = ''
  let group: '.' | ',' | null = null

  if (lastDot !== -1 && lastComma !== -1) {
    // Both present: the later one is the decimal separator.
    const decimal = lastDot > lastComma ? '.' : ','
    group = decimal === '.' ? ',' : '.'
    const at = body.lastIndexOf(decimal)
    intPart = body.slice(0, at)
    fracPart = body.slice(at + 1)
  } else if (lastComma !== -1) {
    if (body.indexOf(',') !== lastComma) return null // `1,000,000` is ambiguous here
    intPart = body.slice(0, lastComma)
    fracPart = body.slice(lastComma + 1)
  } else if (lastDot !== -1) {
    const dots = body.split('.').length - 1
    if (dots > 1) {
      group = '.'
      intPart = body
    } else if (options.groupingDot && /^[1-9]\d{0,2}\.\d{3}$/.test(body)) {
      group = '.'
      intPart = body
    } else {
      intPart = body.slice(0, lastDot)
      fracPart = body.slice(lastDot + 1)
    }
  } else {
    intPart = body
  }

  if (group !== null && intPart.includes(group)) {
    if (!new RegExp(`^\\d{1,3}(\\${group}\\d{3})+$`).test(intPart)) return null
    intPart = intPart.split(group).join('')
  }
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracPart)) return null
  if (intPart === '' && fracPart === '') return null

  const value = Number(`${intPart === '' ? '0' : intPart}.${fracPart === '' ? '0' : fracPart}`)
  return Number.isFinite(value) ? sign * value : null
}

/** Shown under a field whose text cannot be read as a number. */
export const NUMBER_INPUT_FORMAT_MESSAGE =
  'Bitte gib eine Zahl ein, z. B. 50000 oder 50.000,50.'
