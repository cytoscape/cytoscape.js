# v4 documentation site

This directory is the hand-authored v4 documentation source tree for round 46.
The API reference is generated from JSDoc in `src/` by `npm run -s docs:api`;
the API-to-v3 audit and its machine-readable inventory live beside these pages.
The Astro site under `site/` uses Starlight for documentation and preserves
the continuous guide and API reference at `/docs/`. Long subject guides
at `/docs/<subject>/` use ordinary headings and Starlight’s right-hand table
of contents. Subsections stay on the same page. Individual member
pages at `/docs/api/<member>/` retain their stable URLs and the same generated
contracts, with topic breadcrumbs. The secondary `/docs/api/` index is alphabetical. Core and Collection each
have one category level in the sidebar: Overview first, then function
categories such as filtering or algorithms. Those category pages contain
full contracts, with functions in the native RHS navigation. Other subjects
remain long guides. Callable headings include parentheses, while property
headings retain their property names.

Starlight Black supplies the documentation theme. Native Starlight title and
popover-menu components preserve the full mobile sidebar, including without
JavaScript; a small stylesheet adapts those controls and version asides to
the theme. The landing page uses matching neutral colors and cards, with no
additional UI framework. Both support the system light/dark preference.
The docs header uses the project logo from
`v3/documentation/img/cytoscape-logo.svg` without modifying the archive.

Build the complete static artifact from the repository root:

```sh
npm run docs:build
```

The output is the repository-root `site/` directory, not this directory's
`site/` source application. Root `/site/` is gitignored and excluded from the
runtime npm package. The build contains the landing page at `/`, the current
documentation at `/docs/`, and the frozen v3 documentation archive at `/v3/`.
Existing root fragment links are mapped to their current documentation or
archived v3 targets. The archive is copied from checked-in v3 files without
changing or rebuilding the v3 source tree.

Serve the generated artifact locally with the existing HTTP-server dependency:

```sh
npm run docs:serve
```

Open `http://localhost:3336/`. The site is intended for future Cloudflare Pages
deployment; building it does not
publish anything, configure hosting, or use gh-pages. Demo porting is separate
later work. The current API and prose validate the site; API finalisation and
the audit's open API dispositions are not prerequisites for this build.

Run `npm run -s test:docs:quiet` for the documentation browser gate. It builds
the artifact afresh, serves it on loopback port 3336 and checks API freshness,
static asset completeness, no-JavaScript reading and mobile navigation, Starlight search, individual
member contracts, discovery downloads and legacy fragment links. Stop an existing docs preview before
running this gate so its server cannot mask a stale build. The focused model
spec is `test/modules/docs-site.test.mjs` and runs in both Node and Bun tiers.

`site/src/lib/docs-topics.mjs` holds the accepted hierarchy (01m7jv5z),
explicit primary member assignments and prose-fragment assignments. The model
validates coverage against current generated contracts and every authored
heading/lead, rejecting unknown or missing assignments. One hierarchy supplies category pages, on-page sections, member breadcrumbs,
sidebar links, continuous order and discovery paths. Other subjects render
all their mapped prose together. Old Core/Collection overview hashes forward
to category pages, with static fallback links for readers without JavaScript.
Authored code blocks use Starlight’s standard Code component.
Aliases inherit their canonical member's home. `site/compatibility.json`
pins the pre-hierarchy anchor/member-URL/legacy-map inventory; keep these
compatibility targets even when a topic moves. Narrative source files may
span several topics; split passages at meaningful headings instead of copying
prose between routes. API contracts remain in source JSDoc.

The pages under `md/` cover the twelve non-demo sections in v3's frozen
docmaker: introduction, getting started, notation, core, collection, selectors,
style, events, layouts, animations, extensions and performance. `provisional.md`
records only design directions the maintainer has already set; it marks
each one and keeps unresolved contract details visible. It describes no
callable API. `loading.md` and `exports.md` provide additional v4 detail for
progressive ingestion and the implemented PNG/JPEG exporters; `environments.md`
records the supported environments and their measured limits; `style-properties.md`
and `layout-options.md` carry the corresponding exhaustive property/default
and built-in option references.

After `npm run -s docs:api`, regenerate `api-inventory.json` with:

```sh
node documentation/build-api-inventory.mjs
```

The inventory is an audit aid, not another API source. It records how each v3
name maps to a generated v4 member or an evidence-backed removal/open question,
and exposes the description fields reviewed for every generated member. The
source comments and their implementation remain authoritative.

The independently hosted status site retains its generated API preview until
a canonical documentation hosting URL is configured. A root-relative
`/docs/` link there would otherwise point at the status site's own origin,
whose output does not contain this documentation artifact.

## Agent-facing outputs: evaluation

The build emits `/docs/api.json` (the generated API model, version, source
revision and member URLs) and `/docs/llms.txt` (an origin-relative discovery
index). Both are linked from the docs and require no client execution. JSON
preserves structured signatures, parameters, returns, errors and aliases;
HTML member pages preserve formatted contracts and source links. The text
index helps a tool choose a member without downloading the continuous page.
These files are generated, not additional places to author API contracts.

This is a pipeline evaluation, not evidence of better agent performance.
JSON is precise but includes the entire API; the text index is small but
requires another fetch for a contract. Individual HTML pages are targeted but
include the navigation shell. A future comparison should use fixed tasks
(API lookup, overload selection, alias lookup, and a deliberately unsupported
v3 call), score correct citations and runnable solutions, and measure bytes,
requests and task success against the continuous reference alone. No such
agent benchmark has been run and no `llms.txt` standard compliance is claimed.
No public origin is configured yet, so URLs remain relative and the build does
not claim a deployed canonical URL or submit a sitemap. Static indexes and
links expose every member to crawlers. The landing page is included in the same static artifact.
