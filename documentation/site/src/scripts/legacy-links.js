export function initLegacyLinks() {
  const data = document.getElementById('legacy-hash-map');

  if (data && window.location.hash.length > 1) {
    let fragment = window.location.hash.slice(1);

    try {
      fragment = decodeURIComponent(fragment);
    } catch {
      // A malformed fragment is still a valid literal lookup key.
    }

    const targets = JSON.parse(data.textContent || '{}');
    const target = Object.hasOwn(targets, fragment) ? targets[fragment] : null;

    if (typeof target === 'string' && /^\/(docs|v3)\/#/.test(target)) {
      window.location.replace(target);
    }
  }
}

/** Forward old long-guide fragments to their current category pages. */
export function initGuideLinks() {
  const data = document.getElementById('guide-legacy-targets');
  if (!data) return;
  const targets = JSON.parse(data.textContent || '{}');
  function forward() {
    let hash = window.location.hash.slice(1);
    try {
      hash = decodeURIComponent(hash);
    } catch {
      /* Keep literal malformed hashes. */
    }
    const target = Object.hasOwn(targets, hash) ? targets[hash] : null;
    if (typeof target === 'string' && target.startsWith('/docs/'))
      window.location.replace(target);
  }
  forward();
  window.addEventListener('hashchange', forward);
}
