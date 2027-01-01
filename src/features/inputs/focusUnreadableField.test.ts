// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { focusUnreadableField } from './focusUnreadableField'

afterEach(() => { document.body.innerHTML = '' })

it('opens every fold around the unreadable field before focusing it (#531)', () => {
  document.body.innerHTML = `
    <div class="angaben-main">
      <details id="outer"><summary>Annahmen</summary>
        <details id="inner"><summary>Mehr</summary><input data-number-unreadable aria-label="Inflation" /></details>
      </details>
      <button>Ergebnis anzeigen</button>
    </div>`
  expect(focusUnreadableField(document.querySelector('button')!)).toBe(true)
  expect(document.querySelector<HTMLDetailsElement>('#outer')!.open).toBe(true)
  expect(document.querySelector<HTMLDetailsElement>('#inner')!.open).toBe(true)
  expect(document.activeElement).toBe(document.querySelector('input'))
})

it('lets the caller go on when every field is readable', () => {
  document.body.innerHTML = '<div class="angaben-main"><input /><button>Weiter</button></div>'
  expect(focusUnreadableField(document.querySelector('button')!)).toBe(false)
})
