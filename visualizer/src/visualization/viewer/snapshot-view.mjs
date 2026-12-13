// A presentation adapter for the office-floor scientific export.
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {assetURL} from '../shared/time.mjs';

async function verified(url, hash, signal, redirect = 'follow') {
  const response = await fetch(url, {signal, credentials: 'omit', redirect});
  if (!response.ok) throw Error(`Cannot load ${url}: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (actual !== hash) throw Error('Snapshot checksum mismatch: ' + url);
  return bytes;
}
const parse = bytes => JSON.parse(new TextDecoder().decode(bytes));
const fields = {speed:'Speed (m/s)', temperature:'Temperature (°C)', humidity:'Humidity (%)',
  co2:'CO₂ (ppm)', q:'Q (s⁻²)', vorticity:'Vorticity (s⁻¹)'};

export function samplePosition(keys, t) {
  if (!keys.length || t < keys[0][0] || t > keys.at(-1)[0]) return null;
  let lo = 0, hi = keys.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (keys[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = keys[lo], b = keys[lo + 1];
  if (!b || a[0] === t) return a.slice(1, 4);
  const weight = (t - a[0]) / (b[0] - a[0]);
  return a.slice(1, 4).map((value, i) => value + weight * (b[i+1] - value));
}

function color(value, min, max) {
  const unit = THREE.MathUtils.clamp((value-min)/(max-min || 1), 0, 1);
  return new THREE.Color().setHSL((1-unit)*0.66, 0.82, 0.55);
}

function clear(group) {
  group.traverse(object => {
    object.geometry?.dispose();
    object.material?.map?.dispose();
    object.material?.dispose();
  });
  group.clear();
}

// A display symbol, independent of the simulated aircraft footprint.
function aircraftMarker(tint) {
  const marker = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({color:tint,depthTest:false});
  const body = new THREE.Mesh(new THREE.BoxGeometry(.28,.14,.44),material);
  marker.add(body);
  for (const angle of [Math.PI/4,-Math.PI/4]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.05,.07,.08),material);
    arm.rotation.y = angle;
    marker.add(arm);
  }
  for (const x of [-.37,.37]) for (const z of [-.37,.37]) {
    const rotor = new THREE.Mesh(new THREE.TorusGeometry(.21,.045,6,18),material);
    rotor.rotation.x = Math.PI/2;
    rotor.position.set(x,.08,z);
    marker.add(rotor);
  }
  marker.traverse(object => {object.renderOrder = 2;});
  return marker;
}

function selector(label, entries, change) {
  const input = document.createElement('select');
  input.setAttribute('aria-label', label);
  for (const [value, text] of entries) input.add(new Option(text, value));
  input.onchange = () => change(input.value);
  document.querySelector('#tabs').append(input);
  return input;
}

export async function mountSnapshot({scene, renderer, camera, controls, fitBounds, clock, invalidate, signal}) {
  const response = await fetch(document.body.dataset.profile, {signal});
  if (!response.ok) throw Error('Cannot read the scene configuration');
  const profile = await response.json();
  document.title = 'CANOPY · ' + profile.title;
  const inventory = parse(await verified(assetURL(profile.base,'manifest.json'), profile.manifestSHA256, signal));
  if (inventory.snapshot !== profile.snapshot || inventory.representation !== 'white-city-office-scientific-export')
    throw Error('Unsupported scientific snapshot');
  const records = new Map(inventory.files.map(file => [file.path, file]));
  const read = (path, signal) => {
    if (!records.has(path)) throw Error('Undeclared snapshot file: '+path);
    return verified(assetURL(profile.base,path), records.get(path).sha256, signal);
  };
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(await read(profile.geometry, signal), '');
  scene.add(gltf.scene);
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const activity = gltf.animations[0];
  const box = new THREE.Box3().setFromObject(gltf.scene);
  fitBounds({min:[box.min.x,-box.max.z,box.min.y],max:[box.max.x,-box.min.z,box.max.y]});

  const overlay = new THREE.Group();
  scene.add(overlay);
  const status = document.querySelector('#status'), tabs = document.querySelector('#tabs');
  let active, controller, seek = () => {};
  const card = document.querySelector('#model-card');
  if (profile.ventilationCredit) {
    card.querySelector('summary').textContent = profile.ventilationCredit.model;
    card.querySelector('[data-credit]').textContent = profile.ventilationCredit.credit;
  }
  const buttons = new Map();
  const cache = new Map();
  const layoutSession = {history:[]};
  async function json(path, signal) {
    if (!cache.has(path)) cache.set(path, parse(await read(path, signal)));
    return cache.get(path);
  }
  function report(error) {
    if (error.name !== 'AbortError') status.textContent = error.message + ' · Select the view to retry.';
  }
  async function select(name) {
    controller?.abort();
    controller = new AbortController();
    const local = controller.signal;
    mixer.stopAllAction();
    active = name;
    card.hidden = !(profile.ventilationCredit && Object.hasOwn(fields,name));
    seek = () => {};
    clock(0,0,1);
    clear(overlay);
    tabs.querySelectorAll('select').forEach(node => node.remove());
    for (const [key, button] of buttons) {
      button.classList.toggle('active', key === name);
      button.setAttribute('aria-pressed', String(key === name));
    }
    status.textContent = 'Loading ' + name + '…';
    invalidate();
    try {
      if (name === 'Overview') {
        const {mission} = await json(profile.flight,local);
        local.throwIfAborted();
        const playbackRate = 12;
        if (activity) mixer.clipAction(activity).reset().play();
        const craft = mission.aircraft.map(({keys}, i) => {
          const marker = aircraftMarker(color(i,0,mission.aircraft.length));
          overlay.add(marker);
          return {keys,marker};
        });
        seek = t => {
          // Illustrative walking repeats at its authored speed on the accelerated mission clock.
          if (activity) mixer.setTime((t / playbackRate) % activity.duration);
          for (const {keys,marker} of craft) {
            const point = samplePosition(keys,t);
            marker.visible = Boolean(point);
            if (point) marker.position.set(point[0],point[2],-point[1]);
          }
        };
        clock(0,mission.durationS,playbackRate,true);
        seek(0);
      } else if (name === 'Health') {
        const config = profile.healthReplay;
        const {mountHealth} = await import('./health-replay.mjs');
        const url = new URL(config.url,location.href);
        if (url.origin !== location.origin && (url.protocol !== 'https:' || url.username || url.password ||
            !/^[0-9a-f]{40}$/.test(config.sourceRevision) || !url.pathname.split('/').includes(config.sourceRevision)))
          throw Error('Health recording must use a pinned HTTPS revision');
        const recording = parse(await verified(url,config.sha256,local,'error'));
        local.throwIfAborted();
        seek = mountHealth({recording,config,camera,controls,overlay,signal:local,invalidate});
        clock(0,recording.duration_s,12,true);
        seek(0);
      } else if (name === 'Layout studio') {
        const {openLayoutDemo} = await import('./layout-demo.mjs');
        local.throwIfAborted();
        const close = openLayoutDemo({scene,office:gltf.scene,renderer,camera,controls,
          anchor:profile.layoutProposal.anchorENU,invalidate,session:layoutSession});
        local.addEventListener('abort',close,{once:true});
      } else if (name === 'Acoustics') {
        const result = await json(profile.acoustic,local);
        local.throwIfAborted();
        const slices = [result.field,result.officeField];
        const draw = () => {
          clear(overlay);
          const slice = slices[Number(height.value)];
          const cells = slice.cells.filter(cell => cell.qualified);
          const values = cells.map(cell => cell.recovered[metric.value]);
          const min = Math.min(...values), max = Math.max(...values);
          cells.forEach((cell,i) => {
            const tile = new THREE.Mesh(new THREE.PlaneGeometry(2,2),
              new THREE.MeshBasicMaterial({color:color(values[i],min,max),side:THREE.DoubleSide,depthTest:false}));
            tile.rotation.x = -Math.PI/2;
            tile.position.set(cell.x,slice.heightM,-cell.y);
            tile.renderOrder = 2;
            overlay.add(tile);
          });
          invalidate();
        };
        const height = selector('Reconstruction height',slices.map((s,i)=>[i,s.heightM+' m']),draw);
        const metric = selector('Recovered quantity',[['T','Recovered °C'],['speed','Recovered m/s']],draw);
        selector('Acoustic view',[['estimate','Reconstruction'],['pulses','Recorded sound paths']],mode=>{
          seek = () => {};
          clock(0,0,1);
          height.hidden = metric.hidden = mode === 'pulses';
          if (mode === 'estimate') { draw(); return; }
          clear(overlay);
          const pulses = [...result.pulses].sort((a,b)=>a.timeS-b.timeS);
          const vertices = [];
          for (const pulse of pulses) {
            for (const [x,y,z] of [pulse.sourceXYZ,pulse.receiverXYZ]) vertices.push(x,z,-y);
          }
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
          const lines = new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color:0x63dfcd,depthTest:false}));
          lines.renderOrder = 2;
          overlay.add(lines);
          seek = t => geometry.setDrawRange(0,2*pulses.filter(pulse=>pulse.timeS<=t).length);
          clock(0,result.mission.durationS,12);
          seek(0); invalidate();
        });
        draw();
      } else if (Object.hasOwn(fields,name)) {
        const path = profile.ventilation;
        const [grid,times] = await Promise.all(['grid.json','times.json'].map(file=>json(path+file,local)));
        local.throwIfAborted();
        let index = 0, pending;
        const last = times.length-1;
        const planeFiles = [...records.keys()].filter(file => file.startsWith(path));
        const originAxis = {h:2,ew:1,ns:0};
        const level = k => grid.origin[originAxis[axis.value]]+grid.spacing*(k+.5);
        function updateCuts() {
          const prefix = index === last ? path : path+'t'+times[index].step+'/';
          const start = prefix+axis.value+'-';
          const cuts = planeFiles.filter(file=>file.startsWith(start))
            .map(file=>Number(file.slice(start.length).split('.')[0])).sort((a,b)=>a-b);
          const previous = height.options.length ? Number(height.value) : 29;
          height.replaceChildren(...cuts.map(k=>new Option(level(k).toFixed(3)+' m',k)));
          height.value = String(cuts.reduce((a,b)=>Math.abs(a-previous)<=Math.abs(b-previous)?a:b));
        }
        const draw = async () => {
          pending?.abort();
          pending = new AbortController();
          const request = AbortSignal.any([local,pending.signal]);
          const k = Number(height.value), field = name, t = times[index];
          const file = path+(index === last?'':'t'+t.step+'/')+axis.value+'-'+k+'.bin.zlib';
          clear(overlay); invalidate();
          status.textContent = 'Loading ventilation slice…';
          try {
            const packed = await read(file,request);
            const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate'));
            const raw = await new Response(stream).arrayBuffer();
            request.throwIfAborted();
            const side = 512, horizontal = axis.value === 'h';
            const rows = horizontal ? side : grid.extent.h[1]-grid.extent.h[0]+1;
            const count = side*rows;
            if (raw.byteLength !== count*(2*grid.fieldOrder.length+8)) throw Error('Invalid ventilation plane size');
            const codes = new Uint16Array(raw,grid.fieldOrder.indexOf(field)*count*2,count);
            const rgba = new Uint8Array(count*4);
            const [lo,hi] = t.domains[field], [low,high] = grid.bounds[field];
            const lut = Array.from({length:256},(_,i)=>color(i,0,255).toArray().map(x=>Math.round(x*255)));
            for (let i=0;i<count;i++) {
              if (codes[i] === 65535) continue;
              const v = lo+(hi-lo)*codes[i]/65534;
              rgba.set(lut[Math.round(255*THREE.MathUtils.clamp((v-low)/(high-low),0,1))],4*i);
              rgba[4*i+3]=205;
            }
            const texture = new THREE.DataTexture(rgba,side,rows);
            texture.needsUpdate = true;
            const span = side*grid.spacing;
            const plane = new THREE.Mesh(new THREE.PlaneGeometry(span,rows*grid.spacing),
              new THREE.MeshBasicMaterial({map:texture,transparent:true,depthTest:false,side:THREE.DoubleSide}));
            const east = grid.origin[0]+span/2, north = grid.origin[1]+span/2;
            const up = grid.origin[2]+grid.spacing*(grid.extent.h[0]+rows/2);
            if (horizontal) {
              plane.rotation.x = -Math.PI/2;
              plane.position.set(east,level(k),-north);
            } else if (axis.value === 'ew') {
              plane.position.set(east,up,-level(k));
            } else {
              plane.rotation.y = Math.PI/2;
              plane.position.set(level(k),up,-north);
            }
            plane.renderOrder = 2;
            clear(overlay); overlay.add(plane);
            status.textContent = '';
            invalidate();
          } catch (error) { if (!request.aborted) { clear(overlay); invalidate(); report(error); } }
        };
        const axis = selector('Section orientation',[['h','Horizontal'],['ew','East–west'],['ns','North–south']],()=>{
          updateCuts(); void draw();
        });
        const height = selector('Section coordinate',[],draw);
        updateCuts();
        seek = seconds => {
          const next = times.findLastIndex(t=>t.minutes*60 <= seconds);
          if (next >= 0 && next !== index) {index = next; updateCuts(); void draw();}
        };
        clock(times[0].minutes*60,times[last].minutes*60,60);
        await draw();
        return;
      }
      status.textContent = '';
      invalidate();
    } catch (error) { if (!local.aborted) report(error); }
  }
  for (const name of ['Overview',...(profile.healthReplay ? ['Health'] : []),...(profile.layoutProposal ? ['Layout studio'] : []),...Object.keys(fields),'Acoustics']) {
    const button = document.createElement('button');
    button.className = 'tab';
    button.textContent = fields[name] || name;
    button.onclick = () => select(name);
    tabs.append(button);
    buttons.set(name,button);
  }
  signal.addEventListener('abort',()=>{controller?.abort();clear(overlay);},{once:true});
  const requested=new URLSearchParams(location.search).get('view');
  await select(requested==='health' && profile.healthReplay ? 'Health' : requested==='layout' && profile.layoutProposal ? 'Layout studio' : 'Overview');
  return {seek(t) { if (active) seek(t); }};
}
