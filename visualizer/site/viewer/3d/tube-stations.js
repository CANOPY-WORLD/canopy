const measuredNetworkApproaches = {"940GZZLUBSC": [4, 0], "940GZZLUERB": [4, -4], "940GZZLUERC": [4, 0], "940GZZLUGTR": [4, -8], "940GZZLUHPC": [4, -4], "940GZZLUKNB": [4, -4], "940GZZLUKPK": [4, -4], "940GZZLULAD": [4, 0], "940GZZLULRD": [4, 0], "940GZZLUMVL": [4, -4], "940GZZLUNHG": [4, -4], "940GZZLUPAC": [4, -4], "940GZZLURGP": [4, -4], "940GZZLUSJW": [4, -4], "940GZZLUSKS": [4, -4], "940GZZLUVIC": [4, -4], "940GZZLUWJN": [4, 0], "940GZZLUWKA": [4, -4], "940GZZLUWLA": [4, 0]};
// London Tube · any built station, from the geometry-only station file that the scene's `underground.stations` declares.
//
// The file has the container and the fields of the platform source that tube-layer.js reads (window.PILOT_GZ: base64 of
// gzip of JSON; pilot.platforms, assets.shells, assets.links), plus roofs, static platforms and a station list with a
// camera pose per station. It carries no trains, passengers or timetable. It is part of the Scenario data, is fetched
// through the scene's routed URLs only when a station is first chosen, and is checked against the SHA-256 the scene
// declares before it is decoded; it is read as data and never executed.
// Station interiors, stairs, ways out and roofs are representative and assumed, not surveyed.
import * as THREE from 'three';
import {geometrySHA} from './station-detail-profiles.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createCameraJourney} from './camera-journey.mjs';
import {stationView} from './tube-station-view.mjs';
import {platformCamera} from './tube-platform-camera.js';

const portraitNetworkEntries = new Set(["940GZZLUEAN", "940GZZLUGPS", "940GZZLUHSN", "940GZZLUHPC", "940GZZLUKNB", "940GZZLURGP", "940GZZLUSSQ", "940GZZLUSFB", "940GZZLUTNG", "940GZZLUVIC", "940GZZLUWJN"]);
const earlyOutdoorStations = new Set(['940GZZLUPAH', '940GZZLURYO', '940GZZLUWSP', '940GZZLUHSK', '940GZZLUKOY', '940GZZLURVP']);
const wideAisleStations = new Set(['940GZZLULGT', '940GZZLUMBA']);
const shelteredNetworkEntries = new Set(['940GZZLUBND', '940GZZLUMYB', '940GZZLUQWY', '940GZZLUSBC', '940GZZLUGPK']);

// On these measured approaches the general oblique view is hidden by the city.
const wideSheltered = new Set(["940GZZLUHPK", "940GZZLUKPK", "940GZZLUNHG"]);
const narrowSheltered = new Set(["940GZZLUHPK", "940GZZLULGT", "940GZZLUMBA"]);

function bytes(base64) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(base64);
  const binary = atob(base64);
  const result = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) result[i] = binary.charCodeAt(i);
  return result;
}

async function verifyResponse(response, expected, signal) {
  if (!response.ok) throw Error(`Tube stations: HTTP ${response.status}`);
  if (!/^[0-9a-f]{64}$/.test(expected ?? '')) throw Error('Tube stations data has no declared checksum');
  const file = await response.arrayBuffer();
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', file)), b => b.toString(16).padStart(2, '0')).join('');
  if (digest !== expected) throw Error('Tube stations checksum mismatch');
  signal?.throwIfAborted();
  return file;
}

async function decodePayload(file, signal) {
  const encoded = /window\.PILOT_GZ\s*=\s*["']([A-Za-z0-9+/=]+)["']/.exec(new TextDecoder().decode(file))?.[1];
  if (!encoded) throw Error('Unsupported Tube stations wrapper');
  const payload = await new Response(new Blob([bytes(encoded)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  signal?.throwIfAborted();
  return JSON.parse(new TextDecoder().decode(payload));
}

export async function prepareSavedStations(config,signal) {
  // A network-only viewer has nothing to prepare. Never fetch on a cache miss.
  if (!globalThis.caches) return null;
  const saved = await caches.match(config.source);
  if (!saved?.ok) return null;
  const file = await verifyResponse(saved, config.sha256, signal);
  return {digest:config.sha256, data:await decodePayload(file,signal)};
}

export async function loadTubeStations({config, signal, prepared}) {
  // A selection always fetches and verifies its declared source even if a saved copy was decoded.
  const response = await fetch(config.source, {signal, credentials:'omit'});
  const file = await verifyResponse(response, config.sha256, signal);
  const ready = await prepared;
  signal?.throwIfAborted();
  const digest = config.sha256;
  const data = ready?.digest === digest ? ready.data : await decodePayload(file,signal);
  const byId = new Map(data.stations.map(station => [station.id, station]));
  for (const [id] of config.list) if (!byId.has(id)) throw Error(`Tube station ${id} is not in the pinned data`);
  const P = data.pilot.platforms, S = data.pilot.static_platforms ?? [], A = data.assets, SH = A.shells;
  const loader = new GLTFLoader(), parse = async base64 => (await loader.parseAsync(bytes(base64).buffer, '')).scene;

  /** Build one station in the shared scene, hidden. The caller shows it and disposes it. */
  async function build(scene, id, buildSignal) {
    const station = byId.get(id); if (!station) throw Error('Tube station is unavailable');
    const selected = stationView(station, P, S);
    const info = {id: station.id, name: station.name, service: station.service, platforms: station.platforms.length + station.statics.length, viewKind:'platform', environment:selected.kind};
    const group = new THREE.Group(); group.name = `London Tube · ${station.name} (representative station)`; group.visible = false;
    const i=selected.frame, k=selected.staticFrame, record=i!==undefined?P[i]:S[k];
    const frame = new THREE.Group(), [east,north,up]=record.centre_enu;
    frame.position.set(east,up,-north); frame.rotation.y=record.shell_local_x_heading_rad;
    const models=i!==undefined?[SH.bodies[SH.body_of[i]],SH.parts[i],A.links[i],A.roofs?.[i]]:[SH.bodies[SH.static_body_of[k]],SH.static_parts[k]];
    for(const model of await Promise.all(models.filter(Boolean).map(parse)))frame.add(model);
    group.add(frame,new THREE.HemisphereLight(0xffffff,0x777b85,2)); group.updateMatrixWorld(true);
    const resources = new Set();
    group.traverse(o => { if (o.geometry) resources.add(o.geometry); for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) { resources.add(m); for (const v of Object.values(m)) if (v?.isTexture) resources.add(v); } });
    const dispose = () => { group.removeFromParent(); for (const r of resources) r.dispose(); };
    let standing;try{standing=platformCamera(frame);}catch(error){dispose();throw error;}
    const {position,target,audit}=standing, centre=frame.position;
    info.camera=audit;
    info.sourcePlatform=record.id;
    info.hasDeck=false;frame.traverse(o=>{if(/deck(?:_\d+)?$/.test(o.name))info.hasDeck=true;});
    // Classify each selection, including network -> an already-loaded station.
    // Compact portrait optics hide the deep platform for longer behind its street.
    let transferMode = false;
    const useMeasuredApproach = digest === geometrySHA;
    function makeJourney(transfer, aspect){
      if (!useMeasuredApproach) {
        return createCameraJourney([
          {time:3.2,position:[centre.x+60,Math.max(100,centre.y+80),centre.z+100],target:[centre.x,centre.y,centre.z]},
          {time:5.6,position,target}
        ],{safeApproach:true});
      }
      const earlierPortrait = !transfer && aspect < 0.75 && portraitNetworkEntries.has(station.id);
      const compactDeep = transfer && aspect < 0.75 && selected.kind === 'deep';
      // When transferring to a deep platform, enter along its aisle so the station
      // appears before settling at the standing view. Baker Street also has a covered approach.
      const axisTransfer = transfer && selected.kind === 'deep';
      const axisArrival = (!transfer && station.id === '940GZZLUBST') || axisTransfer;
      // Native controls step in tenths of a second; the 2.4 s descent must end on a tick.
      const approach = axisArrival ? 1.1 : transfer ? (compactDeep ? 0.75 : 1.10) : 0.9;
      const stationEye = new THREE.Vector3(...position);
      const direction = new THREE.Vector3(...target).sub(stationEye).normalize();
      // Local entry presentation: approach the model from the side intentionally
      // left open to the viewer. Keep the native standing target at the end.
      const deepCutSide = station.id === '940GZZLUGPK' || station.id === '940GZZLUECT';
      const offset = measuredNetworkApproaches[station.id] ??
        (deepCutSide ? [4,-4] : station.id === '940GZZLUFBY' ? [-6,0] : null);
      if (!transfer && offset) {
        const [along,side] = offset;
        const aisle = stationEye.clone().addScaledVector(direction,along);
        aisle.y += 0.15;
        const approachEye = aisle.clone();
        if (side) approachEye.addScaledVector(direction.clone().cross(new THREE.Vector3(0,1,0)),side);
        const overhead = approachEye.clone(); overhead.y = stationEye.y + 65;
        const aim = aisle.clone().addScaledVector(direction, 25);
        const keys = [
          {time:0.8,position:overhead.toArray(),target:approachEye.toArray()},
          {time:1.3,position:approachEye.toArray(),target:aim.toArray()}
        ];
        if (side) keys.push({time:2.2,position:aisle.toArray(),target:aim.toArray()});
        keys.push({time:5.6,position,target});
        return createCameraJourney(keys,{safeApproach:true,minimumApproach:0.8});
      }
      const wideAisleEntry = !transfer && aspect >= 1 && wideAisleStations.has(station.id);
      // Come to rest facing the direction of travel down the platform aisle.
      const entryEye = stationEye.clone().addScaledVector(direction, wideAisleEntry ? -6 : 4);
      entryEye.y += 0.15;
      const entryTarget = entryEye.clone().addScaledVector(direction, 25);
      // The first overview must come into view promptly even when starting
      // on the full-city map. Spend the saved time exploring the platform.
      const keepFullDuration = !transfer && !axisArrival && (!earlyOutdoorStations.has(station.id) || earlierPortrait);
      const descent = keepFullDuration ? 5.6 - approach : compactDeep ? (axisTransfer ? 1.6 : 1.65) : 2.4;
      if (!transfer && selected.kind === 'deep' && (shelteredNetworkEntries.has(station.id) || wideAisleEntry || (aspect >= 0.75 ? wideSheltered : narrowSheltered).has(station.id))) {
        // Show the station in the surrounding streets before entering the aisle.
        // A long oblique descent hides these station entrances behind the
        // city surface. Keep the standing pose and the overall journey duration.
        const roofView = entryEye.clone().addScaledVector(direction, -13);
        roofView.y = Math.max(centre.y + 50, entryEye.y + 42);
        return createCameraJourney([
          {time: 0.85, position: roofView.toArray(), target: entryEye.toArray()},
          {time: 1.55, position: entryEye.toArray(), target: entryTarget.toArray()},
          {time: 5.6, position, target}
        ], {safeApproach: true, minimumApproach: 0.85});
      }
      return createCameraJourney([
        {time:approach,position:axisArrival ? entryEye.toArray() : [centre.x+60,Math.max(100,centre.y+80),centre.z+100],target:axisArrival ? entryTarget.toArray() : [centre.x,centre.y,centre.z]},
        {time:approach+descent,position,target}
      ],{safeApproach:true,minimumApproach:approach});
    }
    const view={pose:{pos:new THREE.Vector3(...position),target:new THREE.Vector3(...target)},
      journey:makeJourney(false,1)};
    if (buildSignal?.aborted) { dispose(); buildSignal.throwIfAborted(); }
    scene.add(group);
    return {group, station: info, networkLocation: false,
      get journey() { return view.journey; }, get pose() { return view.pose; },
      frameView(camera, transfer) {
        if (!useMeasuredApproach) return;
        if (typeof transfer === 'boolean') transferMode = transfer;
        view.journey = makeJourney(transferMode, camera.aspect);
      }, setVisible(on) { group.visible = on; }, dispose};
  }
  return {stations: data.stations.map(station => ({id: station.id, name: station.name, service: station.service, ...stationView(station, P, S)})), info: data.wrapper, source: config.source, sha256: digest, build};
}
