/**
 * Rehype step for the public MDX articles. Wraps every Markdown table in a
 * keyboard-focusable scroll region, so a wide table scrolls on its own instead
 * of squeezing or overflowing the page. The region is named after the heading
 * above it, because several regions on one page need different names.
 *
 * An empty `| |` header cell becomes a `<td>`: a header without text announces
 * nothing.
 */
interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

function textOf(node: HastNode): string {
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(textOf).join('')
}

function demoteEmptyHeaders(node: HastNode): void {
  if (node.tagName === 'th' && !(node.children ?? []).some((c) => c.type !== 'text' || c.value?.trim())) {
    node.tagName = 'td'
  }
  node.children?.forEach(demoteEmptyHeaders)
}

export function rehypeArticleTables() {
  return (tree: HastNode): void => {
    let heading = ''
    const used = new Map<string, number>()

    const visit = (parent: HastNode): void => {
      parent.children = parent.children?.map((node) => {
        if (/^h[1-6]$/.test(node.tagName ?? '')) heading = textOf(node).trim()
        if (node.tagName !== 'table') {
          visit(node)
          return node
        }
        demoteEmptyHeaders(node)
        const base = heading ? `Tabelle: ${heading}` : 'Tabelle'
        const count = (used.get(base) ?? 0) + 1
        used.set(base, count)
        return {
          type: 'element',
          tagName: 'div',
          properties: {
            className: ['article-table-scroll'],
            role: 'region',
            ariaLabel: count > 1 ? `${base} (${count})` : base,
            tabIndex: 0,
          },
          children: [node],
        }
      })
    }
    visit(tree)
  }
}
