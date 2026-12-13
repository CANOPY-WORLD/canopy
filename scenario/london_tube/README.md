# London Tube

[Open London Tube](https://canopy-world.github.io/canopy-scenario-london-tube/) to browse the network, visit a platform or follow an illustrative passenger journey. Its standalone page loads station models and replay records on demand.

The [publication reference](publication.json) pins the historical snapshot. The [public view](presentation/public-view.json) selects the independent website as the catalog destination. The [locked inventory](data/manifest.json) covers 436 files. Full payloads and asset credits live in the [data repository](https://github.com/CANOPY-WORLD/canopy-scenario-london-tube).

This public Scenario has no registered scientific Assets or runnable Methods. The historical renderer interprets the original platform transforms, adjusted service times and passenger legs. The source repository documents modelling assumptions and credits.

## Street and building context

In the network overview, the standalone page combines the Imperial Corridor building model, terrain grid and recorded street lanes with the historical rail viewer. All three surface resources come from the public `london-compact-20261122` snapshot. The Tube terrain crop and the corridor grid agree on all 61,509 overlapping samples. The display applies the source glTF transforms and terrain height to buildings, uses recorded ENU heights for street lanes, and draws the railway as a cutaway over the surface. Platform close-ups retain their station-local geometry.

The [surface module](../../visualizer/src/visualization/viewer/tube-surface.mjs) owns this display behavior. The standalone site ships the same module under `viewer/` beside its checksum-pinned resource profile. Refresh that copy when changing the shared implementation.
