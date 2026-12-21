import * as THREE from 'three';
import {enhanceGroundMaterial} from './ground-materials.js';
import {roadContactPolicy, contactTriangles, ROAD_SURFACE_OFFSET, resampleRoadLine} from './road-contact.mjs';
let terrain=null;
const enabled={value:1};
const patched=new WeakSet();
function grid(data){
 const raw=Uint8Array.from(atob(data.z),c=>c.charCodeAt(0)),dv=new DataView(raw.buffer),h=new Float32Array(data.nx*data.ny);
 if(raw.length!==h.length*2)throw Error('Terrain sample count mismatch');
 for(let i=0;i<h.length;i++)h[i]=data.base_m+data.scale_m*dv.getInt16(i*2,true);
 return {data,h,sample(x,north){const u=Math.max(0,Math.min(data.nx-1,(x-data.x0)/data.dx)),v=Math.max(0,Math.min(data.ny-1,(north-data.y0)/data.dx)),a=Math.min(data.nx-2,Math.floor(u)),b=Math.min(data.ny-2,Math.floor(v)),fx=u-a,fy=v-b,k=b*data.nx+a;return h[k]*(1-fx)*(1-fy)+h[k+1]*fx*(1-fy)+h[k+data.nx]*(1-fx)*fy+h[k+data.nx+1]*fx*fy}};
}
export async function loadCorridorTerrain(url){
 const fetchOK=async path=>{const r=await fetch(url('context/terrain/'+path));if(!r.ok)throw Error(`Terrain ${path}: ${r.status}`);return r};
 const [data,network]=await Promise.all([fetchOK('terrain.json').then(r=>r.json()),fetchOK('road-network.json.gz').then(r=>new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json())]);
 const dem=grid(data.terrain),road=grid(data.road_surface),segments=[],cells=new Map(),size=32;
 network.lanes.forEach((lane,laneIndex)=>{for(let i=1;i<lane.shape.length;i++){
  const a=lane.shape[i-1],b=lane.shape[i],dx=b[0]-a[0],dy=b[1]-a[1],len2=dx*dx+dy*dy;if(len2<.001)continue;
  const s={a,b,dx,dy,len2,width:lane.width,laneIndex},id=segments.length;segments.push(s);
  for(let x=Math.floor(Math.min(a[0],b[0])/size);x<=Math.floor(Math.max(a[0],b[0])/size);x++)for(let y=Math.floor(Math.min(a[1],b[1])/size);y<=Math.floor(Math.max(a[1],b[1])/size);y++){const k=x+','+y;if(!cells.has(k))cells.set(k,[]);cells.get(k).push(id)}
 }});
 // Display corrections are scoped to the surveyed street section in this snapshot.
 const repair=network.streetDetail;
 const walkCells=new Map();
 const grade=repair?.a315;
 function gradeAt(x,z){
  if(!grade)return null;
  const u=(x-grade.x0)/grade.step,v=(z-grade.z0)/grade.step;
  if(u<0||v<0||u>=grade.nx-1||v>=grade.nz-1)return null;
  const i=Math.floor(u),j=Math.floor(v),k=j*grade.nx+i,a=u-i,b=v-j;
  const blend=values=>(1-b)*((1-a)*values[k]+a*values[k+1])+b*((1-a)*values[k+grade.nx]+a*values[k+grade.nx+1]);
  const weight=blend(grade.weight);
  if(weight<=0)return null;
  const weighted=id=>grade.weight[id]*grade.height[id];
  const total=(1-b)*((1-a)*weighted(k)+a*weighted(k+1))+b*((1-a)*weighted(k+grade.nx)+a*weighted(k+grade.nx+1));
  return {height:total/weight,weight};
 }
 function localRoadHeight(x,north){
  const old=legacyRoadHeight(x,north),g=gradeAt(x,-north);
  return g?old+g.weight*(g.height-ROAD_SURFACE_OFFSET-old):old;
 }
 function legacyRoadHeight(x,north){
  const z=-north,original=dem.sample(x,north);
  if(!repair||x<repair.bounds[0]||x>repair.bounds[2]||z<repair.bounds[1]||z>repair.bounds[3])return original;
  const [a,b,c,d]=repair.blend;
  const rows=repair.stations;
  let i=1;
  while(i<rows.length-1&&rows[i][0]<z)i++;
  const p=rows[i-1],q=rows[i],t=(z-p[0])/(q[0]-p[0]);
  const centre=p[1]+t*(q[1]-p[1]);
  if(Math.abs(x-centre)>3.7)return original;
  const measured=p[2]+t*(q[2]-p[2])-repair.crossfall*Math.abs(x-centre)-ROAD_SURFACE_OFFSET;
  const w=Math.max(0,Math.min(1,(z-a)/(b-a),(d-z)/(d-c)));
  return original+w*(measured-original);
 }
 function unpackStreetPositions(encoded,stride=36){
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  if(bytes.length%stride)throw Error('Invalid street mesh length');
  const raw=new DataView(bytes.buffer),positions=new Float32Array(bytes.length/4);
  for(let i=0;i<positions.length;i++)positions[i]=raw.getFloat32(i*4,true);
  return positions;
 }
 function indexWalkingFaces(positions,kind=null,cells=walkCells,weights=null){
  for(let i=0;i<positions.length;i+=9){
   const p=positions.subarray(i,i+9);
   const det=(p[3]-p[0])*(p[8]-p[2])-(p[6]-p[0])*(p[5]-p[2]);
   if(Math.abs(det)<1e-9)continue;
   const face=weights?{p,det,weights:weights.subarray(i/3,i/3+3)}:{p,det,kind};
   for(let x=Math.floor(Math.min(p[0],p[3],p[6])/4);x<=Math.floor(Math.max(p[0],p[3],p[6])/4);x++){
    for(let z=Math.floor(Math.min(p[2],p[5],p[8])/4);z<=Math.floor(Math.max(p[2],p[5],p[8])/4);z++){
     const key=x+','+z;
     if(!cells.has(key))cells.set(key,[]);
     cells.get(key).push(face);
    }
   }
  }
 }
 if(repair?.walkOnlyF32)indexWalkingFaces(unpackStreetPositions(repair.walkOnlyF32));
 const meshes=(repair?.meshes||[]).map(({name,color,positionF32,walkable})=>{
  const positions=unpackStreetPositions(positionF32);
  if(walkable)indexWalkingFaces(positions,name.startsWith('Park Street / ')?'street':null);
  return {name,color,positions};
 });
 const extraWalk=repair?.additionalWalkAreas||[];
 for(const area of extraWalk)indexWalkingFaces(unpackStreetPositions(area.positionF32),area.surveyedCarriageway?'survey-road':(area.parkSeam||area.followGround)?'apron':null);
 function inWalkBounds(x,z,b){return x>=b[0]&&x<=b[2]&&z>=b[1]&&z<=b[3];}
 function indexedHeight(x,z,kind){
  let h=-Infinity;
  for(const {p,det,kind:surfaceKind} of walkCells.get(Math.floor(x/4)+','+Math.floor(z/4))||[]){
   if(kind&&kind!==surfaceKind)continue;
   const u=((x-p[0])*(p[8]-p[2])-(z-p[2])*(p[6]-p[0]))/det;
   const v=((p[3]-p[0])*(z-p[2])-(p[5]-p[2])*(x-p[0]))/det;
   if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001)h=Math.max(h,p[1]+u*(p[4]-p[1])+v*(p[7]-p[1]));
  }
  return h;
 }
 const surveyedRoads=extraWalk.filter(area=>area.surveyedCarriageway);
 function parkFloor(x,z){
  if(surveyedRoads.some(area=>inWalkBounds(x,z,area.bounds))){
   const roadY=indexedHeight(x,z,'survey-road');
   if(Number.isFinite(roadY))return roadY;
  }
  if(!repair?.parkBounds||!inWalkBounds(x,z,repair.parkBounds))return null;
  const h=indexedHeight(x,z,'street');
  return Number.isFinite(h)?h:null;
 }
 function atParkWalk(x,z){
  if(parkFloor(x,z)!==null||transitionAt(x,z)?.weight>0)return true;
  return extraWalk.some(a=>(a.parkSeam||a.followGround)&&inWalkBounds(x,z,a.bounds))&&Number.isFinite(indexedHeight(x,z,'apron'));
 }
 function baseWalkHeight(x,z){
  if(!repair||!enabled.value)return dem.sample(x,-z);
  const originalBounds=inWalkBounds(x,z,repair.bounds);
  if(!originalBounds&&!(repair.parkBounds&&inWalkBounds(x,z,repair.parkBounds))&&!extraWalk.some(a=>inWalkBounds(x,z,a.bounds)))return dem.sample(x,-z);
  const h=indexedHeight(x,z,false);
  return Number.isFinite(h)?h:originalBounds?localRoadHeight(x,-z):dem.sample(x,-z);
 }
 const groundTransitions=repair?.groundTransitions||[];
 const transitionCells=new Map();
 for(const area of groundTransitions){
  const positions=unpackStreetPositions(area.positionF32),weights=unpackStreetPositions(area.weightF32,4);
  if(positions.length!==weights.length*3)throw Error('Ground transition vertex count mismatch');
  indexWalkingFaces(positions,null,transitionCells,weights);
 }
 function transitionAt(x,z){
  if(!groundTransitions.some(area=>inWalkBounds(x,z,area.bounds)))return null;
  for(const {p,det,weights} of transitionCells.get(Math.floor(x/4)+','+Math.floor(z/4))||[]){
   const u=((x-p[0])*(p[8]-p[2])-(z-p[2])*(p[6]-p[0]))/det;
   const v=((p[3]-p[0])*(z-p[2])-(p[5]-p[2])*(x-p[0]))/det;
   if(u>=-1e-8&&v>=-1e-8&&u+v<=1.00000001){
    const weight=Math.max(0,Math.min(1,weights[0]+u*(weights[1]-weights[0])+v*(weights[2]-weights[0])));
    return {weight,height:p[1]+u*(p[4]-p[1])+v*(p[7]-p[1])};
   }
  }
  return null;
 }
 function walkHeight(x,z){
  const base=baseWalkHeight(x,z);
  if(!enabled.value)return base;
  const target=transitionAt(x,z);
  return target?base+target.weight*(target.height-base):base;
 }

 let roadFloorIndexed=false;
 function indexRoadFloor(vertices,heights,junctionVertices,junctionHeights){
  if(!repair||roadFloorIndexed)return;
  const [x0,z0,x1,z1]=repair.bounds;
  const local=[];
  for(const [pos,hs] of [[vertices,heights],[junctionVertices,junctionHeights]]){
  for(let i=0;i<pos.length;i+=9){
   const z=pos[i+2],x=pos[i];
   if(z<z0-6||z>z1+6||x<x0-6||x>x1+6)continue;
   for(let j=i;j<i+9;j+=3)local.push(pos[j],Math.fround(pos[j+1])+Math.fround(hs[j/3]),pos[j+2]);
  }
  }
  indexWalkingFaces(new Float32Array(local));
  roadFloorIndexed=true;
 }
 function indexLandFloor(g){
  if(!grade)return;
  const p=g.attributes.position,h=g.attributes.canopyHeight,local=[];
  const x1=grade.x0+(grade.nx-1)*grade.step,z1=grade.z0+(grade.nz-1)*grade.step;
  for(let i=0;i<p.count;i+=3){
   const x=p.getX(i),z=p.getZ(i);
   if(x<grade.x0-20||x>x1+20||z<grade.z0-20||z>z1+20)continue;
   if(!gradeAt(x,z)&&!gradeAt(p.getX(i+1),p.getZ(i+1))&&!gradeAt(p.getX(i+2),p.getZ(i+2)))continue;
   for(let j=i;j<i+3;j++)local.push(p.getX(j),p.getY(j)+h.getX(j),p.getZ(j));
  }
  indexWalkingFaces(new Float32Array(local));
 }
 // These segments are a waist-height slice through the delivered ground-floor stone, glass and metal.
 const publicEntries=[repair?.entryWalls,...(repair?.additionalEntryWalls||[])].filter(Boolean);
 function blocksArcade(p,d){return publicEntries.some(walls=>blocksEntry(walls,p,d));}
 const preciseEntries=publicEntries.filter(w=>w.preciseApproach);
 function atEntryApproach(x,z){
  return preciseEntries.some(({bounds:b})=>x>=b[0]-1.6&&x<=b[2]+1.6&&z>=b[1]-1.6&&z<=b[3]+1.6);
 }
 function approachFraction(p,d){
  if(!preciseEntries.some(w=>blocksEntry(w,p,d)))return 0;
  let free=0,hit=1;
  for(let i=0;i<12;i++){
   const t=(free+hit)/2;
   if(blocksArcade(p,{x:t*d.x,z:t*d.z}))hit=t;
   else free=t;
  }
  return free;
 }
 function blocksEntry(walls,p,d){
  if(!walls||!enabled.value||(!d.x&&!d.z))return false;
  const x=p.x+d.x,z=p.z+d.z;
  const [xmin,zmin,xmax,zmax]=walls.bounds;
  if(Math.max(x,p.x)<xmin||Math.min(x,p.x)>xmax||Math.max(z,p.z)<zmin||Math.min(z,p.z)>zmax||
     p.y<walls.bottom||p.y-1.4>walls.top)return false;
  const cross=(ax,az,bx,bz)=>ax*bz-az*bx;
  function distance2(px,pz,ax,az,bx,bz){
   const ux=bx-ax,uz=bz-az,t=Math.max(0,Math.min(1,((px-ax)*ux+(pz-az)*uz)/(ux*ux+uz*uz)));
   return (px-ax-t*ux)**2+(pz-az-t*uz)**2;
  }
  const r=.19,step2=d.x*d.x+d.z*d.z;
  for(const [a,b,c,e] of walls.segments){
   if(Math.min(p.x,x)-r>Math.max(a,c)||Math.max(p.x,x)+r<Math.min(a,c)||
      Math.min(p.z,z)-r>Math.max(b,e)||Math.max(p.z,z)+r<Math.min(b,e))continue;
   const u=c-a,v=e-b,det=cross(d.x,d.z,u,v);
   if(Math.abs(det)>1e-9){
    const t=cross(a-p.x,b-p.z,u,v)/det,s=cross(a-p.x,b-p.z,d.x,d.z)/det;
    if(t>0&&t<=1&&s>=0&&s<=1)return true;
   }
   const from=distance2(p.x,p.z,a,b,c,e),to=distance2(x,z,a,b,c,e);
   if(to<r*r&&to<from-1e-9)return true;
   for(const [qx,qz] of [[a,b],[c,e]]){
    const t=((qx-p.x)*d.x+(qz-p.z)*d.z)/step2;
    if(t>0&&t<1&&distance2(qx,qz,p.x,p.z,x,z)<Math.min(from,r*r)-1e-9)return true;
   }
  }
  return false;
 }
 const previous=new Map(),contactPolicy=roadContactPolicy(network);
 const drapedLanes=network.lanes.map(lane=>contactPolicy.lane(lane));
 function match(x,north,heading,id,remember=true){
  const street=parkFloor(x,-north);
  const cx=Math.floor(x/size),cy=Math.floor(north/size),last=previous.get(id);let best=null,score=Infinity;
  for(let ix=cx-1;ix<=cx+1;ix++)for(let iy=cy-1;iy<=cy+1;iy++)for(const k of cells.get(ix+','+iy)||[]){
   const s=segments[k],t=Math.max(0,Math.min(1,((x-s.a[0])*s.dx+(north-s.a[1])*s.dy)/s.len2)),distance=Math.hypot(x-s.a[0]-t*s.dx,north-s.a[1]-t*s.dy);
   if(distance>Math.max(8,s.width+3))continue;
   const h=street!==null?street-ROAD_SURFACE_OFFSET:drapedLanes[s.laneIndex]?localRoadHeight(x,north):s.a[2]+t*(s.b[2]-s.a[2]),alignment=heading===undefined?1:(Math.cos(heading)*s.dx+Math.sin(heading)*s.dy)/Math.sqrt(s.len2);
   const continuity=last&&Math.hypot(x-last.x,north-last.north)<30?Math.min(8,Math.abs(h-last.height))*.6:0;
   const value=distance+Math.max(0,1-alignment)*4+continuity;
   if(value<score){score=value;best={height:h,distance,lane:s.laneIndex,grade:drapedLanes[s.laneIndex]?(localRoadHeight(x+s.dx/Math.sqrt(s.len2),north+s.dy/Math.sqrt(s.len2))-localRoadHeight(x-s.dx/Math.sqrt(s.len2),north-s.dy/Math.sqrt(s.len2)))/2:(s.b[2]-s.a[2])/Math.sqrt(s.len2),x,north}};
  }
  const result=best||{height:localRoadHeight(x,north),distance:null,lane:null,grade:0,x,north};
  if(street!==null){
   result.height=street-ROAD_SURFACE_OFFSET;
   if(result.lane!==null){
    const lane=network.lanes[result.lane];
    const first=lane.shape[0],last=lane.shape[lane.shape.length-1],dx=last[0]-first[0],dn=last[1]-first[1],len=Math.hypot(dx,dn)||1;
    const a=parkFloor(x-dx/len,-north+dn/len),b=parkFloor(x+dx/len,-north-dn/len);
    if(a!==null&&b!==null)result.grade=(b-a)/2;
   }
  }
  if(remember&&id!==undefined)previous.set(id,result);return result;
 }
 terrain={dem,road,network,segments,match,gradeAt,parkFloor,atParkWalk,indexLandFloor,blocksArcade,approachFraction,atEntryApproach,localRoadHeight,walkHeight,indexRoadFloor,streetMeshes:meshes,roadOffset:ROAD_SURFACE_OFFSET,clearMatches:()=>previous.clear(),sample:(x,z)=>dem.sample(x,-z),get enabled(){return enabled.value===1},setEnabled(value){enabled.value=value?1:0},stats:{nx:data.terrain.nx,ny:data.terrain.ny,cell_m:data.terrain.dx,min:Math.min(...dem.h.slice(0,1)),source:data.terrain.source.name}};
 terrain.stats.min=dem.h.reduce((a,b)=>Math.min(a,b),Infinity);terrain.stats.max=dem.h.reduce((a,b)=>Math.max(a,b),-Infinity);window.corridorTerrain=terrain;return terrain;
}
export function currentTerrain(){return terrain}
function patch(material){if(patched.has(material))return;patched.add(material);const old=material.onBeforeCompile;
 material.onBeforeCompile=(shader,renderer)=>{old?.call(material,shader,renderer);shader.uniforms.canopyTerrainEnabled=enabled;shader.vertexShader='attribute float canopyHeight;\nuniform float canopyTerrainEnabled;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed.y += canopyHeight * canopyTerrainEnabled;')};
 const key=material.customProgramCacheKey.bind(material);material.customProgramCacheKey=()=>key()+'|canopy-terrain-v1';material.needsUpdate=true;
}
export function drapeBuildings(root){if(!terrain)return;root.updateWorldMatrix(true,true);const p=new THREE.Vector3();root.traverse(mesh=>{
 if(!mesh.isMesh||mesh.isInstancedMesh||!mesh.geometry.attributes.position)return;
 const g=mesh.geometry,pos=g.attributes.position,h=new Float32Array(pos.count),sy=mesh.matrixWorld.elements[5];
 if(Math.abs(mesh.matrixWorld.elements[4])+Math.abs(mesh.matrixWorld.elements[6])>1e-5)throw Error('Unsupported tilted source building transform');
 for(let i=0;i<pos.count;i++){p.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);h[i]=terrain.sample(p.x,p.z)/sy}
 g.setAttribute('canopyHeight',new THREE.BufferAttribute(h,1));(Array.isArray(mesh.material)?mesh.material:[mesh.material]).forEach(patch);
 g.computeBoundingBox();g.boundingBox.min.y-=5/Math.abs(sy);g.boundingBox.max.y+=75/Math.abs(sy);g.computeBoundingSphere();g.boundingSphere.radius+=75/Math.abs(sy);
 });}
function terrainNormals(g){const original=g.attributes.position,temporary=new Float32Array(original.count*3),h=g.attributes.canopyHeight;for(let i=0;i<original.count;i++){temporary[i*3]=original.getX(i);temporary[i*3+1]=original.getY(i)+h.getX(i);temporary[i*3+2]=original.getZ(i)}g.setAttribute('position',new THREE.BufferAttribute(temporary,3));g.computeVertexNormals();g.setAttribute('position',original);}
export function addHeightAttribute(mesh,sampler){const pos=mesh.geometry.attributes.position,h=new Float32Array(pos.count);for(let i=0;i<pos.count;i++)h[i]=sampler(pos.getX(i),pos.getZ(i),i);mesh.geometry.setAttribute('canopyHeight',new THREE.BufferAttribute(h,1));patch(mesh.material);terrainNormals(mesh.geometry);mesh.frustumCulled=false;}
// Split existing vector triangles; source boundary coordinates and holes remain intact.
export function terrainSurfaceGeometry(array,base=false){
 const out=[];function emit(a,b,c){const ab=(a[0]-b[0])**2+(a[2]-b[2])**2,bc=(b[0]-c[0])**2+(b[2]-c[2])**2,ca=(c[0]-a[0])**2+(c[2]-a[2])**2;
  if(Math.max(ab,bc,ca)<=400){out.push(...a,...b,...c);return}
  let u=a,v=b,w=c;if(bc>=ab&&bc>=ca){u=b;v=c;w=a}else if(ca>=ab&&ca>=bc){u=c;v=a;w=b}const mid=u.map((x,i)=>(x+v[i])/2);emit(u,mid,w);emit(mid,v,w);
 }
 if(base){const y=array[1];for(let x=-4096;x<4096;x+=20)for(let z=-4096;z<4096;z+=20){const xx=Math.min(x+20,4096),zz=Math.min(z+20,4096);out.push(x,y,z,xx,y,z,xx,y,zz,x,y,z,xx,y,zz,x,y,zz)}}
 else for(let i=0;i<array.length;i+=9)emit(Array.from(array.subarray(i,i+3)),Array.from(array.subarray(i+3,i+6)),Array.from(array.subarray(i+6,i+9)));
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(out,3));g.computeVertexNormals();return g;
}
export function elevateInstances(root,on){root.traverse(mesh=>{if(!mesh.isInstancedMesh||mesh.userData.usesCellTreeMatrices)return;
 if(!mesh.userData.flatMatrices){mesh.userData.flatMatrices=mesh.instanceMatrix.array.slice();const heights=new Float32Array(mesh.count);for(let i=0;i<mesh.count;i++)heights[i]=(terrain.parkFloor(mesh.instanceMatrix.array[i*16+12],mesh.instanceMatrix.array[i*16+14])??(terrain.gradeAt(mesh.instanceMatrix.array[i*16+12],mesh.instanceMatrix.array[i*16+14])?terrain.walkHeight:terrain.sample)(mesh.instanceMatrix.array[i*16+12],mesh.instanceMatrix.array[i*16+14]));mesh.userData.terrainHeights=heights}
 const flat=mesh.userData.flatMatrices;for(let i=0;i<mesh.count;i++)mesh.instanceMatrix.array[i*16+13]=flat[i*16+13]+(on?mesh.userData.terrainHeights[i]:0);mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();
 });}
export function createElevatedRoads(){const root=new THREE.Group(),positions=[],heights=[],junctionP=[],junctionH=[],lineP=[],lineH=[],seamP=[],seamH=[];
 function vertex(out,hs,x,north,h){out.push(x,ROAD_SURFACE_OFFSET,-north);hs.push(h)}
 const contact=roadContactPolicy(terrain.network);
 function seam(a,b){for(const q of contactTriangles(a,b,(x,n)=>{const h=terrain.localRoadHeight(x,n),g=terrain.gradeAt(x,-n);return g?h-.24*g.weight:h},ROAD_SURFACE_OFFSET))vertex(seamP,seamH,...q)}
 for(const lane of terrain.network.lanes){const draped=contact.lane(lane),pts=draped?resampleRoadLine(lane.shape):lane.shape,half=lane.width/2,edges=pts.map((p,i)=>{const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)||1;return [[p[0]-dy/len*half,p[1]+dx/len*half,p[2]],[p[0]+dy/len*half,p[1]-dx/len*half,p[2]]]});
  if(draped)for(const pair of edges)for(const p of pair)p[2]=terrain.localRoadHeight(p[0],p[1]);
  for(let i=1;i<pts.length;i++){const [a,b]=edges[i-1],[c,d]=edges[i];for(const v of [a,b,d,a,d,c])vertex(positions,heights,...v);for(const v of [a,c,b,d])vertex(lineP,lineH,...v);
   if(contact.lane(lane))for(const [u,v] of [[a,c],[b,d]])seam(u,v)}
 }
 for(const junction of terrain.network.junctions){const shape=contact.junction(junction)?junction.shape.map(p=>[p[0],p[1],terrain.localRoadHeight(p[0],p[1])]):junction.shape;if(shape.length<3)continue;const points=shape.map(p=>new THREE.Vector2(p[0],p[1]));for(const triangle of THREE.ShapeUtils.triangulateShape(points,[]))for(const i of triangle)vertex(junctionP,junctionH,...shape[i]);if(contact.junction(junction))for(let i=0;i<shape.length;i++)seam(shape[i],shape[(i+1)%shape.length])}
 function mesh(p,h,offset){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('canopyHeight',new THREE.Float32BufferAttribute(h,1));terrainNormals(g);const m=new THREE.MeshStandardMaterial({color:'#646c70',roughness:1,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:offset,polygonOffsetUnits:offset});patch(m);enhanceGroundMaterial(m,'asphalt');const mesh=new THREE.Mesh(g,m);mesh.frustumCulled=false;root.add(mesh)}
 // The optional buffer stores native XYZ corners, little endian, in groups of four.
 // Join the existing road seam foot to the first supported dry land outside it.
 const contactBuffer=terrain.network.dryLandContactQuadsF32;
 if(contactBuffer){
  const bytes=Uint8Array.from(atob(contactBuffer),c=>c.charCodeAt(0));
  if(bytes.length%48)throw Error('Invalid dry-land contact buffer');
  const values=new DataView(bytes.buffer);
  for(let offset=0;offset<bytes.length;offset+=48){
   for(const corner of [0,1,2,0,2,3]){
    const p=offset+12*corner;
    seamP.push(values.getFloat32(p,true),ROAD_SURFACE_OFFSET,values.getFloat32(p+8,true));
    seamH.push(values.getFloat32(p+4,true)-ROAD_SURFACE_OFFSET);
   }
  }
 }
 // Replace registered primitive slots in descending order. Only the small retained boundary
 // fragments are appended; all other positions, including distant roads, keep their values.
 function applyStreetCut(p,h,group,cuts=terrain.network.streetDetail?.parkRoadCuts){
  const cut=cuts?.[group];
  if(!cut)return;
  const stride=cut.stride;
  if(h.length!==cut.count*stride||p.length!==h.length*3)throw Error('Park Street road source has changed');
  for(let k=cut.removed.length-1;k>=0;k--){
   const at=cut.removed[k]*stride,last=h.length-stride;
   for(let j=0;j<stride;j++){
    h[at+j]=h[last+j];
    for(let axis=0;axis<3;axis++)p[3*(at+j)+axis]=p[3*(last+j)+axis];
   }
   h.length=last;p.length=last*3;
  }
  const bytes=Uint8Array.from(atob(cut.retainedF32),c=>c.charCodeAt(0)),dv=new DataView(bytes.buffer);
  if(bytes.length%(stride*12))throw Error('Malformed Park Street road fragments');
  for(let i=0;i<bytes.length;i+=12){
   p.push(dv.getFloat32(i,true),ROAD_SURFACE_OFFSET,dv.getFloat32(i+8,true));h.push(dv.getFloat32(i+4,true)-ROAD_SURFACE_OFFSET);
  }
 }
 applyStreetCut(positions,heights,0);applyStreetCut(junctionP,junctionH,1);
 applyStreetCut(seamP,seamH,2);applyStreetCut(lineP,lineH,3);
 const maryleboneCuts=terrain.network.streetDetail?.maryleboneRoadCuts;
 if(maryleboneCuts){
  applyStreetCut(positions,heights,0,maryleboneCuts);applyStreetCut(junctionP,junctionH,1,maryleboneCuts);
  applyStreetCut(seamP,seamH,2,maryleboneCuts);applyStreetCut(lineP,lineH,3,maryleboneCuts);
 }
 terrain.indexRoadFloor(positions,heights,junctionP,junctionH);
 mesh(positions,heights,-2);mesh(junctionP,junctionH,-3);if(seamP.length){mesh(seamP,seamH,-1);const seam=root.children[root.children.length-1];seam.name='Terrain-to-road display seams';seam.material.color.set('#969183');}
 const lg=new THREE.BufferGeometry();lg.setAttribute('position',new THREE.Float32BufferAttribute(lineP,3));lg.setAttribute('canopyHeight',new THREE.Float32BufferAttribute(lineH,1));const lm=new THREE.LineBasicMaterial({color:'#c9c9b6',depthWrite:false});patch(lm);const lines=new THREE.LineSegments(lg,lm);lines.position.y=.035;lines.name='lane_boundaries';lines.visible=false;lines.frustumCulled=false;root.add(lines);root.name='Terrain-draped ordinary roads and source elevated structures';root.userData={lanes:terrain.network.lanes.length,junctions:terrain.network.junctions.length};return root;
}
