# Bundled label fonts

- `cy-sans-serif` uses Inter Regular 4.001, revision 9221beed3.
  [Upstream font and source](https://github.com/rsms/inter/tree/9221beed3)
- `cy-monospace` uses Iosevka Regular 34.9.1.
  [Upstream font and source](https://github.com/be5invis/Iosevka/releases/tag/v34.9.1)

The modified subset files use internal family names CytoscapeSans and
CytoscapeMono. Both are distributed under the included [SIL Open Font
License](OFL.txt). The runtime associates them with the `cy-` CSS names.
Both are regular faces. Browsers can synthesize bold and italic.

The same generator creates application metrics or regenerates the built-ins.
Install FontTools with Brotli support into a Python environment. To reproduce
the checked-in subset, metrics and data module from the corresponding upstream
WOFF2 files, run:

```sh
python src/fonts/generate-metrics.py Inter-Regular.woff2 src/fonts/sans-metrics.mts \
  --subset src/fonts/cy-sans-serif.woff2 --family CytoscapeSans --data src/fonts/sans-data.mts
python src/fonts/generate-metrics.py Iosevka-Regular.woff2 src/fonts/mono-metrics.mts \
  --subset src/fonts/cy-monospace.woff2 --family CytoscapeMono --data src/fonts/mono-data.mts
```

The default set covers printable ASCII, modern Greek including accents and
common scientific symbols, printable Latin-1, and ŒœŸẞŠšŽž where the source
has those glyphs. The tool prints the requested code points missing from an
upstream face. The two subsets intentionally leave subscript ₂ to the fallback
stack. For metric-only regeneration, pass the checked-in WOFF2 file and omit
all flags.
