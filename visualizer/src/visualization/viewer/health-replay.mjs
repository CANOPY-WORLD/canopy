import * as THREE from 'three';

function timeLabel(seconds) {
  return Math.floor(seconds/60)+':'+String(Math.floor(seconds)%60).padStart(2,'0');
}

function personMarker(color) {
  const person = new THREE.Group();
  const fabric = new THREE.MeshStandardMaterial({color});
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
  return {person,limbs,ring};
}

export function mountHealth({recording,config,camera,controls,overlay,signal,invalidate}) {
  const {people,duration_s:duration}=recording;
  if(recording.format!=='canopy-indoor-cohort-replay-v1'||people.length!==6||
    people.some(p=>p.trajectory.length!==duration+1||p.predictions.length!==7)) throw Error('Invalid cohort replay.');
  const inverse=new THREE.Matrix4().fromArray(config.officeToCorridor).invert();
  const card=document.querySelector('#health-card'), viewport=document.querySelector('#viewport');
  const canvas=viewport.querySelector('canvas');
  const labels=Object.fromEntries([...card.querySelectorAll('[data-value]')].map(el=>[el.dataset.value,el]));
  const picker=document.createElement('div');picker.className='cohort-picker';picker.setAttribute('aria-label','Follow a person');
  const selection=document.createElement('h2');card.querySelector('header').after(picker,selection);
  const previousEye=camera.position.clone(),previousTarget=controls.target.clone();
  const point=new THREE.Vector3(),offset=new THREE.Vector3();
  let selected=0,seconds=0,lastSecond=-1,first=true;
  const actors=people.map((data,index)=>{
    const avatar=personMarker(data.color);overlay.add(avatar.person);
    const positions=data.trajectory.map(p=>new THREE.Vector3(p.position[0],config.floorY,p.position[1]).applyMatrix4(inverse));
    const button=document.createElement('button'),badge=document.createElement('button');
    for(const el of [button,badge]){
      el.type='button';el.textContent=data.id.toUpperCase();el.title='Follow '+data.name;
      el.setAttribute('aria-label','Follow '+data.name);el.style.setProperty('--person-color',data.color);
      el.addEventListener('click',()=>choose(index),{signal});
    }
    badge.className='cohort-badge';viewport.append(badge);picker.append(button);
    return {...avatar,data,positions,button,badge};
  });
  function project(){
    for(const a of actors){
      point.copy(a.person.position);point.y+=2;point.project(camera);
      a.badge.hidden=point.z< -1||point.z>1||Math.abs(point.x)>.98||Math.abs(point.y)>.96;
      a.badge.style.left=((1+point.x)*50)+'%';a.badge.style.top=((1-point.y)*50)+'%';
    }
  }
  function choose(index){
    selected=index;
    for(const [i,a] of actors.entries()){
      a.ring.visible=i===selected;
      a.button.setAttribute('aria-pressed',String(i===selected));
      a.badge.setAttribute('aria-pressed',String(i===selected));
    }
    selection.textContent='Following '+actors[index].data.name;
    lastSecond=-1;seek(seconds);invalidate();
  }
  const ray=new THREE.Raycaster();
  let down;
  canvas.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];},{signal});
  canvas.addEventListener('click',e=>{
    if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)return;
    const rect=canvas.getBoundingClientRect();
    ray.setFromCamera({x:(e.clientX-rect.left)*2/rect.width-1,y:1-(e.clientY-rect.top)*2/rect.height},camera);
    const hit=ray.intersectObjects(actors.map(a=>a.person),true)[0];
    if(!hit)return;
    let node=hit.object;while(node&&node.parent!==overlay)node=node.parent;
    const i=actors.findIndex(a=>a.person===node);if(i>=0)choose(i);
  },{signal});
  function seek(value){
    seconds=THREE.MathUtils.clamp(value,0,duration);
    const i=Math.floor(seconds),j=Math.min(duration,i+1);
    for(const a of actors){
      a.person.position.lerpVectors(a.positions[i],a.positions[j],seconds-i);a.person.position.y+=.12;
      offset.subVectors(a.positions[j],a.positions[i]);
      if(offset.lengthSq()>.00001)a.person.rotation.y=Math.atan2(offset.x,offset.z);
      for(const {joint,phase} of a.limbs)joint.rotation.x=a.data.trajectory[i].activity==='Walking'?phase*.42*Math.sin(seconds*5.4):0;
    }
    const a=actors[selected],row=a.data.trajectory[i];
    point.copy(a.person.position);point.y+=.85;
    if(first){camera.position.copy(point).add(new THREE.Vector3(4.4,8.8,6.1));first=false;}
    else camera.position.add(offset.subVectors(point,controls.target));
    controls.target.copy(point);controls.update();camera.updateMatrixWorld();
    project();
    if(lastSecond!==i){
      const p=a.data.predictions.findLast(p=>p.seconds<=i);
      labels.breathing.textContent=p.breathing.toFixed(1);
      labels.sample.textContent=(p.seconds?'Prediction':'Initial value')+' at '+timeLabel(p.seconds);
      labels.time.textContent=timeLabel(i)+' / '+timeLabel(duration);labels.activity.textContent=row.activity;
      labels.temperature.textContent=row.environment.temperature.toFixed(1)+' °C';
      labels.humidity.textContent=row.environment.humidity.toFixed(1)+' %';
      labels.pm25.textContent=row.environment.pm25.toFixed(1)+' µg/m³';lastSecond=i;
    }
  }
  card.hidden=false;document.body.classList.add('health-view');
  controls.addEventListener('change',project);
  const resize=new ResizeObserver(project);resize.observe(viewport);
  signal.addEventListener('abort',()=>{
    controls.removeEventListener('change',project);resize.disconnect();picker.remove();selection.remove();
    actors.forEach(a=>a.badge.remove());card.hidden=true;document.body.classList.remove('health-view');
    controls.target.copy(previousTarget);camera.position.copy(previousEye);controls.update();
  },{once:true});
  choose(0);
  return seek;
}
