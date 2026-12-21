import {plantMap} from './plant-texture.js';
// Street trees are authored in Y-up metres. Single-stem positions come from the scene.
// Source heights and nominal crown widths are applied after measuring each prototype.
export function streetTreeGeometry(THREE, mergeGeometries, form) {
  const [shape,offsetText]=form.split('/');
  const sweep=Number(offsetText||0);
  const isPlane = shape.startsWith('plane');
  const variant = shape.endsWith('-b') ? 1 : 0;
  const isPear = shape==='pear';
  const wood = [], leaves = [];
  const v = (x,y,z) => new THREE.Vector3(x,y,z);
  const up = v(0,1,0);
  const bark = isPlane ? ['#9c9b89','#b2ac91','#a7a58e'] : ['#625d52','#796f5d','#726c61'];
  const green = isPlane ? ['#719257','#82a35a','#92ac68','#647f4e'] : ['#708b50','#829d61','#92a869','#6a8650'];
  function colour(geometry, hex, materialPart, relief=0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const p = g.getAttribute('position');
    const colours = new Float32Array(p.count*3);
    const c = new THREE.Color(hex);
    for (let i=0; i<p.count; i++) {
      const factor = 1 + relief*Math.sin(3.8*p.getY(i)+6.7*p.getX(i)+4.1*p.getZ(i));
      colours.set([c.r*factor,c.g*factor,c.b*factor],i*3);
    }
    g.setAttribute('color',new THREE.BufferAttribute(colours,3));
    // Preserve the primitive UVs for the seamless bark and leaf patterns.
    materialPart.push(g);
  }
  function limb(a,b,base,tip,tone,sides=8) {
    const d=b.clone().sub(a);
    // A swept leader needs intermediate rings so its offshoots meet its bent axis.
    const rings=sweep ? Math.max(1,Math.ceil(d.length()/.12)) : 1;
    const g=new THREE.CylinderGeometry(tip,base,d.length(),sides,rings,false);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,d.normalize()));
    const mid=a.clone().lerp(b,.5);
    g.translate(mid.x,mid.y,mid.z);
    colour(g,bark[tone%bark.length],wood,.08);
  }
  function lump(at,radii,angle,tone,part) {
    const g=new THREE.IcosahedronGeometry(1,1);
    const p=g.getAttribute('position');
    for(let j=0;j<p.count;j++) {
      const q=v(p.getX(j),p.getY(j),p.getZ(j));
      const jitter=1+.088*Math.sin(13*q.x+7*q.y+5*q.z+angle)*Math.cos(6*q.z-3*q.y);
      p.setXYZ(j,q.x*jitter,q.y*jitter,q.z*jitter);
    }
    g.scale(...radii).rotateY(angle).translate(at.x,at.y,at.z);
    colour(g,tone,part,part===leaves?.15:.05);
  }
  const fork=isPlane ? v(.07,2.34,-.04) : v(.03,2.05,.02);
  const flare=isPlane?.27:.15;
  limb(v(0,0,0),v(0,.38,0),flare,isPlane?.2:.115,0,12);
  limb(v(0,.38,0),fork,isPlane?.2:.115,isPlane?.165:.085,1,12);
  const arms=isPlane ? 5 : isPear ? 6 : 7;
  for(let i=0;i<arms;i++) {
    const a=i*2.39996+variant*.74;
    const dir=v(Math.cos(a),0,Math.sin(a));
    const factor=(i*.24)/((isPear?5.31:4.88)-fork.y);
    const origin=isPlane?fork:fork.clone().lerp(v(.12,isPear?5.31:4.88,-.06),factor);
    const high=isPlane ? 3.28+(i%3)*.23 : 3.0+i*.22;
    const knuckle=dir.clone().multiplyScalar(isPlane?.58+.12*(i%3):.46+.12*(i%2));
    knuckle.y=high;
    limb(origin,knuckle,isPlane?.134:.075,isPlane?.102:.045,i);
    if(isPlane)lump(knuckle,[.17,.20,.16],a,bark[(i+1)%3],wood);
    for(let k=0;k<(isPlane?3:2);k++) {
      const sweep=a+(k-1)*.75+.12*Math.sin(i+variant);
      const lateral=isPlane?.49+k*.16:isPear?.38+.14*k:.52+.21*k;
      const twig=knuckle.clone().add(v(lateral*Math.cos(sweep),.85+.27*((i+k+variant)%3),lateral*Math.sin(sweep)));
      const tip=twig.clone().add(v(.19*Math.cos(sweep),.55,.19*Math.sin(sweep)));
      limb(knuckle,twig,isPlane?.052:.037,.021,i+k,6);
      limb(twig,tip,.023,.009,i+k+1,5);
      const s=.70+.10*((i+k+variant)%3);
      lump(tip,[s,isPlane?1.02:isPear?1.21:.73,s*.87],sweep,green[(i+k)%4],leaves);
    }
  }
  // The central cluster connects the crown lobes to a live upper leader.
  const centre=v(.12,isPlane?5.14:isPear?5.31:4.88,-.06);
  limb(fork,centre,isPlane?.105:.063,.028,1,7);
  lump(centre,[.95,isPlane?1.05:.90,.87],.6,green[1],leaves);
  const parts={wood:mergeGeometries(wood,false),leaves:mergeGeometries(leaves,false)};
  if(sweep){
    parts.leaves.computeBoundingBox();
    const bounds=parts.leaves.boundingBox;
    const offset=sweep*(bounds.max.x-bounds.min.x+bounds.max.z-bounds.min.z)/2;
    const lower=1.35,upper=bounds.min.y;
    for(const g of Object.values(parts)){
      const p=g.attributes.position,n=g.attributes.normal;
      for(let i=0;i<p.count;i++){
        const y=p.getY(i),fraction=Math.max(0,Math.min(1,(y-lower)/(upper-lower)));
        p.setX(i,p.getX(i)+fraction*offset);
        if(y>lower&&y<upper){
          const normal=v(n.getX(i),n.getY(i)-n.getX(i)*offset/(upper-lower),n.getZ(i)).normalize();
          n.setXYZ(i,normal.x,normal.y,normal.z);
        }
      }
      g.computeBoundingBox();
    }
  }
  return parts;
}

export function addStreetTrees({THREE,mergeGeometries,vegetation,sourceTrees,records}) {
  const bark=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.93,map:plantMap(THREE,'bark')});
  function leafMaterial(kind){
    return new THREE.MeshStandardMaterial({vertexColors:true,roughness:.88,map:plantMap(THREE,kind),
      alphaTest:.38,alphaToCoverage:true,side:THREE.DoubleSide});
  }
  const broadleaf=leafMaterial('plane'),rowanLeaf=leafMaterial('rowan');
  const dummy=new THREE.Object3D();
  const groups=new Map();
  for (const row of records) {
    const shape=row.form==='plane' ? (row.index%2?'plane-a':'plane-b') : row.form;
    const key=row.sweep?shape+'/'+row.sweep:shape;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  for (const [form,group] of groups) {
    const parts=streetTreeGeometry(THREE,mergeGeometries,form);
    const crown=parts.leaves.getAttribute('position');
    parts.leaves.computeBoundingBox();
    const height=parts.leaves.boundingBox.max.y;
    const instances=Object.entries(parts).map(([key,g])=>{
      const material=key==='wood'?bark:form.startsWith('rowan')?rowanLeaf:broadleaf;
      const m=new THREE.InstancedMesh(g,material,group.length);
      m.name='registered_'+form+'_'+key;
      return m;
    });
    group.forEach((row,j)=>{
      const [x,north,seed]=sourceTrees[row.index];
      const angle=row.yaw??seed*6.283, c=Math.cos(angle),s=Math.sin(angle);
      const ratio=row.crownRatio??1;
      let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
      for(let k=0;k<crown.count;k++) {
        const a=ratio*crown.getX(k),b=crown.getZ(k);
        const rx=c*a+s*b,rz=-s*a+c*b;
        x0=Math.min(x0,rx);x1=Math.max(x1,rx);z0=Math.min(z0,rz);z1=Math.max(z1,rz);
      }
      const horizontal=2*row.crown/(x1-x0+z1-z0);
      dummy.position.set(x,0,-north);
      dummy.rotation.set(0,angle,0);
      dummy.scale.set(horizontal*ratio,row.height/height,horizontal);
      dummy.updateMatrix();
      for(const mesh of instances)mesh.setMatrixAt(j,dummy.matrix);
    });
    for(const mesh of instances){
      mesh.instanceMatrix.needsUpdate=true;
      mesh.computeBoundingSphere();
      vegetation.add(mesh);
    }
  }
}
