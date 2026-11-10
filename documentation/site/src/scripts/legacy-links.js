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
