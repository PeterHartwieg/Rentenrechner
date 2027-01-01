import { describe, expect, it } from 'vitest'
import { rehypeArticleTables } from './rehypeArticleTables'

const text = (value: string) => ({ type: 'text', value })
const el = (tagName: string, ...children: object[]) => ({ type: 'element', tagName, children })
const table = (...headers: string[]) =>
  el('table', el('thead', el('tr', ...headers.map((h) => el('th', ...(h ? [text(h)] : []))))))

function run(...children: object[]) {
  // The step edits the tree in place, like every rehype plugin.
  const tree = { type: 'root', children } as { type: string; children: never[] }
  rehypeArticleTables()(tree)
  return tree.children as unknown as {
    tagName: string
    properties: Record<string, unknown>
    children: { tagName: string }[]
  }[]
}

describe('rehypeArticleTables', () => {
  it('wraps a table in a focusable region named after the heading above it', () => {
    const [, wrapper] = run(el('h2', text('Kosten im '), el('em', text('Vergleich'))), table('Produkt'))
    expect(wrapper.tagName).toBe('div')
    expect(wrapper.properties).toMatchObject({
      className: ['article-table-scroll'],
      role: 'region',
      tabIndex: 0,
      ariaLabel: 'Tabelle: Kosten im Vergleich',
    })
    expect(wrapper.children[0].tagName).toBe('table')
  })

  it('gives two tables under one heading different names', () => {
    const [, first, second] = run(el('h2', text('Kosten')), table('A'), table('B'))
    expect(first.properties.ariaLabel).toBe('Tabelle: Kosten')
    expect(second.properties.ariaLabel).toBe('Tabelle: Kosten (2)')
  })

  it('turns only empty header cells into data cells', () => {
    const [wrapper] = run(table('', 'ETF'))
    expect(JSON.stringify(wrapper)).toContain('"tagName":"td"')
    expect(JSON.stringify(wrapper).match(/"tagName":"th"/g)).toHaveLength(1)
  })
})
