# v4 documentation site

This directory is the hand-authored v4 documentation source tree for round 46.
The API reference is generated from JSDoc in `src/` by `npm run -s docs:api`;
the API-to-v3 audit and its machine-readable inventory live beside these pages.
The plain Astro site under `site/` combines that source content with the
generated API reference. It uses custom layouts and keeps the continuous,
sectioned docmaker reading format; it does not use Starlight.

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
static asset completeness, no-JavaScript reading, keyboard filtering, mobile
navigation and legacy fragment links. Stop an existing docs preview before
running this gate so its server cannot mask a stale build. The focused model
spec is `test/modules/docs-site.test.mjs` and runs in both Node and Bun tiers.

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
