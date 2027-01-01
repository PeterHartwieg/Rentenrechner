// @vitest-environment jsdom
import { Suspense } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { lazyPage } from './lazyPage'

const Hello = ({ name }: { name: string }) => <p>Hallo {name}</p>

beforeEach(() => sessionStorage.clear())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('lazyPage', () => {
  it('shows the loading state until the code is there', async () => {
    let resolve: (component: typeof Hello) => void = () => {}
    const Page = lazyPage(() => new Promise<typeof Hello>((done) => { resolve = done }))
    render(<Suspense fallback="lädt"><Page name="Welt" /></Suspense>)
    expect(screen.getByText('lädt')).toBeInTheDocument()
    await act(async () => resolve(Hello))
    expect(screen.getByText('Hallo Welt')).toBeInTheDocument()
  })

  it('renders a preloaded page at once and fetches it only once', async () => {
    const load = vi.fn(async () => Hello)
    const Page = lazyPage(load)
    await Page.preload()
    await Page.preload()
    render(<Suspense fallback="lädt"><Page name="Welt" /></Suspense>)
    expect(screen.getByText('Hallo Welt')).toBeInTheDocument()
    expect(load).toHaveBeenCalledOnce()
  })

  it('tries again after a failed preload', async () => {
    const load = vi.fn<() => Promise<typeof Hello>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(Hello)
    const Page = lazyPage(load)
    await expect(Page.preload()).rejects.toThrow('offline')
    await expect(Page.preload()).resolves.toBe(Hello)
  })
})
