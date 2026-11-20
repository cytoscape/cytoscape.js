# Feature availability

Use this page to check features that differ from other graph libraries or
are not available in this version. Use the API reference for supported
methods and options.

## Overlapping membership

A node can have at most one compound parent. To represent membership in
multiple groups, store group identifiers in application data or model the
memberships as edges. They do not create additional compound parents.

## Annotations and editing

Core annotations now provide separate shapes, captions, images and lines/arrows
with two structural tiers, selection, body dragging and live attachments.
See [Authored annotations](core.md#authored-annotations). Box-shaped annotations
have plain rectangular geometry. Handle editors, in-place label editors,
viewport anchors and multi-target enclosures remain later work.

Rendering uses the instance's one global label face. Desktop font family/style
fields survive CX round trips as foreign properties. Custom Desktop paths are
preserved without drawing. Group containers remain inert and members remain
individual annotations. Rotation and gradients remain later work.

<span id="rendering-and-style-proposals"></span>

## Rendering and styles

Use the [style property reference](style-properties.md) for supported label,
font and line-breaking options. Additional label corner styling and CJK line
breaking are not available.

Load page fonts with CSS `@font-face` and select the family with the stylesheet
`font-family` property. When using `renderer: { worker: true }`, supply font
faces through `renderer.fonts`; the worker does not inherit the page's font
registrations.

Persistent edge bundles are not supported. Choose from the available
[edge routes](style-properties.md#edge-routes-and-endpoints) to draw edges.

## Layout assessment and export

Await a layout's `promise()` or listen for `layoutstop` to know when it has
finished. Completion does not include a constraint assessment report.

Figure export supports SVG on mounted and headless cores, and PNG and JPEG on
mounted cores. See [Figure export](exports.md) for output options and resource
warnings.

## Runtime scope

See [Supported environments](environments.md) for runtime requirements.
Bun supports headless graph work without WebGPU or browser rendering. Deno
is not supported. To try this unreleased version, follow the local build
instructions in [Getting started](getting-started.md).
