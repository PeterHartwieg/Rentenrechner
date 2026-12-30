import './loading.css'

/**
 * The outline of a page while its code or data is on the way: a heading, one
 * large figure and two blocks. It keeps the frame and the page height, so
 * nothing jumps when the content arrives.
 */
export function PageSkeleton() {
  return (
    <div className="rw-skeleton" role="status">
      <span className="rw-skeleton__label">Seite wird geladen</span>
      <i className="rw-skeleton__bar rw-skeleton__bar--title" />
      <i className="rw-skeleton__bar rw-skeleton__bar--figure" />
      <i className="rw-skeleton__bar rw-skeleton__bar--block" />
      <i className="rw-skeleton__bar rw-skeleton__bar--block" />
    </div>
  )
}

/** A thin line at the top while the next page loads and the current one stays. */
export function NavigationProgress({ active }: { active: boolean }) {
  return <div className="rw-progress" data-active={active ? '' : undefined} aria-hidden="true" />
}
