# Detailed London website

[Canopy](../../README.md) / [Visualizer](../README.md) / Detailed website

This directory contains the shared implementation of the detailed Imperial Corridor presentation. The [publication reference](../../scenario/imperial_corridor_8km/publication.json) selects the independent London data website; [data/manifest.json](../../scenario/imperial_corridor_8km/data/manifest.json) is its locked file inventory. The Pages builder packages the Viewer and metadata without the remote payloads.

The Viewer displays only widget buttons above the full-page canvas and play/pause with a progress slider below. Detailed adapter controls live in the hidden `#viewer-details` host. New widgets must use the shared playback controls and keep the public canvas free of extra panels; see the [Visualizer standard](../CONTRIBUTING.md).

| Part | Role |
| --- | --- |
| `index.html`, `viewer/` | Entry page and detailed viewer |
| `scenes/index.json`, `agents/` | Scene navigation and shared actor presentation code |
| `vendor/` | Viewer dependencies and their original notices |
| `asset-router.js`, `asset-sources.json` | Bounded mapping to explicitly declared Scenario data hosts |
| `scenario-index.json`, `download-manifests/` | Public links and a separate offline download list for each Scenario |
| `tools/` | Static field/terrain preparation utilities |

The [London Scenario README](../../scenario/imperial_corridor_8km/README.md) documents integration, dataset provenance and UAV validation scope. The original terrain model and terrain-normalized physics geometry retain their distinct vertical meanings.

For local review, run `canopy serve` from the repository root and visit `/index.html` or the existing `/viewer/` routes. The server maps these public URLs into this directory; the detailed presentation reads its data over HTTPS. For a static preview, follow the [publishing standard](../docs/publishing.md) to build the shared site. Use the complete download flow before testing offline viewing.

The [Pages publisher](../tools/publish_pages.py) verifies the committed `main` source and deployed remote manifests, then publishes the shared artifact to the `gh-pages` deployment branch. This presentation uses the independently hosted data and needs no Python API. The separate unified scientific viewer still uses the local read-only API for retained V2 Assets.

## Greater London review

Choose **Greater London** in the London case. The optional dialog embeds the
CANOPY Geometry viewer on demand. Closing the dialog releases the embedded
viewer and returns to the selected case. A direct request to
`viewer/3d/?scene=imperial_corridor_8km&review=geometry` can inspect geometry
before downloading the simulation. Selecting **Back to London case** then
starts normal loading. The shared website contains only the integration and
[review configuration](../../scenario/imperial_corridor_8km/presentation/geometry-review.json).

For a local review use Python 3.12 or later, a Git checkout of
[CANOPY Geometry Demo](https://github.com/CANOPY-WORLD/canopy-geometry-demo)
containing the configured revision and the extracted public atlas revision
specified in the configuration. Set `GEOMETRY_DEMO` and `LONDON_ATLAS` to
their respective directories. From the Canopy repository root run

```sh
PREVIEW=$(mktemp -d)
python visualizer/tools/build_pages.py --output "$PREVIEW/canopy"
python visualizer/tools/prepare_geometry_review.py "$GEOMETRY_DEMO" "$LONDON_ATLAS" "$PREVIEW/canopy-geometry-demo"
python -m http.server 8894 --directory "$PREVIEW" --bind 127.0.0.1
```

[Inspect local geometry](http://127.0.0.1:8894/canopy/viewer/3d/?scene=imperial_corridor_8km&review=geometry&geometrySource=local).
The local companion verifies the catalogue and each mapped file and uses
local copies of the runtime dependencies. Keep it outside the published
Canopy tree. Local mode is available only on loopback. Run
`node visualizer/tests/browser_geometry_review.cjs http://127.0.0.1:8894/canopy/ --local`
to exercise the atlas with off-origin requests blocked. Omit `--local` to
exercise the hosted Geometry viewer. The simulation still uses its normal
independent publication and requires network access on first load.
