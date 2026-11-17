# Provisional directions and open contracts

The features below are being considered for future versions. They are not
available APIs. Use the current method reference when building an application;
these proposals do not add methods or options to existing APIs.

## Overlapping membership

**TODO_PROVISIONAL — Not implemented.** A node currently has at most one
compound parent. Overlapping membership would allow a separate relation
between an element and multiple groups. Its data model, numeric rules,
query methods and persistence format are still open.

## Annotations and editing

**TODO_PROVISIONAL — Not implemented.** Labels and compound nodes are
available today, but there is no separate annotation collection or general
editing API. Proposed annotations include leaders, background regions,
dividers and composite legends. Ownership, placement and import/export
contracts have not been defined.

## Rendering and style proposals

**TODO_PROVISIONAL — Not implemented.** Additional label corner styling,
font registration and CJK line breaking are under consideration. Use the
[style property reference](style-properties.md) for accepted property names,
values and limits.

**TODO_PROVISIONAL — Not implemented.** Persistent edge bundles require
further design. Current edge routing options remain available independently
of this proposal.

## Layout assessment and export

**TODO_PROVISIONAL — Not implemented.** Layout assessment would report
constraint violations and distinguish unsupported or unassessed constraints.
Current layouts expose completion through `promise()` and `layoutstop`;
completion alone does not supply an assessment report.

**TODO_PROVISIONAL — Not implemented.** SVG export and resource warnings
are proposed. Current image export supports PNG and JPEG only. Proposed SVG
options, output envelopes and font callbacks are not accepted by `png()` or
`jpg()`.

## Runtime scope

Use [Supported environments](environments.md) for current runtime support.
Bun supports headless graph work; this does not imply WebGPU or browser
rendering support in Bun. Deno is outside the documented support scope. A public npm
release is planned; no public preview package is available yet.
