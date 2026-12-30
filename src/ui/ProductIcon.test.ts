import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GRV_COLOR } from '../app/productPresentation'
import { PRODUCT_REGISTRY } from '../engine/productRegistry'

const tokens = readFileSync('src/ui/tokens.css', 'utf8')
const token = (name: string) => tokens.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`))?.[1]
const COLORS: ReadonlyArray<readonly [string, string]> = [
  ['grv', GRV_COLOR], ...PRODUCT_REGISTRY.map(({ metadata }) => [metadata.id, metadata.color] as const),
]

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('product colours', () => {
  it.each(COLORS)('%s has one colour: the stylesheet token equals the registry', (id, color) => {
    expect(token(`--rw-product-${id}`)).toBe(color)
  })

  it.each(COLORS)('%s keeps 3:1 against white, for bars, lines and the white symbol', (_, color) => {
    expect(1.05 / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(3)
  })

  it('gives every type a colour of its own', () => {
    expect(new Set(COLORS.map(([, color]) => color)).size).toBe(COLORS.length)
  })
})
