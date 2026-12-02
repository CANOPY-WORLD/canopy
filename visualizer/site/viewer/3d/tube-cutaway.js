import * as THREE from 'three';
import {createStationGroundBorder} from './station-ground-border.js';

// A presentation cutaway through the city around the selected representative platform.
// Source geometry and elevations stay untouched; previous material clipping is restored on exit.
export function createTubeCutaway(scene) {
  let active = null;
  const border = createStationGroundBorder();
  const saved = new Map();
  const restore = () => {
    border.restore();
    for (const [material, old] of saved) {
      material.clippingPlanes = old.planes; material.clipIntersection = old.intersection; material.needsUpdate = true;
    }
    saved.clear(); active = null;
  };
  return {
    set(platform, showGroundBorder, roadEdgeMode, groundMargins = null) {
      if (platform === active) return;
      restore();
      if (!platform) return;
      active = platform; platform.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(platform).expandByScalar(2);
      const groundMaterials = new Set();
      if (showGroundBorder) {
        const ground = scene.getObjectByName('corridor_context')?.getObjectByName('vector_landscape');
        for (const mesh of ground?.children ?? []) {
          if (mesh.isMesh) for (const material of [].concat(mesh.material)) groundMaterials.add(material);
        }
      }
      if (groundMargins) {
        const landscape = scene.getObjectByName('corridor_context')?.getObjectByName('vector_landscape');
        scene.traverse(mesh => {
          if (mesh.isMesh && mesh.parent !== landscape) {
            for (const material of [].concat(mesh.material)) groundMaterials.delete(material);
          }
        });
      } else {
        for (const material of groundMaterials) border.add(material);
      }
      const roadMaterials = new Set();
      if (roadEdgeMode) {
        const roads = scene.getObjectByName('Terrain-draped ordinary roads and source elevated structures');
        for (const child of roads?.children ?? []) {
          if (child.isMesh && !child.name) roadMaterials.add(child.material);
        }
        if (roadEdgeMode === 'background') {
          for (const material of roadMaterials) border.add(material);
        }
      }
      const planes = [new THREE.Plane(new THREE.Vector3(1,0,0),-box.max.x), new THREE.Plane(new THREE.Vector3(-1,0,0),box.min.x),
        new THREE.Plane(new THREE.Vector3(0,0,1),-box.max.z), new THREE.Plane(new THREE.Vector3(0,0,-1),box.min.z),
        new THREE.Plane(new THREE.Vector3(0,-1,0),box.min.y)];
      // Restore the original road at its source height only in
      // the clearance around the station. Keep its underside cut plane.
      const roadPlanes = roadEdgeMode === 'surface' ? planes.map((plane, i) => {
        const copy = plane.clone();
        if (i < 4) copy.constant += 1.95;
        return copy;
      }) : planes;
      const groundPlanes = groundMargins ? planes.map((plane, i) => {
        const copy = plane.clone();
        if (i < 4) copy.constant += 2 - groundMargins[i];
        return copy;
      }) : planes;
      for (const root of scene.children) if (root !== platform) root.traverse(object => {
        if (!object.isMesh) return;
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (!material || saved.has(material)) continue;
          saved.set(material, {planes: material.clippingPlanes, intersection: material.clipIntersection});
          material.clippingPlanes = roadMaterials.has(material) ? roadPlanes : groundMaterials.has(material) ? groundPlanes : planes; material.clipIntersection = true; material.needsUpdate = true;
        }
      });
    },
    get active() { return Boolean(active); },
    dispose: restore,
  };
}
