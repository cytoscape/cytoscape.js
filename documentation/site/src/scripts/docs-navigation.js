export function initDocsNavigation() {
  const sidebar = document.getElementById('docs-sidebar');
  const toggle = document.querySelector('.docs-menu-toggle');
  const filter = document.getElementById('docs-filter');

  if (sidebar && toggle && filter) {
    document.documentElement.dataset.docsEnhanced = 'true';

    const links = [...sidebar.querySelectorAll('[data-docs-link]')];
    const entries = [...sidebar.querySelectorAll('[data-nav-entry]')];
    const groups = [...sidebar.querySelectorAll('[data-nav-group]')];
    const status = sidebar.querySelector('.filter-status');
    const empty = sidebar.querySelector('.filter-empty');
    const mobile = window.matchMedia('(max-width: 900px)');

    function setOpen(open, restoreFocus = false) {
      sidebar.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));

      if (restoreFocus) {
        toggle.focus();
      }
    }

    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      setOpen(open);

      if (open) {
        filter.focus();
      }
    });

    sidebar.addEventListener('click', (event) => {
      const link = event.target.closest('[data-docs-link]');

      if (link) {
        if (mobile.matches) {
          setOpen(false);
        }
        const target = document.getElementById(link.hash.slice(1));

        if (target) {
          target.setAttribute('tabindex', '-1');
          target.focus({ preventScroll: true });
        }
      }
    });

    filter.addEventListener('input', () => {
      const query = filter.value.trim().toLocaleLowerCase();
      let count = 0;

      for (const entry of entries) {
        const matches =
          !query || entry.textContent.toLocaleLowerCase().includes(query);
        entry.hidden = !matches;
        count += Number(matches);
      }

      for (const group of groups) {
        group.hidden = !group.querySelector('[data-nav-entry]:not([hidden])');
      }

      empty.hidden = count > 0;
      status.textContent = query
        ? `${count} matching ${count === 1 ? 'section or member' : 'sections and members'}.`
        : '';
    });

    document.addEventListener('keydown', (event) => {
      const editing =
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName));

      if (
        event.key === '/' &&
        !editing &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        event.preventDefault();

        if (mobile.matches) {
          setOpen(true);
        }

        filter.focus();
      }

      if (event.key === 'Escape') {
        if (filter.value && event.target === filter) {
          filter.value = '';
          filter.dispatchEvent(new Event('input'));
        } else if (mobile.matches && sidebar.classList.contains('is-open')) {
          setOpen(false, true);
        }
      }
    });

    function markCurrent(id) {
      for (const link of links) {
        if (link.hash.slice(1) === id) {
          link.setAttribute('aria-current', 'location');
        } else {
          link.removeAttribute('aria-current');
        }
      }
    }

    function markHash() {
      let hash = window.location.hash.slice(1);

      try {
        hash = decodeURIComponent(hash);
      } catch {
        // Match malformed fragments literally.
      }

      if (hash) {
        markCurrent(hash);
      }
    }

    window.addEventListener('hashchange', markHash);
    markHash();

    if ('IntersectionObserver' in window) {
      const visible = new Map();
      const observer = new IntersectionObserver(
        (observations) => {
          for (const observation of observations) {
            if (observation.isIntersecting) {
              visible.set(observation.target.id, observation.target);
            } else {
              visible.delete(observation.target.id);
            }
          }

          const first = [...visible].sort(
            (a, b) =>
              a[1].getBoundingClientRect().top -
              b[1].getBoundingClientRect().top,
          )[0];

          if (first) {
            markCurrent(first[0]);
          }
        },
        { rootMargin: '-90px 0px -65% 0px', threshold: 0 },
      );

      for (const link of links) {
        const target = document.getElementById(link.hash.slice(1));

        if (target) {
          observer.observe(target);
        }
      }
    }
  }
}
