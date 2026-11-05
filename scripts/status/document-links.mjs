// Resolve source-document links to the pages and anchors the site publishes.
import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';

// Retired site document citations render as plain text.
const RETIRED_DOCUMENTS = new Set([
  'PLAN.md',
  'DEVELOPMENT_PROCESS.md',
  'EXECUTIVE_SUMMARY.md',
  'src/README.md',
  'docs/feature-direction.md',
  'docs/features.csv',
]);

/** Resolve a published link; false retires it to text, null leaves it alone. */
export function documentLinks(root, documents, sha = null) {
  const pages = new Map(documents.map((doc) => [doc.file, doc.to]));
  return (href, source = '') => {
    if (
      /^[a-z]+:/i.test(href) ||
      href.startsWith('//') ||
      href.startsWith('#')
    ) {
      return null;
    }

    const hash = href.indexOf('#');
    const path = hash === -1 ? href : href.slice(0, hash);
    const fragment = hash === -1 ? '' : href.slice(hash);

    if (path.includes('\\')) return null;

    const candidates = [posix.join(posix.dirname(source), path)];

    candidates.push(posix.normalize(path));

    for (const candidate of [...new Set(candidates)]) {
      // Relative source links can contain ../ (agent notes live below
      // docs/agents/), but a published link must stay inside the checkout.
      // Reject paths that would escape before joining them to the root.
      if (
        candidate === '..' ||
        candidate.startsWith('../') ||
        candidate.startsWith('/')
      ) {
        continue;
      }

      if (RETIRED_DOCUMENTS.has(candidate) || candidate.startsWith('plan/')) {
        return false;
      }

      const page = pages.get(candidate);
      if (page != null) return fragment ? page.split('#')[0] + fragment : page;

      // The harness mirrors top-level browser assets at the same paths.
      if (
        candidate.startsWith('debug/') &&
        posix.dirname(candidate) === 'debug' &&
        !/\.(json|mjs)$/.test(candidate) &&
        existsSync(join(root, candidate))
      ) {
        return fragment ? `${candidate}${fragment}` : candidate;
      }

      const documentationSource =
        candidate.startsWith('documentation/') && candidate.endsWith('.md');
      const publishedTableSource =
        candidate.startsWith('benchmark/published/table-view/') &&
        /\.(md|json)$/.test(candidate);

      const repositorySource =
        /^(?:src|test|playwright-tests|playwright-page|scripts|benchmark|typescript|v3)\//.test(
          candidate,
        ) && existsSync(join(root, candidate));

      if (
        (documentationSource || publishedTableSource || repositorySource) &&
        existsSync(join(root, candidate))
      ) {
        // The status preview does not publish the full documentation tree.
        // Keep technical-document links useful by pointing at the
        // corresponding repository source, pinned to the built commit when
        // it is known and otherwise using the v4 development branch.
        const ref = sha ?? 'v4';
        const path = candidate
          .split('/')
          .map((part) => encodeURIComponent(part))
          .join('/');
        const sourceUrl = [
          'https://github.com/cytoscape/cytoscape.js/blob',
          ref,
          path,
        ].join('/');

        return fragment ? sourceUrl + fragment : sourceUrl;
      }
    }

    return null;
  };
}
