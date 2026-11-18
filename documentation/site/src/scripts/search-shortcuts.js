/** Use the native search dialog so Escape, focus trapping and restoration agree. */
export function initSearchShortcuts() {
  window.addEventListener('keydown', (event) => {
    if (
      event.key !== '/' ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.defaultPrevented
    )
      return;
    const target = event.composedPath()[0];
    if (
      target instanceof Element &&
      target.closest(
        'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
      )
    )
      return;
    if (document.querySelector('site-search dialog[open]')) return;
    const button = document.querySelector('site-search > button');
    if (button) {
      event.preventDefault();
      button.click();
    }
  });
}
