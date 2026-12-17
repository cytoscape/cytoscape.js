# Figure export

Use `cy.svg()` for an editable vector figure from a mounted or headless graph.
Use `cy.png()` or `cy.jpg()` for pixels from a mounted renderer. Each method
returns a promise that resolves to `{ output, warnings }`.

```js
const { output, warnings } = await cy.svg({ full: true, maxWidth: 1600 });
if (warnings.length) console.log(warnings);
// output is the editable SVG string.
```

By default all formats capture the viewport, with its current pan and zoom.
Headless SVG uses the instance's `headlessWidth` and `headlessHeight`. With
`full: true`, the visible model bounds include graph elements and annotations.
An empty full SVG uses the viewport dimensions, with a minimum of one pixel
per zero dimension. `scale` defaults to 1 and measures output pixels per
viewport CSS pixel or per model unit for a full export. `maxWidth` and
`maxHeight` replace `scale` and preserve the figure's aspect ratio.
Set `bg` to a CSS color to paint behind the graph.

Selection appearance is included by default. Use `includeSelection: false`
to evaluate the figure as unselected. Editing handles and the selection box
are excluded.

## JSON schemas


Machine-readable  JSON schemas are available for  figure export options:



- `cytoscape/schemas/export-options.schema.json` for PNG and JPEG.
- `cytoscape/schemas/svg-export-options.schema.json` for SVG.


Both schemas use JSON Schema Draft 2020-12 and can be consumed by
external  validators, configuration  editors and automated tools.


For example, this raster export configuration conforms to the schema:

```json
{


  "full": true,
  "maxWidth": 1600,
  "output": "blob",
  "quality": 0.9
}
```

## SVG options

- `output` accepts `'string'` (default), `'base64uri'`, `'base64'` or `'blob'`.
- `imageMode: 'embed'` includes image data by default. If an image can't be
  embedded, its layer is omitted and a warning names the URL. Use
  `imageMode: 'href'` to keep the original image reference.
- `fontMode: 'embed'` includes each used bundled font once. Use
  `fontMode: 'reference'` to keep only the CSS font stack.
- `resourceTimeout` sets one deadline in milliseconds for loading resources
  concurrently. It defaults to 10,000 ms. Use `0` for resources already
  available. `signal` accepts an `AbortSignal` and cancellation rejects with
  `CancelledError`.

Each warning has `code` and `message`. Where applicable, it also has
`elementIds` and `resource`, the original image URL or font identifier.

| Code | When it occurs |
| --- | --- |
| `image-unavailable` | An image couldn't be included. |
| `font-unavailable` | A font couldn't load or be embedded before the deadline. |
| `font-estimated` | Headless layout used approximate advances. `characters` lists the distinct code points for this face. |
| `animation-active` | An active animation can make the rendered frame differ from the exported CPU geometry. |

## Figure fidelity

| Feature | SVG output |
| --- | --- |
| Nodes, edges and compounds | Model positions, effective sizes, routes, hulls, paint, and arrow geometry. Rounded edge routes follow the renderer's sampled centreline. SVG strokes and raster antialiasing may differ around joins and overlapping translucent or hollow arrowheads. |
| Annotations and charts | Authored annotation anchors and visible captions, and chart geometry from the resolved scales. |
| Labels | Editable SVG text with explicit line starts and baselines. Mounted exports reuse measured breaks. A viewer can resolve custom fonts or shape complex scripts differently. |
| Images | SVG image layers. Some effects, including SDF rasterization, filtering and raster resolution, depend on the source and SVG viewer. |
| Animation and viewport | SVG uses current CPU model values at capture time. Raster export normally reads the rendered frame and can include the effects of an in-progress GPU animation. |

A full headless export of the `ndex-x-large` fixture produced about 89 MB of
SVG with the default stylesheet (19,607 nodes and 464,657 edges). File size
and viewer performance depend on graph size, styles and embedded resources.

## Fonts and measurements

`cy-sans-serif` is the default label family. It bundles Inter. Use
`cy-monospace` for Iosevka. Both subsets cover printable ASCII, modern Greek
and commonly used Western European letters. Characters such as ₂ in
`β₂` use the fallback chain. Labels use the subset's advances in headless
mode. The remaining characters use a proportional estimate unless the app
provides an advance. [Bundled font sources and license](https://github.com/cytoscape/cytoscape.js/tree/master/src/fonts)

For a custom font, supply `advanceOf(character, font)` in headless mode.
The font argument includes `family`, `style`, `weight` and `size`. Return
a nonnegative advance in model pixels, or `undefined` for the default.
Full headless exports fit graph label bounds using these advances. Register the corresponding face in the viewing environment.

Generate the callback from a TTF, OTF, WOFF or WOFF2 file with the packaged
`src/fonts/generate-metrics.py`. Install Python FontTools with Brotli support.
By default the script uses the bundled character set. Pass
`--characters labels.txt` to use the characters in a UTF-8 text file.

```sh
python node_modules/cytoscape/src/fonts/generate-metrics.py Custom.woff2 advances.mjs
```

```js
import { advanceOf } from './advances.mjs';

const { output } = await cy.svg({ advanceOf });
```

For an application that already uses Fontkit, open the corresponding face
with its TTF, OTF, WOFF or WOFF2 bytes and pass the glyph advance scaled to
the requested size. [Fontkit API](https://github.com/foliojs/fontkit)

```js
const advanceOf = (character, { size }) => {
  const code = character.codePointAt(0);
  return fontkitFace.hasGlyphForCodePoint(code)
    ? (fontkitFace.glyphForCodePoint(code).advanceWidth / fontkitFace.unitsPerEm) *
        size
    : undefined;
};
```

An opentype.js adapter can parse TTF or OTF bytes with `opentype.parse`,
then scale the result of `face.charToGlyph(character).advanceWidth` by
`size / face.unitsPerEm`. Check `face.hasChar(character)` first. For WOFF2,
decompress to SFNT bytes before calling `opentype.parse`.
[opentype.js WOFF2 example](https://github.com/opentypejs/opentype.js#loading-a-woff2-font)

## PNG and JPEG

```js
const { output: blob } = await cy.png({
  full: true,
  maxWidth: 1600,
  output: 'blob',
});
const url = URL.createObjectURL(blob);
const image = document.createElement('img');
image.src = url;
document.body.append(image);
// Revoke the URL when the application no longer needs it.
```

Raster exports default to `'base64uri'` and also support `'base64'`,
`'blob'` and the `'blob-promise'` alias. PNG defaults to transparent and
JPEG defaults to white. JPEG accepts `quality` from 0 to 1 and is also
available as `cy.jpeg()`. The renderer draws an offscreen image at native
output resolution. It evaluates label visibility at the export scale.

The raster APIs require a mounted graph. WebGPU exports larger than the
device texture limit reject with guidance to reduce the scale or set a
dimension cap.

## Headless PNG and PDF recipes

For server-side PNG, pass the SVG to the application-owned resvg renderer.
Load any font files the SVG renderer needs to resolve your font stack.
[resvg-js API](https://github.com/thx/resvg-js#usage)

```js
import { Resvg } from '@resvg/resvg-js';
import { writeFile } from 'node:fs/promises';

const { output } = await cy.svg({ full: true });
await writeFile('figure.png', new Resvg(output).render().asPng());
```

For PDF, save `output` as an SVG and convert it in your vector authoring
tool. With Inkscape, run the command below.
[Inkscape command line](https://wiki.inkscape.org/wiki/index.php/Using_the_Command_Line#Export_files)

```sh
inkscape figure.svg --export-filename=figure.pdf
```
