// Companion module for the historical Tube viewer's line-overview interface.
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createLineOverview as railOverview} from 'tube/rail-overview';

async function resource(base, entry) {
  const response = await fetch(new URL(entry.path, base), {credentials: 'omit', signal: AbortSignal.timeout(60000)});
  if (!response.ok) throw Error(`${entry.path}: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  if (bytes.byteLength !== entry.bytes || hex !== entry.sha256) throw Error(`Snapshot mismatch: ${entry.path}`);
  const blob = new Blob([bytes]);
  return entry.path.endsWith('.gz') ? new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))) : new Response(blob);
}

function terrainSampler(grid) {
  const bytes = Uint8Array.from(atob(grid.z), c => c.charCodeAt(0));
  const samples = new DataView(bytes.buffer);
  if (grid.encoding !== 'int16le-base64' || bytes.length !== grid.nx * grid.ny * 2) throw Error('Invalid terrain grid');
  const height = i => samples.getInt16(i * 2, true);
  return (east, north) => {
    const u = THREE.MathUtils.clamp((east-grid.x0)/grid.dx, 0, grid.nx-1);
    const v = THREE.MathUtils.clamp((north-grid.y0)/grid.dx, 0, grid.ny-1);
    const x = Math.min(Math.floor(u), grid.nx-2), y = Math.min(Math.floor(v), grid.ny-2);
    const k = y*grid.nx+x, fx = u-x, fy = v-y;
    const south = THREE.MathUtils.lerp(height(k), height(k+1), fx);
    const northRow = THREE.MathUtils.lerp(height(k+grid.nx), height(k+grid.nx+1), fx);
    return grid.base_m + grid.scale_m * THREE.MathUtils.lerp(south, northRow, fy);
  };
}

function buildings(root, ground) {
  // Batch the quantized source primitives into one indexed overview draw.
  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse(node => { if (node.isMesh) meshes.push(node); });
  const count = meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
  const positions = new Float32Array(count * 3), colors = new Uint8Array(count * 3);
  const indices = new Uint32Array(meshes.reduce((n, m) => n + m.geometry.index.count, 0));
  const point = new THREE.Vector3(), tint = new THREE.Color();
  const base = new THREE.Color('#75858b');
  let vertex = 0, index = 0;
  for (const mesh of meshes) {
    const src = mesh.geometry.attributes.position;
    tint.copy(mesh.material.color).lerp(base, .77);
    for (let i = 0; i < src.count; i++) {
      point.fromBufferAttribute(src, i).applyMatrix4(mesh.matrixWorld);
      point.y += ground(point.x, -point.z);
      const offset = (vertex + i) * 3;
      point.toArray(positions, offset);
      colors[offset] = Math.round(255*tint.r);
      colors[offset+1] = Math.round(255*tint.g);
      colors[offset+2] = Math.round(255*tint.b);
    }
    for (const sourceIndex of mesh.geometry.index.array) indices[index++] = vertex + sourceIndex;
    vertex += src.count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({vertexColors:true, flatShading:true}));
  mesh.name = 'Corridor buildings';
  return mesh;
}

function lineSegments(records, material, name) {
  const count = records.reduce((n, record) => n + Math.max(0, record.shape.length - 1), 0);
  const coords = new Float32Array(count * 6);
  let offset = 0;
  for (const {shape} of records) {
    for (let i=1; i<shape.length; i++) {
      for (let j=i-1; j<=i; j++) {
        const [east,north,height] = shape[j];
        coords[offset++] = east; coords[offset++] = height; coords[offset++] = -north;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(coords,3));
  const lines = new THREE.LineSegments(geometry, material);
  lines.name = name;
  return lines;
}

async function loadSurface() {
  const profile = await fetch(new URL('surface.json', import.meta.url));
  if (!profile.ok) throw Error(`Surface profile: HTTP ${profile.status}`);
  const {base_url, assets} = await profile.json();
  const [model, roads, dem] = await Promise.all([
    resource(base_url, assets.buildings).then(r => r.arrayBuffer()).then(b => new GLTFLoader().parseAsync(b,'')),
    resource(base_url, assets.streets).then(r => r.json()),
    resource(base_url, assets.terrain).then(r => r.json()),
  ]);
  const surface = new THREE.Group();
  surface.name = 'Imperial Corridor surface';
  surface.renderOrder = -10;
  const city = buildings(model.scene, terrainSampler(dem.terrain));
  city.renderOrder = 1;
  // Finish the surface pass before drawing subsurface rails, trains and passengers.
  city.frustumCulled = false;
  city.onAfterRender = renderer => renderer.clearDepth();
  const roadMaterial = new THREE.LineBasicMaterial({color: '#81949c'});
  surface.add(lineSegments(roads.lanes, roadMaterial, 'Recorded corridor street lanes'), city);
  return surface;
}

const notice = document.getElementById('surface-status');
notice.textContent = 'Loading corridor streets and buildings…';
const pendingSurface = loadSurface().catch(error => {
  notice.textContent = 'Surface geometry unavailable. Reload to retry.';
  console.warn('Corridor surface:', error);
  return null;
});

export function createLineOverview(data, group) {
  const overview = railOverview(data, group);
  const highlights = group.children.filter(child => child.name.startsWith('selected-route-'));
  function select(id) {
    overview.select(id);
    if (!id) for (const route of highlights) route.visible = true;
  }
  select(null);

  // The paused viewer draws on demand. Capture its renderer once so a late
  // surface can request one frame without moving the camera or starting a clock.
  const rails = group.getObjectByName('network-rails');
  // The historical overview draws named routes, substituting fitted train paths
  // for Piccadilly. Retain the source track shapes omitted by that selection.
  const otherTracks = data.net.tracks.filter(track =>
    track.lines.every(line => line === 'piccadilly')
  );
  group.add(lineSegments(otherTracks, rails.material, 'Additional recorded tracks'));
  const previous = rails.onAfterRender;
  let repaint;
  rails.onAfterRender = function(renderer, scene, camera, ...args) {
    rails.onAfterRender = previous;
    previous.call(this, renderer, scene, camera, ...args);
    repaint = () => renderer.render(scene, camera);
  };
  pendingSurface.then(surface => {
    rails.onAfterRender = previous;
    if (!surface) return;
    group.add(surface);
    notice.hidden = true;
    if (group.visible) repaint?.();
  });
  return {select};
}
