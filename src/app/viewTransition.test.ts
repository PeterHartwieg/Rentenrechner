// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { scrollToElement, withViewTransition } from './viewTransition'

const reduced = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }))
const start = vi.fn()

afterEach(() => {
  vi.unstubAllGlobals()
  start.mockReset()
  Reflect.deleteProperty(document, 'startViewTransition')
  document.body.innerHTML = ''
})

function supportTransitions() {
  let finish = () => {}
  start.mockImplementation((update: () => void) => {
    update()
    return { ready: Promise.reject(new Error('skipped')), finished: new Promise<void>((resolve) => { finish = resolve }) }
  })
  Object.assign(document, { startViewTransition: start })
  return () => finish()
}

describe('withViewTransition', () => {
  it('applies the change directly where the browser cannot animate it', () => {
    const update = vi.fn()
    withViewTransition(update)
    expect(update).toHaveBeenCalledOnce()
  })

  it('does not animate for people who asked for less motion', () => {
    supportTransitions()
    reduced(true)
    const update = vi.fn()
    withViewTransition(update)
    expect(update).toHaveBeenCalledOnce()
    expect(start).not.toHaveBeenCalled()
  })

  it('names the moving parts during the change only', async () => {
    const finish = supportTransitions()
    reduced(false)
    document.body.innerHTML = '<ul><li data-motion="a"></li></ul>'
    withViewTransition(() => document.querySelector('ul')!.insertAdjacentHTML('beforeend', '<li data-motion="b"></li>'))
    const names = () => Array.from(document.querySelectorAll<HTMLElement>('li'), (li) => li.style.viewTransitionName ?? '')
    expect(names()).toEqual(['part-a', 'part-b'])
    finish()
    await vi.waitFor(() => expect(names()).toEqual(['', '']))
  })
})

describe('scrollToElement', () => {
  it.each([[true, 'auto'], [false, 'smooth']] as const)('with reduced motion %s it scrolls %s', (matches, behavior) => {
    reduced(matches)
    const element = document.createElement('div')
    element.scrollIntoView = vi.fn()
    scrollToElement(element)
    expect(element.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior })
    expect(() => scrollToElement(null)).not.toThrow()
  })
})
