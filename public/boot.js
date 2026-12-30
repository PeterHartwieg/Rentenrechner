// Runs before the first paint. On the homepage it tells the stylesheet whether
// this browser already holds a plan, so the prerendered homepage is not shown
// for a moment to someone who is about to see their result. It reads the
// calculator's own storage keys (src/storageKeys.ts, pinned by
// src/app/boot.test.ts), stores nothing and sends nothing.
(function () {
  try {
    if (location.pathname !== '/') return
    var query = new URLSearchParams(location.search)
    if (query.get('view') === 'landing') return
    if (query.has('s') || localStorage.getItem('rentenrechner-state-v2') || localStorage.getItem('rentenrechner-state-v1')) {
      var root = document.documentElement
      root.dataset.boot = 'plan'
      // Should the calculator not load at all, the page itself is still useful.
      setTimeout(function () { delete root.dataset.boot }, 10000)
    }
  } catch {
    // Storage is blocked: the homepage shows, as for a first visit.
  }
})()
