import * as THREE from 'three';

function timeLabel(seconds) {
  return Math.floor(seconds/60)+':'+String(Math.floor(seconds)%60).padStart(2,'0');
}

function personMarker() {
  const person = new THREE.Group();
  const fabric = new THREE.MeshStandardMaterial({color:0x117768});
  const trousers = new THREE.MeshStandardMaterial({color:0x233e51});
  const skin = new THREE.MeshStandardMaterial({color:0xc18b68});
  function add(parent,geometry,material,x,y,z) {
    const part = new THREE.Mesh(geometry,material);
    part.position.set(x,y,z);parent.add(part);return part;
  }
  add(person,new THREE.CapsuleGeometry(.20,.34,6,14),fabric,0,1.13,0);
  add(person,new THREE.SphereGeometry(.155,16,12),skin,0,1.62,0);
  const limbs=[];
  for (const side of [-1,1]) {
    for (const arm of [true,false]) {
      const joint = new THREE.Group();
      joint.position.set(side*(arm ? .225 : .115),arm?1.40:.83,0);
      person.add(joint);
      add(joint,new THREE.CapsuleGeometry(arm ? .066 : .089,arm ? .36 : .55,5,12),arm?fabric:trousers,0,arm?-.24:-.38,0);
      limbs.push({joint,phase:arm?-side:side});
    }
  }
  const ring = add(person,new THREE.RingGeometry(.43,.51,48),new THREE.MeshBasicMaterial({
    color:0x00b999,side:THREE.DoubleSide,depthTest:false}),0,.025,0);
  ring.rotation.x=-Math.PI/2;ring.renderOrder=3;
  return {person,limbs};
}

export function mountHealth({recording,config,camera,controls,overlay,signal}) {
  const {trajectory,predictions,duration_s:duration}=recording;
  if (recording.format!=='canopy-indoor-breathing-recording-v1' || !recording.synthetic ||
      trajectory.length!==duration+1 || trajectory.some((p,i)=>p.seconds!==i) ||
      !predictions.length || predictions[0].seconds!==0 || predictions.at(-1).seconds!==duration)
    throw Error('Unsupported or incomplete indoor recording');
  const inverse = new THREE.Matrix4().fromArray(config.officeToCorridor).invert();
  const positions = trajectory.map(p=>new THREE.Vector3(p.position[0],config.floorY,p.position[1]).applyMatrix4(inverse));
  const card=document.querySelector('#health-card');
  const labels=Object.fromEntries([...card.querySelectorAll('[data-value]')].map(node=>[node.dataset.value,node]));
  const previousEye=camera.position.clone(), previousTarget=controls.target.clone();
  const {person,limbs}=personMarker();
  overlay.add(person);
  document.body.classList.add('health-view');
  card.hidden=false;
  let last=-1;
  const target=new THREE.Vector3(), shift=new THREE.Vector3();
  function seek(seconds) {
    const t=THREE.MathUtils.clamp(seconds,0,duration),i=Math.floor(t),next=Math.min(i+1,duration);
    const row=trajectory[i],walk=row.activity==='Walking';
    person.position.lerpVectors(positions[i],positions[next],t-i);
    person.position.y+=.12;
    const delta=shift.subVectors(positions[next],positions[i]);
    if (delta.lengthSq()>.00001) person.rotation.y=Math.atan2(delta.x,delta.z);
    for(const {joint,phase} of limbs) joint.rotation.x=walk ? phase*.42*Math.sin(t*5.4) : 0;
    target.copy(person.position);target.y+=.85;
    if(last<0) camera.position.copy(target).add(new THREE.Vector3(2.8,6.3,4.3));
    else camera.position.add(shift.subVectors(target,controls.target));
    controls.target.copy(target);controls.update();
    if(i!==last) {
      const sample=predictions.findLast(p=>p.seconds<=i);
      labels.breathing.textContent=sample.breathing.toFixed(1);
      labels.sample.textContent=(sample.seconds===0?'Initial value':'Prediction')+' at '+timeLabel(sample.seconds);
      labels.time.textContent=timeLabel(i)+' / '+timeLabel(duration);
      labels.activity.textContent=row.activity;
      labels.temperature.textContent=row.environment.temperature.toFixed(1)+' °C';
      labels.humidity.textContent=row.environment.humidity.toFixed(1)+' %';
      labels.pm25.textContent=row.environment.pm25.toFixed(1)+' µg/m³';
    }
    last=i;
  }
  signal.addEventListener('abort',()=>{
    card.hidden=true;document.body.classList.remove('health-view');
    controls.target.copy(previousTarget);camera.position.copy(previousEye);controls.update();
  },{once:true});
  return seek;
}
