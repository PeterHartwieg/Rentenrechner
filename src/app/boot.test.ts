// @vitest-environment jsdom
//
// `public/boot.js` runs before the app and cannot import anything, so it repeats
// two storage keys and the "is there a plan" question. This keeps it in step.
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEY_V1, STORAGE_KEY_V2 } from '../storageKeys'

const source = readFileSync('public/boot.js', 'utf8')
const boot = () => { new Function(source)(); return document.documentElement.dataset.boot }

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); window.history.replaceState(null, '', '/') })
afterEach(() => { vi.useRealTimers(); delete document.documentElement.dataset.boot; vi.restoreAllMocks() })

describe('public/boot.js', () => {
  it('leaves the homepage alone on a first visit', () => {
    expect(boot()).toBeUndefined()
  })

  it.each([STORAGE_KEY_V1, STORAGE_KEY_V2])('shows the outline of the result for a plan saved under %s', (key) => {
    localStorage.setItem(key, '{}')
    expect(boot()).toBe('plan')
  })

  it('does the same for a shared link', () => {
    window.history.replaceState(null, '', '/?s=abc')
    expect(boot()).toBe('plan')
  })

  it.each(['/methode/', '/vergleich/', '/?view=landing'])('does nothing on %s', (path) => {
    localStorage.setItem(STORAGE_KEY_V2, '{}')
    window.history.replaceState(null, '', path)
    expect(boot()).toBeUndefined()
  })

  it('brings the page back when the app never starts', () => {
    localStorage.setItem(STORAGE_KEY_V2, '{}')
    boot()
    vi.advanceTimersByTime(10_000)
    expect(document.documentElement.dataset.boot).toBeUndefined()
  })

  it('survives blocked storage, writes nothing and sends nothing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    expect(boot()).toBeUndefined()
    expect(source).not.toMatch(/setItem|cookie|fetch|sendBeacon|XMLHttpRequest|Image/)
  })
})
