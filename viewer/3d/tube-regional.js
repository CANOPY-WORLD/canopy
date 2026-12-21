// London Tube · regional data path. Where the Scenario's `underground` entry declares checksummed rail files, the London
// Tube view is served from the Scenario's own data in place of the pinned four-station source: "Network overview" is the
// corridor network with its scheduled trains on a service clock (tube-service.js), and, where `underground.stations`
// declares a station file, the menu lists every built station (tube-stations.js). The object returned has the interface
// of the layer of tube-layer.js (stations, selection, select, journey, platform, pose, setVisible, dispose), so the
// controller treats both alike. Selecting a station is asynchronous here: the station file is fetched on the first
// choice and one station is built at a time; select() then returns a promise. Every station uses the same locate-and-enter platform journey.
import * as THREE from 'three';
import {geometrySHA} from './station-detail-profiles.js';
import {createCameraJourney} from './camera-journey.mjs';
import {createTubeService} from './tube-service.js';
import {loadTubeStations, prepareSavedStations} from './tube-stations.js';
import {createTubeCutaway} from './tube-cutaway.js';

export async function createRegionalTubeLayer({scene, camera, config, url, signal}) {
  const cutaway = createTubeCutaway(scene);
  const service = await createTubeService({scene, config, url, signal});
  const declared = config.stations, dir = config.dir.replace(/\/?$/, '/');
  const stationsConfig = declared?.file && declared.list?.length ? {source: url(dir + declared.file), sha256: config.files?.[declared.file]?.sha256, list: declared.list} : null;
  const stations = (stationsConfig?.list ?? []).map(([id, label]) => ({id, label}));
  const overview = () => ({pose: service.pose, journey: createCameraJourney([{time: 2.6, position: service.pose.pos.toArray(), target: service.pose.target.toArray()}])});
  let catalog = null, loading = null, chosen = null, selection = 'network', pending = null, visible = false, current = overview();
  let prepared, attempted = false;
  const lifetime = new AbortController();
  function prepareOnFirstVisit() {
    if (attempted || !stationsConfig || catalog || loading) return;
    attempted = true;
    // Continue showing the network while the downloaded bytes are decoded.
    prepared = prepareSavedStations(stationsConfig,lifetime.signal).catch(() => null);
  }
  // A choice may arrive while a deliberate picker interaction is still preparing
  // the catalog. All callers share this load, including its integrity check.
  function readCatalog() {
    if (catalog) return Promise.resolve(catalog);
    if (!loading) {
      loading = loadTubeStations({config: stationsConfig, signal: lifetime.signal, prepared})
        .then(result => {
          lifetime.signal.throwIfAborted();
          catalog = result;
          prepared = null;
          return result;
        })
        .finally(() => { loading = null; });
    }
    return loading;
  }
  function prepareChoice() {
    if (visible && stationsConfig && !catalog && !loading) {
      // There is no selected station on which to report errors yet.
      // A failed preparation leaves the next selection free to retry.
      readCatalog().catch(() => {});
    }
  }
  let savedBackground, skyActive = false;
  const sky = new THREE.Color(0xb9d7e8);
  const updateSky = on => {
    if (on && !skyActive) { savedBackground = scene.background; scene.background = sky; skyActive = true; }
    else if (!on && skyActive) { scene.background = savedBackground; skyActive = false; }
  };
  const isNetwork = () => selection === 'network';
  const groundBorderStations = new Set(["940GZZLUBSC", "940GZZLUBWT", "940GZZLUEAN", "940GZZLUERC", "940GZZLUFBY", "940GZZLUGHK", "940GZZLUGPS", "940GZZLUHSC", "940GZZLUHSD", "940GZZLUHSN", "940GZZLUHSK", "940GZZLUKSL", "940GZZLULAD", "940GZZLULRD", "940GZZLUPAH", "940GZZLUPSG", "940GZZLUQPS", "940GZZLURVP", "940GZZLURYO", "940GZZLUSBM", "940GZZLUSSQ", "940GZZLUSFB", "940GZZLUTNG", "940GZZLUWBN", "940GZZLUWKN", "940GZZLUWSP", "940GZZLUWCY", "940GZZLUWJN", "940GZZLUWLA", "940GZZLUGPK", "940GZZLUKOY"]);
  const roadBorderModes = new Map([
    ['940GZZLUBSC', 'background'], ['940GZZLURVP', 'surface'],
    ['940GZZLUWCY', 'background'], ['940GZZLUWKN', 'background'],
    ['940GZZLUSFB', 'background'], ['940GZZLUGPS', 'background'],
  ]);
  function apply() {
    const inStation = visible && !isNetwork();
    updateSky(inStation && chosen?.station.environment === 'open');
    const platform = inStation ? chosen?.group : null;
    if (platform && catalog?.sha256 === geometrySHA) {
      const margins = selection === '940GZZLUWSP' ? [0.05, 1, 0.05, 0.5] : null;
      cutaway.set(platform, groundBorderStations.has(selection), roadBorderModes.get(selection), margins);
    } else {
      cutaway.set(platform);
    }
    service.setVisible(visible && isNetwork());
    chosen?.setVisible(inStation);
  }
  const show = (layer, transfer) => { current.journey.playing = false; selection = layer.station.id; layer.frameView(camera, transfer); current = {platform: {station: layer.station.name, station_id: layer.station.id}, pose: layer.pose, journey: layer.journey ?? createCameraJourney([{time: 1.8, position: layer.pose.pos.toArray(), target: layer.pose.target.toArray()}])}; apply(); };
  return {
    regional: true, group: service.group, network: service.group, service, stations, source: 'Scenario data',
    get stationData() { return catalog; }, get station() { return selection === 'network' ? null : chosen?.station ?? null; },
    get networkView() { return isNetwork(); },
    get cutawayActive() { return cutaway.active; },
    get alone() { return false; },
    get entry() { return null; },
    get stationGroup() { return chosen?.group ?? null; },
    get selection() { return selection; }, get journey() { return current.journey; }, get platform() { return current.platform ?? null; }, get pose() { return current.pose; },
    prepareChoice,
    select(id) {
      pending?.abort(); pending = null;
      if (id === 'network') { current.journey.playing = false; selection = 'network'; current = overview(); apply(); return undefined; }
      if (!stations.some(station => station.id === id)) throw Error('Unknown Tube view: ' + id);
      if (chosen?.station.id === id) { show(chosen, false); return undefined; }
      const own = pending = new AbortController();
      return (async () => {
        // A failed fetch of the station file is not kept: the next choice tries again.
        await readCatalog();
        own.signal.throwIfAborted();
        for (const station of stations) station.label = catalog.stations.find(item => item.id === station.id)?.label ?? station.label;
        const layer = await catalog.build(scene, id, own.signal);
        if (own.signal.aborted) { layer.dispose(); own.signal.throwIfAborted(); }
        if (pending === own) pending = null;
        const transfer = selection !== 'network' && selection !== id;
        chosen?.dispose(); chosen = layer; show(layer, transfer);           // one station is in the scene at a time
      })();
    },
    /**
     * Recompute the view on screen for the camera as it stands (a resize, or coming back to London Tube). Unlike
     * select(), this leaves a station that is still loading alone; that station is fitted to the camera when it arrives.
     */
    refit() { if (selection === 'network') { current.journey.playing = false; current = overview(); } else if (chosen) show(chosen); },
    setVisible(on) { visible = on; apply(); if (on && isNetwork()) prepareOnFirstVisit(); },
    dispose() { lifetime.abort(); prepared = null; pending?.abort(); updateSky(false); cutaway.dispose(); chosen?.dispose(); service.dispose(); },
  };
}
