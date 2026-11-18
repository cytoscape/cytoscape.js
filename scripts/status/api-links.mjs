import { esc } from '../theme.mjs';

// Phrases with one current conceptual home; standalone data/key/value remain
// deliberately unlinked because their meaning depends on the call.
export const conceptLinks = new Map([
  ['graph data', '/docs/core/data/'],
  ['element data', '/docs/collection/data/'],
  ['compound node', '/docs/collection/compound/'],
  ['compound nodes', '/docs/collection/compound/'],
  ['compound parent', '/docs/collection/compound/'],
  ['compound parents', '/docs/collection/compound/'],
  ['stylesheet', '/docs/style/'],
  ['stylesheets', '/docs/style/'],
  ['model coordinates', '/docs/core/viewport/'],
  ['rendered coordinates', '/docs/core/viewport/'],
]);

/** Link prose only. Existing links, code blocks and literal examples stay intact. */
export function linkDocumentation(
  html,
  {
    names = new Map(),
    types = new Set(),
    concepts = new Map(),
    self,
    page,
  } = {},
) {
  const skipped = [];
  let depth = 0;
  const seen = new Set();
  return html
    .split(/(<[^>]+>)/g)
    .map((part) => {
      if (part.startsWith('<')) {
        const tag = /^<\/?([\w-]+)/.exec(part)?.[1];
        if (
          [
            'a',
            'pre',
            'script',
            'style',
            'h1',
            'h2',
            'h3',
            'h4',
            'h5',
            'h6',
          ].includes(tag)
        ) {
          if (part.startsWith('</')) {
            skipped.pop();
            depth--;
          } else if (!part.endsWith('/>')) {
            skipped.push(tag);
            depth++;
          }
        }
        if (/^<p\b|^<td\b/.test(part)) seen.clear();
        return part;
      }
      if (depth) return part;
      return part.replace(
        /\b(?:[A-Za-z_$][\w$]*#[A-Za-z_$][\w$]*|(?:cytoscape|cy|ele|eles|ani|layout|ctx|event)\.[A-Za-z_$][\w$]*(?:\(\))?|[A-Z][A-Za-z]+|(?:graph|element) data|compound (?:nodes?|parents?)|stylesheets?|(?:model|rendered) coordinates)\b(?:\(\))?/g,
        (term) => {
          const canonical = term
            .replace(/\(\)$/, '')
            .replace(/^ele\./, 'eles.');
          const href =
            names.get(canonical) ??
            concepts.get(term.toLowerCase()) ??
            (types.has(term) ? `/docs/notation/#type-${term}` : null);
          if (
            !href ||
            canonical === self ||
            href.split('#')[0] === page ||
            seen.has(canonical)
          )
            return term;
          seen.add(canonical);
          return `<a href="${esc(href)}">${term}</a>`;
        },
      );
    })
    .join('');
}

// Literal events emitted by the current core/collection/viewport paths and
// the public vocabulary in documentation/md/events.md. Custom names stay literal.
const emittedEvents = new Set(
  `data position style zoom pan viewport select unselect add remove move patch resize render destroy scrollpan scrollzoom pinchzoom dragpan layoutstart layoutready layoutstop legendchange batchstart batchend loadstart loadchunk loadready loadstop devicelost error moveout collapse expand`.split(
    ' ',
  ),
);

/** Add event vocabulary without modifying existing links or executable code. */
export function linkEventLanguage(html, href = '/docs/events/') {
  return html
    .split(
      /(<(?:pre|a|script|style)\b[^>]*>[\s\S]*?<\/(?:pre|a|script|style)>)/g,
    )
    .map((part) => {
      if (/^<(?:pre|a|script|style)\b/.test(part)) return part;
      const expanded = part.replace(
        /\b(emit(?:s|ted|ting)?|fir(?:e|es|ed|ing))(\s+)(?:an?\s+)?(?:<code>)?(?:&#39;|&quot;|['"])?([a-z][a-z0-9]*)(?:&#39;|&quot;|['"])?(?:<\/code>)?(?:\s+events?)?/gi,
        (whole, verb, space, event) => {
          if (!emittedEvents.has(event)) return whole;
          return `${verb}${space}${/^[aeiou]/.test(event) ? 'an' : 'a'} <code>${event}</code> event`;
        },
      );
      return expanded.replace(
        /(?:<code>)?(?:&#39;|&quot;|['"])?([a-z][a-z0-9]*)(?:&#39;|&quot;|['"])?(?:<\/code>)?\s+event(s?)\b/g,
        (whole, event, plural) =>
          emittedEvents.has(event)
            ? `${href ? `<a href="${esc(href)}">` : ''}<code>${event}</code> event${plural}${href ? '</a>' : ''}`
            : whole,
      );
    })
    .join('');
}
