import {addStreetTrees} from './street-trees.js';
import {enhanceGroundMaterial} from './ground-materials.js';
import {currentTerrain, terrainSurfaceGeometry, addHeightAttribute} from './corridor-terrain.js';
import * as THREE from 'three';
import {treeAssets} from './source-tree-assets.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
// Trees keep their original cell bounds, terrain heights and level-of-detail decisions.
// Submit the selected opaque instances together when their geometry and material match.
function packTreeDraws(scene, vegetation) {
 const lods=vegetation.children.filter(child=>child.isLOD);
 const byGeometry=new Map();
 for (const lod of lods) {
  for (const level of lod.levels) {
   for (const mesh of level.object.children) {
    const material=mesh.material;
    if (!mesh.isInstancedMesh || Array.isArray(material) || material.transparent ||
        !material.depthWrite || mesh.castShadow || mesh.receiveShadow || mesh.instanceColor) continue;
    let byMaterial=byGeometry.get(mesh.geometry);
    if (!byMaterial) byGeometry.set(mesh.geometry,byMaterial=new Map());
    if (!byMaterial.has(material)) byMaterial.set(material,[]);
    byMaterial.get(material).push(mesh);
   }
  }
 }
 const batches=[];
 for (const [geometry,materials] of byGeometry) {
  for (const [material,sources] of materials) {
   if (sources.length<2) continue;
   const count=sources.reduce((sum,mesh)=>sum+mesh.count,0);
   const packed=new THREE.InstancedMesh(geometry,material,count);
   packed.name='Tree instances / '+sources[0].name;
   packed.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
   packed.count=0;
   packed.visible=false;
   packed.frustumCulled=false;
   packed.userData.usesCellTreeMatrices=true;
   vegetation.add(packed);
   for (const mesh of sources) mesh.visible=false;
   batches.push({packed,sources,previous:[],versions:[],selected:[]});
  }
 }
 const matrix=new THREE.Matrix4(),frustum=new THREE.Frustum();
 const original=scene.onBeforeRender;
 scene.onBeforeRender=function(renderer,renderScene,camera,target) {
  original.call(this,renderer,renderScene,camera,target);
  for (let p=vegetation;p;p=p.parent) if (!p.visible) return;
  matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(matrix,THREE.WebGLCoordinateSystem,camera.reversedDepth);
  for (const lod of lods) if(lod.visible && lod.autoUpdate) lod.update(camera);
  for (const batch of batches) {
   const {packed,sources,previous,versions,selected}=batch;
   selected.length=0;
   let changed=false;
   for (const mesh of sources) {
    if (!mesh.parent.visible || !mesh.parent.parent.visible || !mesh.layers.test(camera.layers) ||
        (mesh.frustumCulled && !frustum.intersectsObject(mesh))) continue;
    const i=selected.length;
    selected.push(mesh);
    if (previous[i]!==mesh || versions[i]!==mesh.instanceMatrix.version) changed=true;
   }
   if (!changed && selected.length===previous.length) continue;
   previous.length=versions.length=selected.length;
   let offset=0;
   for (let i=0;i<selected.length;i++) {
    const mesh=selected[i];
    packed.instanceMatrix.array.set(mesh.instanceMatrix.array.subarray(0,mesh.count*16),offset*16);
    previous[i]=mesh;
    versions[i]=mesh.instanceMatrix.version;
    offset+=mesh.count;
   }
   packed.count=offset;
   packed.visible=offset>0;
   if (offset) {
    packed.instanceMatrix.clearUpdateRanges();
    packed.instanceMatrix.addUpdateRange(0,offset*16);
    packed.instanceMatrix.needsUpdate=true;
   }
  }
 };
}

export async function createVectorLandscape({url,onChange,scene}) {
 const base='context/vector_landscape/';
 const get=async p=>{const r=await fetch(url(base+p));if(!r.ok)throw Error(`${p}: ${r.status}`);return r};
 const [meta,source]=await Promise.all([get('manifest.json').then(r=>r.json()),get('source/scene-meta.json').then(r=>r.json())]);
 for(const record of currentTerrain()?.network.streetDetail?.parkFixturePlacements||[]){
  const rows=source.placements[record.kind],current=rows?.[record.index];
  if(!current||record.original.some((v,i)=>v!==current[i]))throw Error('Park Street fixture source changed');
  rows[record.index]=record.target.slice();
 }
 const surface=new THREE.Group(),vegetation=new THREE.Group();surface.name='vector_landscape';vegetation.name='mapped_vegetation';
 await Promise.all(meta.layers.map(async l=>{
  const [original,r]=await Promise.all([get(l.file).then(r=>r.arrayBuffer()),fetch(url('context/terrain/'+(l.name==='unclassified-base'?'unclassified-base-exposed.f32.gz':l.file+'.gz')))]);
  if(!r.ok)throw Error(`Terrain vector surface ${l.name}: ${r.status}`);
  const elevated=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const g=terrainSurfaceGeometry(new Float32Array(elevated));
  const flat=new THREE.BufferGeometry();flat.setAttribute('position',new THREE.BufferAttribute(new Float32Array(original),3));flat.setAttribute('canopyHeight',new THREE.BufferAttribute(new Float32Array(original.byteLength/12),1));flat.computeVertexNormals();
  const mesh=new THREE.Mesh(g,enhanceGroundMaterial(new THREE.MeshStandardMaterial({color:l.color,side:THREE.DoubleSide,roughness:1}),l.name));mesh.name=l.name;addHeightAttribute(mesh,(x,z)=>currentTerrain().sample(x,z));currentTerrain().indexLandFloor(g);mesh.userData.terrainGeometry=g;mesh.userData.flatGeometry=flat;surface.add(mesh);
 }));
 for(const patch of currentTerrain()?.streetMeshes||[]){
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(patch.positions,3));
  geometry.computeVertexNormals();
  const material=new THREE.MeshStandardMaterial({color:patch.color,roughness:.91,side:THREE.DoubleSide});
  if (patch.name === 'Station Approach / approach paving' || patch.name === 'Station Approach / street flags') {
    stationApproachPaving(material, patch.name.endsWith('approach paving'));
  } else if (patch.name === 'Station Approach / upper footway' || patch.name === 'Edensor Gardens / two-wing entrance paving') {
    enhanceGroundMaterial(material, 'stone');
  }
  if ((patch.name === 'Edensor Gardens / south court pavement' || patch.name === 'Edensor Gardens / north court pavement')) enhanceGroundMaterial(material, 'asphalt');
  if (patch.name.startsWith('Park Street / ')) {
    const kind = patch.name.slice('Park Street / '.length);
    enhanceGroundMaterial(material, kind === 'carriageway' ? 'asphalt' : 'stone');
    if (kind === 'footway' || kind === 'kerb' || kind === 'setts') {
      const previous = material.onBeforeCompile;
      const priorKey = material.customProgramCacheKey.bind(material);
      material.onBeforeCompile = (shader, renderer) => {
        previous.call(material, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          vec2 groundOffset=canopySurfacePosition.xz-vec2(3124.065112,-651.327754);
          vec2 ud=vec2(dot(groundOffset,vec2(-.27893709,-.96030938)),dot(groundOffset,vec2(-.96030938,.27893709)));
          bool sideStreet=ud.y>0.8||ud.y< -14.0;
          vec2 flags=(sideStreet?ud.yx:ud)/vec2(${kind==='kerb'?'1.08,6.0':kind==='setts'?'.21,.13':'.88,.57'});
          flags.x+=mod(floor(flags.y),2.0)*.5;
          vec2 gridLine=.5-abs(fract(flags)-.5);
          vec2 width=max(fwidth(flags),vec2(.001));
          vec2 strength=1.0-smoothstep(vec2(.001),width+vec2(.007),gridLine);
          float joint=max(strength.x,${kind==='kerb'?'0.0':'strength.y'});
          float fade=1.0-smoothstep(.13,.34,max(width.x,width.y));
          float flagShade=(canopyHash(floor(flags))-.5)*.13;
          diffuseColor.rgb*=1.0+fade*(flagShade-.27*joint);`);
      };
      material.customProgramCacheKey = () => priorKey()+'|park-flags-'+kind;
    }
  }

  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='Surveyed street section / '+patch.name;
  mesh.userData.terrainGeometry=geometry;
  const empty=new THREE.BufferGeometry();
  empty.setAttribute('position',new THREE.Float32BufferAttribute([],3));
  mesh.userData.flatGeometry=empty;
  surface.add(mesh);
 }
 const kit={rng(seed){let n=Math.floor(seed*2147483648)||1;return ()=>((n=n*16807%2147483647)-1)/2147483646},paintedMaterial(name,w,h,paint,opts){const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;paint(canvas.getContext('2d'),w,h);const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.wrapS=map.wrapT=THREE.RepeatWrapping;map.anisotropy=4;return new THREE.MeshStandardMaterial({map,...opts})}};
 const shares=[.4,.18,.14,.1,.08,.1],heights=[[13,26],[11,20],[10,18],[9,16],[10,19],[8,15]],sets=treeAssets.map(()=>[]);
 const records=meta.registeredStreetTrees||[];
 const registered=new Set(records.map(r=>r.index));
 for(const [index,t] of source.trees.entries()){if(registered.has(index))continue;let v=t[2]*997%1,i=0;while(i<5&&v>=shares[i])v-=shares[i++];sets[i].push(t)}
 const dummy=new THREE.Object3D();
 function addTreeGroups(asset, speciesIndex) {
  const cells = new Map();
  for (const tree of sets[speciesIndex]) {
   const [east, north] = tree;
   const key = Math.floor(east / 800) + ',' + Math.floor(north / 800);
   if (!cells.has(key)) cells.set(key, []);
   cells.get(key).push(tree);
  }
  const levels = new Map();
  for (const [key,trees] of cells) {
   const [i,j]=key.split(',').map(Number),cx=(i+.5)*800,cz=-(j+.5)*800;
   const lod=new THREE.LOD();
   lod.position.set(cx,0,cz);
   const near=new THREE.Group(),far=new THREE.Group();
   near.position.set(-cx,0,-cz);far.position.copy(near.position);
   lod.addLevel(near,0);lod.addLevel(far,1000,.08);
   vegetation.add(lod);levels.set(trees,{high:near,low:far});
  }
  for(const quality of ['high','low']){
  const object = asset.build({THREE, kit, detail:quality});
  object.updateMatrixWorld(true);
  const byMaterial = new Map();
  object.traverse(node => {
   if (!node.isMesh) return;
   const part = node.geometry.clone().applyMatrix4(node.matrixWorld).rotateX(-Math.PI / 2);
   if (!byMaterial.has(node.material)) byMaterial.set(node.material, []);
   byMaterial.get(node.material).push(part);
  });
  const [low, high] = heights[speciesIndex];
  for (const [material, parts] of byMaterial) {
   const geometry = mergeGeometries(parts, false);
   for (const part of parts) part.dispose();
   for (const trees of cells.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, trees.length);
    mesh.name = asset.id;
    trees.forEach(([east, north, seed], index) => {
     dummy.position.set(east, 0, -north);
     dummy.rotation.set(0, seed * 6.283, 0);
     dummy.scale.setScalar(low + (high - low) * (seed * 7.13 % 1));
     dummy.updateMatrix();
     mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    levels.get(trees)[quality].add(mesh);
   }
  }
  }
 }
 treeAssets.forEach(addTreeGroups);
 if(scene)packTreeDraws(scene,vegetation);
 if(records.length)addStreetTrees({THREE,mergeGeometries,vegetation,sourceTrees:source.trees,records});
 const segments=source.fixtures.hedge.flatMap(line=>line.slice(1).map((b,i)=>[line[i],b])).filter(([a,b])=>Math.hypot(b[0]-a[0],b[1]-a[1])>0);
 const hedges=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial({color:'#49623a',roughness:1}),segments.length);hedges.name='mapped_hedges';segments.forEach(([a,b],i)=>{const len=Math.hypot(b[0]-a[0],b[1]-a[1]);dummy.position.set((a[0]+b[0])/2,.75,-(a[1]+b[1])/2);dummy.rotation.set(0,Math.atan2(b[1]-a[1],b[0]-a[0]),0);dummy.scale.set(len+.45,1.5,.9);dummy.updateMatrix();hedges.setMatrixAt(i,dummy.matrix)});hedges.computeBoundingSphere();vegetation.add(hedges);
 surface.userData.counts=meta;vegetation.userData.counts={trees:source.trees.length,hedges:source.fixtures.hedge.length,hedgeSegments:segments.length};onChange();return {surface,vegetation,meta,signalPlacements:source.placements?.traffic_signal,sourcePlacements:source.placements};
}

// Applied to the two OSM-tagged paving zones in the Station Approach ground model.
function stationApproachPaving(material, brick) {
  enhanceGroundMaterial(material, 'stone');
  const baseCompile = material.onBeforeCompile;
  const baseKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    baseCompile.call(material, shader, renderer);
    const pattern = brick ? `
      vec2 units = vec2(uv.x + uv.y, uv.y - uv.x) * (0.70710678 / 0.105);
      vec2 tile = floor(units);
      float slot = mod(tile.x + tile.y, 4.0);
      bool horizontal = slot < 2.0;
      vec2 size = horizontal ? vec2(2.0, 1.0) : vec2(1.0, 2.0);
      vec2 anchor = tile - (horizontal ? vec2(mod(slot,2.0),0.0) : vec2(0.0,mod(slot,2.0)));
      vec2 local = units - anchor;
      vec2 edge = min(local, size - local) * 0.105;
      vec2 pixel = fwidth(units) * 0.105;
    ` : `
      vec2 units = uv / vec2(0.90, 0.60);
      vec2 pixel = fwidth(uv);
      units.x += 0.5 * mod(floor(units.y),2.0);
      vec2 anchor = floor(units);
      vec2 edge = min(fract(units),1.0-fract(units))*vec2(0.90,0.60);
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 offset=canopySurfacePosition.xz-vec2(3014.510013,-1772.532017);
        vec2 uv=vec2(dot(offset,vec2(.96142056,-.27508274)),dot(offset,vec2(-.27508274,-.96142056)));
        ${pattern}
        vec2 aa=max(pixel*0.58,vec2(0.0005));
        vec2 inner=smoothstep(vec2(0.003)-aa,vec2(0.003)+aa,edge);
        float fade=1.0-smoothstep(0.012,0.085,max(pixel.x,pixel.y));
        float tone=fract(sin(dot(anchor,vec2(12.9898,78.233)))*43758.5453);
        diffuseColor.rgb*=mix(1.0,0.76+(0.21+0.06*tone)*inner.x*inner.y,fade);
      }`);
  };
  material.customProgramCacheKey = () => baseKey() + (brick ? '|station-brick' : '|station-flags');
}
