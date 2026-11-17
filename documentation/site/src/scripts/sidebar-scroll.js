/** Native Starlight handles desktop state. Restore a reopened mobile menu too. */
export function initMobileSidebarScroll() {
  const pane = document.getElementById('starlight__sidebar');
  const hash = pane?.querySelector('sl-sidebar-state-persist')?.dataset.hash;
  if (!pane || !hash) return;
  const key = 'cytoscape-docs-mobile-sidebar';
  const mobile = () => matchMedia('(max-width: 49.999em)').matches;
  const save = () => {
    if (!mobile() || !pane.matches(':popover-open')) return;
    try { sessionStorage.setItem(key, JSON.stringify({ hash, scroll: pane.scrollTop })); } catch { /* Navigation still works when storage is unavailable. */ }
  };
  pane.addEventListener('scroll', save, { passive: true });
  pane.addEventListener('beforetoggle', event => { if (event.newState === 'closed') save(); });
  pane.addEventListener('toggle', event => {
    if (!mobile() || event.newState !== 'open') return;
    try {
      const state = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (state?.hash === hash && Number.isFinite(state.scroll)) pane.scrollTop = Math.max(0, state.scroll);
    } catch { /* A missing or malformed state leaves the native menu alone. */ }
  });
}
