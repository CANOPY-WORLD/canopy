# Visualizer

The main city viewer shows a compact, collapsible model-information card beneath the widget buttons. It follows actual widget selection, including automatic transitions, and keeps detailed qualifications expandable. The [copy and references](docs/widget-model-cards.md) are backed by [Scenario presentation metadata](../scenario/imperial_corridor_8km/presentation/model-cards.json), copied into the Pages build. Card controls do not change city playback.

[Canopy](../README.md) / Visualizer

Before adding a feature, read the [Visualizer contribution standard](CONTRIBUTING.md). [All component standards](../model/docs/framework/contributing.md) provide the shared entrypoint.

The Visualizer reads Geometry and Physics Assets. Its target is one presentation framework: Scenarios choose a preset and default view while sharing loaders, coordinate transforms, widgets and interaction controls. Opening a view performs no simulation.

The standard scientific Viewer and the detailed public London presentation currently have separate rendering paths. Review the [current architecture](docs/architecture-review.md) and [unified upgrade plan](docs/upgrade-plan.md) for their interfaces, the proposed common UI and performance work. Runtime consolidation is planned, not yet implemented.

The public presentation uses a minimal widget player: the original Overview / Traffic / Birds / UAV / field buttons above a full-page 3D view, with only play/pause and a progress slider below. Titles, Scenario navigation, side panels, legends, metrics and hover readouts are hidden. The local scientific Viewer retains its Scenario tabs and inspection controls; the two runtimes are still separate. Choose a public Scenario through its catalog link or direct URL.

Both the homepage download flow and the direct Viewer show a simple loading page: the Canopy wordmark, the selected Scenario title and short description, and a progress bar. Read the introduction from the public catalog. Show measured geometry-transfer progress when available and an indeterminate bar during preparation. The page uses no preview renderer and disappears when initialization completes.

The London compatibility presentation offers **London Tube** immediately after **I-HUB Interior**. Its neighbourhood view contains Earl's Court, Gloucester Road, South Kensington and Knightsbridge: eight Piccadilly platforms and the source connecting routes in both directions. The widget opens on a network overview; its adjacent station menu switches between that overview and each station's eastbound platform. The network uses an x-ray display of authored routes through the shared city, not new surface roads or straight-line connections. Only the source path between the selected outer stations is included. Station names are geographic map labels; no new side panel is added.

The stations, entrance passages, city and camera use the existing renderer. The shared bottom controls pause, replay and seek the selected **camera journey**, not a train timetable. Dragging takes over navigation. This simplified view has no passenger or train replay. The source uses the same corridor ENU frame as the original Canopy network export, converted once to east/up/negative-north. Interiors and depths are illustrative, not surveyed. The adapter pins the [source revision](https://github.com/SRST-by722/london-tube-walk-preview/tree/45845adb854f2e14a19a4150b5266cf07cf75a92) and verifies the decoded JSON SHA-256 before loading its embedded geometry; source scripts are never executed. All four stations reuse one data download and shared shell geometry. The remote data is fetched only on first selection and is outside the offline Scenario download. See the [source attribution](https://srst-by722.github.io/london-tube-walk-preview/sources.html). Leaving during loading cancels the request; a failed load leaves the current city visible and exposes a retry on the Tube button. Missing stations or connecting source routes fail explicitly rather than generating substitute geometry.

Where the Scenario's `underground` entry declares checksummed rail files (`dir`, `period` and `files.<name>.sha256` for `underground.json` and `underground_trains_<period>.json`), London Tube is served from the Scenario's own data in place of the pinned source, and nothing is fetched from outside. **Network overview** is then the corridor's schematic tunnels with the scheduled trains of one representative day's timetable (08:00–09:00) on a **service clock**: the bottom controls play, pause and seek service time, which starts at 30×, and in this view only the strip also shows the service time (for example `08:22:24`) and a rate selector (1×, 10×, 30×, 60×). The service clock runs only while this view is on screen, keeps its time between visits, stops at 09:00 and restarts at 08:00 on Play; with reduced motion it does not start by itself. Trains follow the archived timetable rule: at the station during a call and at constant speed between calls, with no added stops, doors or passengers. Where the timetable gives the same minute for a departure and the next arrival (some Central line runs), a train covers that run within a second; these jumps belong to the archived timetable and are kept. Tunnel depths are assumed typical values and positions are scheduled, not live. Tunnels and trains are drawn through the ground; buildings and trees are hidden meanwhile and restored on leaving. From high cameras the tunnels are drawn as ribbons and the cars five times wider so that they remain visible; positions and lengths are unchanged. The train instance buffers are sized from the timetable itself (the most trains its rule draws at one moment on each line). Every rail file is verified against the declared SHA-256 before decoding; a failed or mismatching file leaves the city as it is with a retry on the Tube button.

Where `underground.stations` also declares a station file (`file`, a `list` of station IDs and names, and the file's SHA-256 under `underground.files`), the Tube menu lists every station of that list. Choosing one fetches the file once through the Scenario's routed data URLs, checks it against the declared SHA-256 before decoding, and resolves its view from the source platform templates; at most one station interior is in the scene at a time, and the view on screen stays until the chosen one is ready. The file has the container and fields of the pinned source and carries geometry only: platforms, shells, ways out and roofs, with no trains, passengers or timetable. Station interiors, stairs, ways out and roofs are representative and assumed, not surveyed; track positions, levels and entrance points come from the source data. All 53 stations follow the same overview → locate station → standing platform view → overview flow. The source catalog supplies deep templates at 23 stations and open templates at 30; mixed stations use a source deep platform. Only the entered platform is constructed, preserving its source transform. The camera stands 1.6 m above an actual exported platform surface, with floor support and clear forward view checked by ray casts. A 5.6-second camera journey locates the station before entering; reduced motion skips it. Deep platforms retain their source tunnel shells; open and deck platforms keep their roofs, open sky and surrounding city. A local city cutaway prevents city geometry from blocking the representative platform and restores prior material clipping on leaving. This is a presentation section, not a correction to source elevations. Every platform uses camera playback controls and pauses the service clock; returning to the overview resumes the retained service time. A failed fetch leaves the view as it is; choosing the station again retries. The rail and station files are part of the Scenario data and of the offline download, so this path also works offline once stored. Without a checksummed `underground` entry London Tube behaves exactly as described above.

I-HUB starts from the current camera position. Distant approaches use a raised first leg instead of a straight diagonal through the city, followed by the retained short exterior-to-interior path. Its rigid interior and camera receive the local terrain offset so that entering does not flatten the surrounding city. Reduced motion skips the camera journey; manual navigation cancels it.

## Internal structure

```mermaid
flowchart LR
    C["Scenario view configuration"] --> S["Standard viewer shell"]
    A["Geometry + Physics Assets"] --> L["GLB / NPY / JSON loaders"]
    L --> W["Mesh / field / trajectory widgets"]
    W --> S
    S --> U["Camera, layers, timeline and legend"]
    P["Engineering / city / laboratory preset"] --> S
```

| Part | Location and role |
| --- | --- |
| Scenario catalog | [src/visualization/catalog/](src/visualization/catalog/) lists available scenes |
| Viewer shell | [src/visualization/viewer/](src/visualization/viewer/) coordinates rendering and interaction |
| Widgets | [src/visualization/widgets/](src/visualization/widgets/) adapt typed layers to scene objects |
| Shared utilities | [src/visualization/shared/](src/visualization/shared/) handle time, binary data, coordinates and presentation utilities |
| Read-only API | [canopy.visualization](../model/src/canopy/visualization/) resolves selected Scenario Assets |
| Compatibility website | [site/](site/README.md) preserves the detailed London presentation and resource paths |
| Overview diagram | [diagrams/architecture.svg](diagrams/architecture.svg) is editable SVG with accessible text |
| Static publication | [tools/build_pages.py](tools/build_pages.py) packages the shared website, guide and pinned Scenario data references |
| Remote verification | [tools/check_publications.py](tools/check_publications.py) verifies deployed manifests and, optionally, every remote payload |

## Fixed template, Scenario-specific defaults

`Scenario.visualization` selects `template:standard`, a preset (`engineering`, `city`, `laboratory`), Asset/layer references, time alignment and optional ENU camera coordinates. Geometry can be viewed on its own; physics layers can be added when available. The viewer accepts only supported formats and registered presentation behavior.

A widget loads its declared layer, creates render objects and responds to visibility/time changes. It preserves the layer's units, frame, masks and actual samples. Solver-specific computation belongs in a Model Method. New presentation behavior is added through the shared widget registry in [widgets/index.mjs](src/visualization/widgets/index.mjs), with a compatible exported layer contract.

Physical vectors remain ENU. Rendering converts coordinates consistently into Three.js space. Sparse trajectories interpolate only identities present in both adjacent frames; data outside the recorded range remains unavailable. Current volume visualization uses exported horizontal slices.

## Run and verify

After [installation](../model/README.md#run-the-small-example), run from the repository root:

```sh
canopy --root . serve --port 8769
node --test visualizer/tests/test_viewer.mjs
# In a second terminal; requires puppeteer-core and a local Chrome executable:
node visualizer/tests/browser_canopy_scenarios.cjs http://127.0.0.1:8769
# Uses isolated API fixtures; no retained London data required:
node visualizer/tests/browser_scenario_tabs.cjs http://127.0.0.1:8769
```

Set `PUPPETEER_MODULE` and `CHROME_PATH` when those tools are outside the test defaults. The browser scenario check requires the retained London payloads and checks that London is the sole catalog entry. Synthetic browser checks can use the separate workspace printed by `model/tools/run_example.py`.

The local server explicitly maps existing `/src/visualization/`, `/project/`, `/examples/` and `/schemas/` URL prefixes to their current repository or data locations. The detailed website's `/viewer/`, `/scenes/`, `/assets/` and related paths map to `visualizer/site/`. These are public resource routes, independent of the source directory names. Source code, private configuration and arbitrary filesystem paths are not served.

The [interactive architecture guide](guide/README.md) lists the current Model, Asset and Visualizer contents and links to their extension standards. Open `/guide/` on the local server.

The committed `main` source is built into [Canopy Pages](https://canopy-world.github.io/canopy/) and its [guide](https://canopy-world.github.io/canopy/guide/) together. Public payloads live in independent Scenario repositories; Canopy publishes a [Scenario link index](https://canopy-world.github.io/canopy/scenario-index.json), pinned references and the shared Viewer. Follow the [publishing standard](docs/publishing.md) for remote checksums, selected-Scenario caching, local preview and deployment.

The compatibility city viewer loads every detail tile while the building layer is enabled, shares compatible texture/material resources, and supports lossless `EXT_meshopt_compression`. Camera movement does not evict building tiles. Scenario data may set `birds_enabled: false`, `layers.solar.shadow_only: true`, and `corridor_context.crossings` to select compact presentation resources. Recorded SUMO vehicles interpolate position, shortest-turn heading and display elevation only between adjacent samples with matching identities; source samples remain unchanged.

Optional zebra crossing data declares OSM way identities, ENU paths and attribution. Only explicitly marked source ways are rendered, with illustrative stripe dimensions and a road alignment filter. These markings are context, not surveyed road geometry. The compact London snapshot rollout is tracked in [the rollout note](../scenario/imperial_corridor_8km/compact-rollout.md).

Ordinary roads use terrain DEM elevations for display, with lane spans resampled at most every 5 m and a 2.5 cm depth offset. Crossing paint and vehicle placement use the same terrain matching policy. Road display seams connect ordinary lane edges and junction boundaries to the terrain DEM. Explicit bridge, positive-level, tunnel and covered edges and their connected junctions are excluded. These seams are presentation geometry, not surveyed embankments or inferred bridge classifications; original lane elevations and recorded vehicle samples remain unchanged.

Crossing stripes retain continuous spacing across source polyline vertices and sit 15 mm above elevated lane surfaces. Their dimensions remain illustrative. Traffic signal lenses are unlit because this recording contains no signal phases; displayed vehicles replay the saved SUMO subset and do not respond to these static signal models.

Traffic replay uses monotone cubic display interpolation over adjacent recorded samples to smooth changes in speed and heading. It passes through every saved sample, bounds each coordinate to its interval endpoints, follows the shortest heading turn, and never extrapolates missing vehicles. This improves replay presentation; it does not rerun SUMO or establish the true path between one-second samples. Rendering performance remains device-dependent.

Vehicle bodies distinguish cars, taxis, buses, light/heavy goods vehicles and motorcycles. Replay metadata may supply `vehicle_types` dimensions in metres and `position_reference: "front_bumper"`; these take precedence over illustrative fallback dimensions. Legacy replays without a position reference retain their existing center placement. SUMO front-bumper positions are shifted to body centers only for rendering. No simulation coordinates are rewritten.

The experimental offline native-SUMO review uses
`site/viewer/3d/traffic-facilities.js` to display native stop lines, recorded
signal lamps and explicitly mapped OSM crossing markings. Its clock holds
actual switch states inside the recorded interval; missing/out-of-range states
stay dark. Zebra stripes and dotted/line boundaries retain distinct mapped
styles; fixture dimensions are illustrative. This presentation adapter is not
a registered Asset widget and does not replace the published London dataset.
See the [demo run guide](../model/traffic/demo/README.md) for source and export
requirements.

Native demo review groups lamps by incoming edge and identical recorded state
history, placing a representative fixture outside the leftmost lane. Different
state histories stay separate; this is schematic placement, not surveyed poles.
`native-road-surface.js` joins curved lane strip vertices and matches junction
boundary heights to explicitly connected lane ends. Markings follow the displayed
surface. This presentation correction preserves native samples and does not
repair the underlying SUMO elevation assumptions or certify network geometry.

The corridor Traffic focus opens at Exhibition Road near its Thurloe Place
junction in South Kensington (ENU east 1,876 m, north -1,248 m, relative to the
Scenario origin). The fixed camera stays there until the user navigates away.
This camera choice does not alter demand, recorded samples or vehicle routing.

### Native traffic and daylight playback

The Traffic widget selects the recorded South Kensington demonstration used in the review video: 410 native 0.1 s samples, native road heights, front-bumper geometry and synchronized recorded signals. It uses the shared renderer, camera and timeline. Surrounding buildings, mapped vegetation and the wider road network remain visible. Traffic uses the city's original flat datum because this recording contains relative OSM road heights, not DEM elevations; terrain relief returns on leaving Traffic. Within the recorded 350 m region, native roads and synchronized fixtures replace the older road and static-signal presentation using a world-space mask. The mask does not alter source geometry or trajectory samples. Overview remains the default. This is a local synthetic low-load demonstration, not an accepted full-city traffic model or capacity estimate. The public presentation adapter explicitly supports `experimental-offline-sumo-review-1`; it does not register this JSON as a V2 scientific Asset. The Traffic camera is raised to keep the junction readable between the surrounding facades. Native asphalt uses a depth bias against coplanar mapped paths, without changing recorded heights.

Run `node visualizer/tests/browser_traffic_city.cjs <built-site-base-url>` with `PUPPETEER_MODULE` and `CHROME_PATH` configured for real-data checks of city visibility, replay controls, terrain restoration, daylight bounds and tablet layout. Screenshots and the result report go to `cache/traffic-city/` (override with `CANOPY_QA_OUTPUT`).

Sunlight defaults to recorded samples with solar altitude above the horizon (frames 21–88 for this day). Original indices, times, all 100 payloads and quantitative values are unchanged. `solar_day=full` explicitly restores the full-day playback bounds. Both irradiance and shadow share those bounds; restarting playback returns to the first daylight sample.

The optional `scene.interior` preset adds **I-HUB Interior** immediately after
**White City campus** in the shared city viewer. It loads aligned `building` and
`office` GLB resources (optionally lossless gzip), preserves the full building shell,
and supports a timed exterior-to-interior camera journey. The optional
`journey.keyframes` uses presentation seconds and aligned camera positions and
targets; `camera.target` and `camera.position` remain the static fallback. Only `replace_asset`
is hidden while inspecting the interior; other city geometry remains visible.
The interior uses the original flat city datum, restoring terrain on exit.
The current journey approaches the office for 4 seconds and then explores the
common room until 30 seconds. Pause, seek and replay use the bottom controls;
dragging pauses the journey for manual inspection. Reduced motion opens at the
final indoor pose without automatic movement.
This retained v10 office is a concept layout, not a measured as-built interior;
its recorded geographic fit has a 1.58 m median residual. Payloads require a
separately approved Scenario snapshot; the code alone does not publish them.

Selecting **UAVs** frames the entire 8 km × 8 km domain from above using the current
viewport aspect ratio. UAV layers are hidden outside that widget. The network
uses 2.5 px lines and the selected route uses 5 px lines; recorded route coordinates
remain unchanged.
The published interior preset is recorded in
[`scenario/imperial_corridor_8km/presentation/ihub-interior.json`](../scenario/imperial_corridor_8km/presentation/ihub-interior.json).
The `london-ihub-interior-20261122` snapshot includes this object as `scene.interior`
and declares both losslessly compressed GLBs in its checksum inventory.

## Cosmos3-Super recordings

The top-bar Cosmos3-Super button opens a video dialog with Video generation and Text modification recordings. These are recorded model experiments, not an online inference service. Video generation opens directly on three side-by-side landmark comparisons from retained November 20 renders. Text modification presents two consecutive, accelerated edits using actual November 25 native reasoner batch outputs: lower/cream and raise/slate blue, followed by Undo back to the original scene. A third model attempt to restore height returned an incorrect absolute scale and was excluded after intent validation. Provenance is available in collapsed recording details rather than an introductory title card. Videos load on demand, are excluded from the required offline download, and stop when the dialog closes. Hashes and provenance are in `site/viewer/demos/provenance.json`.

### Desktop city exploration

The full website has an optional **Explore · WASD** control. WASD moves horizontally, dragging looks around, Q/E moves down/up outdoors, and Shift accelerates city traversal. Speed scales with altitude. Escape returns to orbit controls at the current pose; selecting a widget restores its normal camera transition. Widget data and playback remain independent of camera navigation. Typing in controls, changing focus, hiding the tab or losing window focus clears movement. Light mode and the separate mobile website are unchanged.

Inside the visible I-HUB layer, movement stays on the current floor at 1.6 m/s. Short swept head/torso/foot rays against retained visible geometry block walls and furnishings, including back faces, with a 0.3 m forward margin. This is conservative navigation assistance, not a watertight character physics solver: no stairs, gravity, sliding or automatic door opening. City exteriors and Tube stations use free camera movement rather than city-wide collision checks. Outdoor height is clamped above the terrain; terrain is sampled from the existing presentation dataset.

## Local recorded Health view

The [opt-in local Health view](../model/healthy_route/LOCAL_CITY.md) reuses the city renderer and selected-widget timeline. It supports recorded playback, explicit endpoint calculation, scenario start time, 60× speed, focus/follow walker, roadside crossing lamps and clearly labelled estimated inputs. It only loads on loopback with `health=local`; public widget behavior and native field clocks are unchanged. Model computation runs through registered Methods, never inside the renderer. Display parameters belong to the Scenario experiment.

The public Health widget replays a declared synthetic South Kensington result in the shared city scene. It uses the shared playback controls and compact model card; route calculation remains a local-only capability. See [Health usage and limits](../model/healthy_route/LOCAL_CITY.md).

The public Health replay shows its recorded assessment in the existing collapsible model card, synchronized with the shared timeline. See [Health assessment presentation](docs/widget-model-cards.md#health-assessment-card).

The public landing page offers London and the external [White City Indoor presentation](https://canopy-world.github.io/canopy/viewer/scenes/white_city_indoor/).
The latter uses the shared scientific Viewer shell with the public widget controls.
Its [presentation profile](../scenario/white_city_indoor/presentation/public-view.json) pins the office snapshot inventory.
Only the selected layout, field plane or recording is fetched. Each resource is checked against its published SHA-256 before display.
Ventilation uses six saved instants and the retained horizontal and vertical sections. Between samples the previous saved field remains visible.
Acoustics displays qualified 2 m reconstruction cells on either saved height, or accumulated recorded sound paths on the survey clock.
Flight replay interpolates the recorded ENU keys for each aircraft on the separate final-snapshot mission clock.
Overview automatically plays the aircraft mission at 12× speed with the illustrative office activity looping at its authored speed. Pause and seek control both. Reduced-motion preferences start the overview paused. Colored quadcopter symbols mark recorded positions and have illustrative dimensions and orientation.
The six ventilation quantities have separate tabs with section and coordinate controls.

Layout studio is a scripted local agent demonstration. It isolates a pantry-area cutaway of the concept office and stages editable proposal furniture there. Choose a preset, edit its English command and apply it, or play the five-step sequence. The editor supports table and chair shapes, named colors, cardinal moves in metres and percentage scaling. The kitchen preset adds a stone serving island, walnut cabinets, a glazed backsplash and brass pendants. Undo and Reset affect the in-memory proposal. Switching views restores the original scientific scene. Edits last until the page reloads.

The White City Indoor Health tab lets users follow any of six illustrative people on one 30-minute clock by clicking the person, their letter badge, or the corresponding card button. Environment samples are recorded every second. The card holds the last five-minute breathing prediction and labels its sample time. The scene profile pins the six-person Scenario data snapshot revision, SHA-256 and office-to-corridor transform. The browser reads the recording only when Health is selected. See the [source and attribution notes](https://github.com/dodgykid101/indoor/blob/4396882365350f1104b547f99fc286a711abafd5/NOTICES.md).
