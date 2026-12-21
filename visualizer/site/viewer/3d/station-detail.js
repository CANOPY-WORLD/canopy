// Local trial. Masks are hints from the full London scene. Each is checked
// against the actual colour buffer before it is allowed to affect any frame.
import * as THREE from 'three';
import {geometrySHA,profiles} from './station-detail-profiles.js';

const staticOutdoorLayers = new Set([
  'mapped_vegetation', 'Terrain-draped ordinary roads and source elevated structures',
  'vector_landscape', 'Source street furniture',
]);

// These static London ground meshes have one draw range and can interpolate
// between authored elevations. Keep both elevations in every local bound.
const outdoorStandingStations = new Set(["940GZZLUHSK", "940GZZLURVP", "940GZZLUKOY", "940GZZLUBSC", "940GZZLUWJN", "940GZZLUWSP", "940GZZLUPAH", "940GZZLUSBM", "940GZZLURYO", "940GZZLUBWT", "940GZZLUFBY", "940GZZLUGHK", "940GZZLUHSC", "940GZZLUHSD", "940GZZLUHSN", "940GZZLULAD", "940GZZLULRD", "940GZZLUQPS", "940GZZLUSSQ", "940GZZLUWBN", "940GZZLUWCY", "940GZZLUWLA"]);
const terrainLayers = new Set(['vector_landscape', 'Terrain-draped ordinary roads and source elevated structures']);
const terrainRanges = new WeakMap();
const indexStride = 96 * 3;

function staticRanges(geometry) {
  const {position, canopyHeight} = geometry.attributes;
  const index = geometry.index;
  const count = index ? index.count : position.count;
  if (count < 120000 || count % 3 || geometry.groups.length ||
      geometry.drawRange.start || Number.isFinite(geometry.drawRange.count) ||
      Object.values(geometry.morphAttributes).some(attrs => attrs.length)) return null;
  const prior = terrainRanges.get(geometry);
  if (prior && prior.position === position && prior.height === canopyHeight && prior.index === index &&
      prior.pv === position.version && prior.hv === canopyHeight?.version && prior.iv === index?.version) return prior;
  const boxes = new Float64Array(Math.ceil(count / indexStride) * 6);
  for (let first = 0, j = 0; first < count; first += indexStride, j += 6) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const end = Math.min(count, first + indexStride);
    for (let k = first; k < end; k++) {
      const i = index ? index.getX(k) : k;
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const raised = y + (canopyHeight ? canopyHeight.getX(i) : 0);
      x0 = Math.min(x0,x); y0 = Math.min(y0,y,raised); z0 = Math.min(z0,z);
      x1 = Math.max(x1,x); y1 = Math.max(y1,y,raised); z1 = Math.max(z1,z);
    }
    boxes.set([x0-2,y0-2,z0-2,x1+2,y1+2,z1+2],j);
  }
  const result = {position,height:canopyHeight,index,pv:position.version,hv:canopyHeight?.version,iv:index?.version,count,boxes};
  terrainRanges.set(geometry,result);
  return result;
}

function prepareGroundMeshes(scene, camera, renderer) {
  const context = scene.children.find(obj => obj.visible && obj.name === 'corridor_context');
  const items = [];
  if (!context) return items;
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const transform = new THREE.Matrix4(), frustum = new THREE.Frustum(), box = new THREE.Box3();
  for (const layer of context.children.filter(obj => obj.visible && terrainLayers.has(obj.name))) {
    layer.traverseVisible(mesh => {
      if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || Array.isArray(mesh.material) ||
          (renderer.shadowMap.enabled && mesh.castShadow)) return;
      const full = mesh.geometry, ranges = staticRanges(full);
      if (!ranges) return;
      transform.multiplyMatrices(projection,mesh.matrixWorld);
      frustum.setFromProjectionMatrix(transform);
      const selected = [], {count, boxes, index} = ranges;
      let needed = 0;
      for (let j=0, first=0; j<boxes.length; j+=6, first+=indexStride) {
        box.min.fromArray(boxes,j); box.max.fromArray(boxes,j+3);
        if (!frustum.intersectsBox(box)) continue;
        selected.push(first);
        needed += Math.min(indexStride,count-first);
      }
      if (needed > count * .93) return;
      const indices = new Uint32Array(needed);
      let cursor = 0;
      for (const first of selected) {
        const end = Math.min(count,first+indexStride);
        for (let k=first;k<end;k++) indices[cursor++]=index ? index.getX(k) : k;
      }
      const cropped = new THREE.BufferGeometry();
      cropped.name=full.name;cropped.attributes={...full.attributes};
      cropped.setIndex(new THREE.BufferAttribute(indices,1));
      cropped.boundingBox=full.boundingBox;cropped.boundingSphere=full.boundingSphere;
      items.push({mesh,full,cropped,ranges,transform:Array.from(mesh.matrixWorld.elements)});
    });
  }
  return items;
}

function releaseGroundMeshes(items) {
  for (const {cropped} of items) {
    // Only the cropped index belongs to this geometry. The source's vertex
    // attributes can be in use in another layer or another renderer pass.
    cropped.attributes = {};
    cropped.dispose();
  }
}

function groundSourcesIntact(items,renderer) {
  return items.every(({mesh,full,ranges,transform}) => mesh.geometry === full && !(renderer.shadowMap.enabled && mesh.castShadow) &&
    mesh.matrixWorld.elements.every((v,i)=>v===transform[i]) &&
    full.attributes.position === ranges.position && full.attributes.canopyHeight === ranges.height &&
    full.index === ranges.index && ranges.position.version === ranges.pv &&
    ranges.height?.version === ranges.hv && ranges.index?.version === ranges.iv);
}

function withGroundMeshes(items, draw) {
  for (const {mesh,cropped} of items) mesh.geometry = cropped;
  try { draw(); } finally { for (const {mesh,full} of items) mesh.geometry = full; }
}

// Build stand-ins for two mapped, static London layers during the authored
// standing view. The scene graph and source instance indices remain available
// to picking and every other pass outside this single draw.
const instanceLayers = new Set(['mapped_vegetation','Source street furniture']);
const sourceOfInstance = Symbol.for('canopy.station.instanceSource');

function createStationInstances(scene,camera,renderer) {
  const context=scene.children.find(o=>o.visible && o.name==='corridor_context');
  const result=[];
  if(!context)return result;
  const projection=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const frustum=new THREE.Frustum().setFromProjectionMatrix(projection);
  const instance=new THREE.Matrix4(),world=new THREE.Matrix4(),ball=new THREE.Sphere();
  for(const layer of context.children.filter(o=>o.visible && instanceLayers.has(o.name))){
    layer.traverseVisible(source=>{
      if(!source.isInstancedMesh || !source.count || source.children.length || source.morphTexture ||
         (renderer.shadowMap.enabled && source.castShadow) || source.geometry.morphAttributes.position?.length ||
         Object.values(source.geometry.attributes).some(a=>a.isInstancedBufferAttribute))return;
      const geom=source.geometry;
      if(!geom.boundingSphere)geom.computeBoundingSphere();
      if(!(geom.boundingSphere?.radius>0))return;
      const indices=[];
      for(let i=0;i<source.count;i++){
        source.getMatrixAt(i,instance);
        world.multiplyMatrices(source.matrixWorld,instance);
        ball.copy(geom.boundingSphere).applyMatrix4(world);
        ball.radius+=2;
        if(frustum.intersectsSphere(ball))indices.push(i);
      }
      if(indices.length===source.count)return;
      const proxy=new THREE.InstancedMesh(geom,source.material,indices.length);
      for(const prop of ['name','renderOrder','receiveShadow','castShadow','onBeforeRender','onAfterRender','customDepthMaterial','customDistanceMaterial'])proxy[prop]=source[prop];
      proxy.layers.mask=source.layers.mask;
      proxy.matrix.copy(source.matrix);proxy.matrixWorld.copy(source.matrixWorld);
      proxy.matrixAutoUpdate=false;proxy.matrixWorldAutoUpdate=false;proxy.frustumCulled=false;
      for(let j=0;j<indices.length;j++) {
        const i=indices[j];source.getMatrixAt(i,instance);proxy.setMatrixAt(j,instance);
      }
      if(source.instanceColor){
        const old=source.instanceColor, arr=new old.array.constructor(indices.length*old.itemSize);
        for(let j=0;j<indices.length;j++){
          const offset=indices[j]*old.itemSize;
          arr.set(old.array.subarray(offset,offset+old.itemSize),j*old.itemSize);
        }
        proxy.instanceColor=new THREE.InstancedBufferAttribute(arr,old.itemSize,old.normalized);
      }
      proxy[sourceOfInstance]=source;
      const parent=source.parent,slot=parent.children.indexOf(source);
      result.push({source,proxy,parent,slot,geom,position:geom.attributes.position,
        posVersion:geom.attributes.position.version,matrix:source.instanceMatrix,mv:source.instanceMatrix.version,
        transform:Array.from(source.matrixWorld.elements),count:source.count,color:source.instanceColor,cv:source.instanceColor?.version});
    });
  }
  return result;
}

function stationInstancesIntact(items,renderer){
  return items.every(({source,parent,slot,geom,position,posVersion,matrix,mv,transform,count,color,cv})=>
    source.parent===parent && parent.children[slot]===source && source.geometry===geom &&
    source.geometry.attributes.position===position && position.version===posVersion &&
    source.count===count && source.instanceMatrix===matrix && matrix.version===mv &&
    source.instanceColor===color && color?.version===cv && !(renderer.shadowMap.enabled && source.castShadow) &&
    source.matrixWorld.elements.every((value,i)=>value===transform[i]));
}

function withStationInstances(items,draw){
  for(const {source,proxy,parent,slot} of items){
    proxy.visible=source.visible;proxy.material=source.material;proxy.layers.mask=source.layers.mask;
    proxy.renderOrder=source.renderOrder;proxy.receiveShadow=source.receiveShadow;proxy.castShadow=source.castShadow;
    proxy.parent=parent;parent.children[slot]=proxy;
  }
  try{draw();}finally{
    for(const {source,proxy,parent,slot} of items){parent.children[slot]=source;proxy.parent=null;}
  }
}

export function createStandingDetail() {
  let lastKey='',pendingSince=0,anchor=null,hidden=null,checked=false,lastGroup,attempt=0;
  const stats={phase:'full',checks:0,pixelsDifferent:null,skippedSources:0,verificationMs:null};
  let partialGround=[], partialInstances=[], coveredCoarse=[];
  function withCoveredCoarse(draw){
    if(!coveredCoarse.length){draw();return;}
    const drawn=coveredCoarse.filter(o=>o.visible);
    for(const tile of drawn)tile.visible=false;
    try{draw();}finally{for(const tile of drawn)tile.visible=true;}
  }
  function releaseInstances(){for(const {proxy} of partialInstances)proxy.dispose();partialInstances=[];}
  function reset(){coveredCoarse=[];stats.coveredCoarse=0;releaseInstances();releaseGroundMeshes(partialGround);partialGround=[];attempt=0;lastKey='';anchor=null;hidden=null;checked=false;stats.phase='full';stats.skippedSources=0;}
  function withHidden(items,draw){
    for(const root of items)root.visible=false;
    try{draw();}finally{for(const root of items)root.visible=true;}
  }
  function render(renderer,scene,camera,controls,tube,tiles,now) {
    const draw=()=>renderer.render(scene,camera);
    const aspect=camera.aspect<1?'portrait':'landscape';
    const profile=profiles[tube?.selection+'/'+aspect];
    const deep = tube?.station?.environment === 'deep';
    const useGround=outdoorStandingStations.has(tube?.selection);
    if((!profile && !deep && !useGround) || !tiles?.progress.complete || !tiles.group.visible ||
       tube.stationData?.sha256!==geometrySHA || !tube.stationGroup?.visible ||
       tube.journey.playing || tube.journey.time!==tube.journey.duration ||
       camera.position.distanceTo(tube.pose.pos)>.002 || controls.target.distanceTo(tube.pose.target)>.002){
      reset();draw();return;
    }
    const canvas=renderer.domElement,gl=renderer.getContext();
    camera.updateMatrixWorld();
    const sources=tiles.group.children.filter(o=>o.visible).flatMap(tile=>tile.children.filter(o=>o.visible));
    // The regional station file is static. Keep the active, potentially moving
    // traffic, people, birds and physics layers out of these trials.
    const context = deep ? scene.children.find(child=>child.name==='corridor_context' && child.visible) : null;
    const outdoor = context ? context.children.filter(child=>child.visible && staticOutdoorLayers.has(child.name)) : [];
    // A different asset selection changes the depth and the view through windows.
    const key=[tube.selection,canvas.width,canvas.height,
      ...camera.projectionMatrix.elements,...sources.map(o=>o.uuid),...outdoor.map(o=>o.uuid+':'+o.children.length)].join('|');
    // OrbitControls can move its rendered eye by a few trillionths of a metre
    // while standing still. Compare to one fixed anchor, never to the last
    // frame, so a sequence of small real movements still invalidates the view.
    const matrix=camera.matrixWorld.elements;
    const samePose=anchor && matrix.every((value,i)=>{
      const isPosition=i>=12 && i<=14;
      return Math.abs(value-anchor[i]) <= (isPosition ? 1e-10 : 1e-13);
    });
    if(!stationInstancesIntact(partialInstances,renderer) || !groundSourcesIntact(partialGround,renderer) || lastKey!==key || lastGroup!==tube.stationGroup || !samePose){
      reset();lastKey=key;lastGroup=tube.stationGroup;pendingSince=now;
      anchor=Array.from(matrix);
    }
    if(checked && partialGround.length){
      withCoveredCoarse(()=>withHidden(hidden,()=>withStationInstances(partialInstances,()=>withGroundMeshes(partialGround,draw))));
      return;
    }
    if(checked){
      if(hidden){withHidden(hidden,draw);return;}
      draw();return;
    }
    draw();
    if(now-pendingSince<200 || gl.isContextLost())return;
    const tileItems = profile && sources.length===profile.total
      ? sources.filter(o=>!profile.keep.includes(o.userData.sourceAsset)) : [];
    if(profile && tileItems.length!==profile.total-profile.keep.length)tileItems.length=0;
    const trees = outdoor.filter(o=>o.name==='mapped_vegetation');
    const options = [outdoor.concat(tileItems), outdoor, trees, tileItems]
      .filter((group,i,all)=>group.length && all.findIndex(other=>other.length===group.length && other.every((o,j)=>o===group[j]))===i);
    const plans = [];
    if (useGround) {
      if(tube.selection==='940GZZLUWJN'||tube.selection==='940GZZLUHSN')plans.push({ground:true,items:tileItems,coarse:true});
      if (tileItems.length) plans.push({ground:true,items:tileItems});
      plans.push({ground:true,items:[]});
    }
    for (const items of options) plans.push({ground:false,items});
    const plan = plans[attempt++];
    if(!plan){checked=true;stats.phase='fallback';return;}
    const {ground:groundTrial,items} = plan;
    stats.checks++;
    const start=performance.now(),width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
    const first=new Uint8Array(width*height*4),second=new Uint8Array(first.length);
    gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,first);
    const capture=()=>{draw();gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,second);};
    if(groundTrial){
      partialGround=prepareGroundMeshes(scene,camera,renderer);
      if(!partialGround.length){checked=attempt>=plans.length;stats.phase=checked?'fallback':'checking';return;}
      coveredCoarse=plan.coarse?tiles.coveredCoarseTiles():[];
      partialInstances=createStationInstances(scene,camera,renderer);
      withCoveredCoarse(()=>withHidden(items,()=>withStationInstances(partialInstances,()=>withGroundMeshes(partialGround,capture))));
    }else withHidden(items,capture);
    const a=new Uint32Array(first.buffer),b=new Uint32Array(second.buffer);
    let mismatch=0,nonblank=0;
    for(let i=0;i<a.length;i++){if(a[i]!==b[i])mismatch++;if(a[i]!==a[0])nonblank++;}
    stats.pixelsDifferent=mismatch;stats.verificationMs=performance.now()-start;
    if(mismatch || nonblank<1000 || gl.isContextLost()){
      coveredCoarse=[];releaseInstances();releaseGroundMeshes(partialGround);partialGround=[];checked=attempt>=plans.length;stats.phase=checked?'fallback':'checking';draw();return;
    }
    checked=true;
    hidden=items;
    stats.coveredCoarse=coveredCoarse.length;
    stats.skippedSources=items.length+partialGround.length;
    stats.phase=groundTrial?(items.length?'verified-ground-and-buildings':'verified-ground'):'verified';
  }
  return {render,reset,stats};
}
