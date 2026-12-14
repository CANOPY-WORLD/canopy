# Imperial Corridor, London

[Canopy](../../README.md) / [Scenario](../README.md) / Imperial Corridor

The London 8 km case uses [scenario.json](scenario.json) to select the shared Models, index its own Geometry and Physics Assets, and configure the standard Visualizer with the city preset. Declared bounds preserve the source coverage, approximately 8.2 km in each horizontal direction, rather than resampling every dataset to an exact 8,000 m square.

The optional [Greater London geometry review](presentation/README.md#greater-london-geometry-review) provides wider visual context while preserving the recorded 8 km simulation domain.

| Component | Current integration |
| --- | --- |
| Scenario | ENU frame, terrain-normalized vertical datum and explicit Asset references |
| Asset | Seven historical Assets plus two real-geometry crop/solar verification Assets |
| Model | Shared registry; the GLB crop → heightfield → solar chain has been executed |
| Running | Historical full-domain task recipes are not migrated; `tasks` is currently empty |
| Visualizer | Shared standard template with nine selected historical layers |
| Detailed presentation | Terrain/context, traffic and UAV features remain in the compatibility website |

Full 3D computational representations and full-domain rerun recipes are separate from importing recorded display layers. The [migration record](migration.json) and [integration status](../../model/docs/framework/migration-status.md) describe the boundary.

The generated [Asset review catalog](asset-catalog.json) lists every registered bundle, its layer encodings, units, sample count, size and manifest hash. Follow the [Scenario contribution standard](../CONTRIBUTING.md) when changing this case and the [Asset standard](../../asset/CONTRIBUTING.md) when retaining new data. The catalog is a review summary; `scenario.json` remains the runtime registry.

## Detailed website

Physics Urban World — Imperial Corridor, London.

[Open Canopy on GitHub Pages](https://canopy-world.github.io/canopy/). Canopy publishes the shared viewer; this Scenario's 1,521 public resources (355,109,943 bytes) live in the independent [London data repository](https://github.com/CANOPY-WORLD/canopy-scenario-imperial-corridor-8km) and [data website](https://canopy-world.github.io/canopy-scenario-imperial-corridor-8km/). The [publication reference](publication.json) pins its source revision and immutable snapshot URL; [data/manifest.json](data/manifest.json) is a locked inventory only. Existing presentation paths resolve to the independent data host without copying payloads into Canopy's Pages artifact.

The [White City campus view](https://canopy-world.github.io/canopy/viewer/3d/?scene=imperial_corridor_8km&shot=whiteCity) uses the [v19 exterior update](https://github.com/CANOPY-WORLD/canopy-scenario-imperial-corridor-8km/pull/20). It revises 12 landmarks and the ordinary buildings in `b_1_5` across North Campus and Hammersmith Hospital. The index reassigns six landmarks within the existing 64 cells. Some hospital outlines remain uncertain and some facade details are inferred. The recorded fields and I-HUB interior are unchanged. No simulations were rerun.

The opening page downloads and verifies this selected Scenario's complete presentation for browser caching; a [direct viewer link](https://canopy-world.github.io/canopy/viewer/3d/?scene=imperial_corridor_8km) loads resources on demand. The data website links back to the same Viewer. Both GitHub Pages sites currently share the `canopy-world.github.io` origin, at different repository paths.

Open via HTTPS or a localhost server. Full building geometry is retained. Compact fields retain original sampled timestamps; spatial averaging smooths local extrema. Existing provenance remains in exported scene metadata and context source files. The publication manifest records the source commit and upstream Releases; relocation preserves every payload byte and checksum.

The loading illustration is a stylized pixel-art campus, not a measured building model.

## Low-altitude UAV demo

Open `?shot=uavs` for 1,383 validated original WavePDE routes between 100 irregular synthetic stations, all shown in pale gold. **All routes** toggles the network; **100 stations** frames the domain; **At building** follows a selected avoidance example.

The solver grid is 4 × 4 × 4 m, with a 25 m AGL ceiling and 12 m takeoff/landing gates. Each station targets its nearest 30 destinations (3,000 directed attempts). Of these, 1,383 passed endpoint, original closed-voxel and independent 2 m terrain/building/tree-column checks. The displayed maximum is 22.95 m AGL. The 1,617 failed attempts remain in the retained run: 928 cycles, 264 blocked steps and 425 missing arrivals. The successful network connects all 100 stations. Station positions use seeded irregular sampling with at least 450 m separation, excluding buildings, trees, water and roads.

The original solver uses `gaussian_short`, a 0.1 s timestep, 4,000 steps, adaptive local crops and plain characteristic tracing. Native 8 m frozen wind at 7,500 s is interpolated onto the 4 m planner and transferred by height above terrain. This is not a new 4 m CFD simulation or a real flight validation. Kinematic replay time is separate from raw PDE first-peak time.

Browser paths are simplified for display with a maximum 0.25 m deviation and independently rechecked against the obstacle columns every 0.5 m. Full-resolution paths, arrival fields, failed attempts, source snapshot and provenance are retained on `ese-yl222` in `uav_wavepde_4m_20261111`. See `assets/uav-wavepde-4m-20261111/evidence.json`. Earlier exports remain archived in their original directories.

Website implementation: [visualizer/site](../../visualizer/site/README.md). Resource paths mentioned above are compatibility routes resolved by the publication manifest. Data remains owned by this Scenario, with storage in its dedicated repository; shared renderers remain in Visualizer. Follow the [publishing standard](../../visualizer/docs/publishing.md) when updating either side.

## Full-day summer solar replacement

The retained `solar_day_20260621_100_20261122_physics@1` Asset contains 100 newly computed samples from 00:00 BST on 21 June 2026 through the following midnight. Native 4 m ShadowNet/HorizonNet results use the original ODN terrain and building columns; the scientific and web presentation exports use 8 m valid-ground aggregation. Irradiance and shadows share exact times and masks. The clear-sky result peaks at 933.24 W/m², includes 32 zero-irradiance nighttime samples and integrates to a domain valid-ground mean of 7.029 kWh/m². These are model results, not weather observations.

The new Asset is separately retained; historical summer and winter assets remain unchanged. The full-day experiment is not the prescribed-direction registered Method. See the [run and export guide](../../model/solar/shadow/full-day.md). The public candidate replaces both old solar date selections with summer only, restores irradiance, and reuses all unchanged city resources through publication manifest 1.1. Its selected payload total is 249,886,035 bytes, including 30,509,013 newly stored bytes. The candidate requires reviewed PR approval before merge and deployment; a local build does not establish deployment.

Local validation: 103 Python tests passed with one optional SUMO skip; all four new solar numerical tests ran. All 39 JavaScript tests and 11 publication-boundary tests passed. The scientific two-layer export passes the V1.1 validator. A full-detail browser loaded all 64 detail tiles, read all 100 irradiance frames, verified night zeros and the noon peak, switched shadows, and checked the 1024×768 viewport without page/network errors. The new fixed colour scale remains 0–950 W/m² throughout playback. Remote deployment verification has not run because upload is on hold.

### White City I-HUB indoor presentation

The retained `ihub_interior_v10_corridor_20261122_geometry@1` Asset contains the
aligned building shell and concept office from v10. The public
`london-ihub-interior-20261122` snapshot adds lossless gzip copies and the
[presentation preset](presentation/ihub-interior.json), while reusing the latest
traffic, 100-frame pollution and summer-solstice data unchanged. The shared
Viewer inserts I-HUB Interior after White City campus, enters the office in four
seconds, and offers guided camera movement, pause, seek and manual inspection.

This is a concept layout, not a measured as-built interior. The retained fit has
a 1.58 m median residual. The original authored relative heights and explicit
geographic transformation are preserved; the interior view uses the flat city
datum and restores terrain on exit. Only the existing I-HUB landmark is replaced
while indoors; surrounding detailed city geometry remains visible.

The proposed 53-station Tube release preserves the current I-HUB, daylight solar, LISFLOOD, native traffic and coupled pollution. The six contributed rail payloads add approximately 14.4 MB. Runtime Tube geometry is loaded on selection; only one station is built at a time. Representative interiors and scheduled trains are not surveyed geometry or live service.

## Local Health experiment

The [current-city Health profiles](experiments/healthy_route_current_city/README.md) are opt-in research settings. Extended/interpolated fields apply only to Health calculations in a separate workspace; canonical fields, tasks and publication remain unchanged.
