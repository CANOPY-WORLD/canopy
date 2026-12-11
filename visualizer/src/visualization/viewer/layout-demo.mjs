// Deterministic presentation commands. Coordinates are local to the furniture proposal.
import * as THREE from 'three';

const palette = {sage:0x749685, navy:0x364e6b, terracotta:0xb65f45, ivory:0xf3e9cf,
  teal:0x266b67, blue:0x4366a2, green:0x537d50, red:0xb94439, yellow:0xd8ad48,
  pink:0xd896a3, purple:0x856b9c, orange:0xce8045, black:0x303231, white:0xf5f1df};
const initial = {table:{shape:'rectangular',color:'ivory',x:0,z:0,scale:1},
  chairs:{shape:'straight',color:'sage',x:0,z:0,scale:1},kitchen:false};
const examples = [
  ['Round table','Replace the table with a round oak table.'],
  ['Chair design','Change the chairs to curved terracotta chairs.'],
  ['Move furniture','Move the table and chairs east by 0.6 m.'],
  ['Resize','Scale the table and chairs to 115%.'],
  ['Kitchen redesign','Redesign the kitchen with a stone island, walnut cabinets and brass lighting.']
];

function edit(previous, prompt) {
  const text = prompt.toLowerCase().replace(/[.!?]+$/,'').trim();
  const next = structuredClone(previous);
  if (/\b(re[- ]?design|restyle|upgrade|transform)\b/.test(text) && /\bkitchen\b/.test(text)) {
    next.kitchen = true;
    return next;
  }
  const targets = [];
  if (/\btables?\b/.test(text)) targets.push('table');
  if (/\bchairs?\b/.test(text)) targets.push('chairs');
  if (!targets.length) throw Error('Name the table, chairs, or kitchen in your instruction.');
  let changed = false;
  for (const target of targets) {
    const item = next[target];
    const shapes = target === 'table' ? ['round','rectangular','square'] : ['curved','straight','stool'];
    for (const shape of shapes) if (text.includes(shape)) {item.shape=shape;changed=true;}
    for (const name of Object.keys(palette)) if (new RegExp('\\b'+name+'\\b').test(text)) {item.color=name;changed=true;}
    if (target==='table' && /\boak\b/.test(text)) {item.color='oak';changed=true;}
    if (/\b(move|shift|slide)\b/.test(text)) {
      const dir = text.match(/\b(east|west|north|south|left|right)\b/)?.[1];
      const distance = Number(text.match(/(\d+(?:\.\d+)?)\s*(?:m\b|met(?:er|re)s?\b)/)?.[1]);
      if (!dir || !(distance>0 && distance<=2)) throw Error('Use a direction and a distance up to 2 m, e.g. “Move the chairs east by 0.5 m”.');
      const axis = ['north','south'].includes(dir)?'z':'x';
      item[axis] += distance*(['north','left','west'].includes(dir)?-1:1);
      if (Math.abs(item[axis])>2) throw Error('That move is outside the 2 m editing area. Try a shorter distance.');
      changed=true;
    }
    if (/\b(scale|resize|larger|smaller|bigger)\b/.test(text)) {
      const pct = text.match(/(\d+(?:\.\d+)?)\s*%/);
      if (pct && /\bto\b/.test(text)) item.scale=Number(pct[1])/100;
      else if (/larger|bigger|smaller/.test(text)) item.scale*=1+(/smaller/.test(text)?-1:1)*Number(pct?.[1]||15)/100;
      else throw Error('Specify an absolute size, e.g. “Scale the table to 120%”.');
      if (!(item.scale>=0.5 && item.scale<=1.75)) throw Error('Choose a size between 50% and 175%.');
      changed=true;
    }
  }
  if (!changed) throw Error('Try a preset, or specify a shape, color, move or scale.');
  return next;
}

function buildFurniture(state) {
  const group = new THREE.Group();
  const materials = new Map();
  function material(color,metal=false) {
    const key = color+':'+metal;
    if (!materials.has(key)) materials.set(key,new THREE.MeshStandardMaterial({color,
      metalness:metal ? .55 : .04, roughness:metal ? .32 : .62,side:THREE.DoubleSide}));
    return materials.get(key);
  }
  function part(parent,geometry,color,x,y,z,metal=false) {
    const mesh = new THREE.Mesh(geometry,material(color,metal));
    mesh.position.set(x,y,z);parent.add(mesh);return mesh;
  }
  const box = (p,w,h,d,c,x,y,z,m=false)=>part(p,new THREE.BoxGeometry(w,h,d),c,x,y,z,m);
  const cyl = (p,r1,r2,h,c,x,y,z,m=false)=>part(p,new THREE.CylinderGeometry(r1,r2,h,48),c,x,y,z,m);
  const oak=0xb58451, walnut=0x63412e, stone=0xe9e4d6, brass=0xba944e, charcoal=0x344640;
  const table = new THREE.Group();
  table.name='Proposal table';group.add(table);
  table.position.set(state.table.x,0,state.table.z);
  table.scale.setScalar(state.table.scale);
  const finish=palette[state.table.color]??oak;
  if (state.table.shape==='round') cyl(table,1.03,1.01,.085,finish,0,.77,0);
  else box(table,state.table.shape==='square'?1.55:2.15,.085,1.38,finish,0,.77,0);
  cyl(table,.23,.35,.68,walnut,0,.37,0);
  cyl(table,.42,.44,.065,brass,0,.045,0,true);
  for (const [x,z,angle] of [[0,1.06,0],[0,-1.06,Math.PI],[1.32,0,Math.PI/2],[-1.32,0,-Math.PI/2]]) {
    const chair = new THREE.Group();group.add(chair);chair.name='Proposal chair';
    chair.position.set(x*state.chairs.scale+state.chairs.x,0,z*state.chairs.scale+state.chairs.z);
    chair.rotation.y=angle;chair.scale.setScalar(state.chairs.scale);
    const fabric=palette[state.chairs.color];
    cyl(chair,.31,.29,.10,fabric,0,.47,0);
    for (const dx of [-.19,.19]) for (const dz of [-.18,.18])
      cyl(chair,.029,.023,.43,walnut,dx,.215,dz);
    if (state.chairs.shape==='curved') {
      part(chair,new THREE.CylinderGeometry(.31,.31,.37,32,1,true,-1.23,2.46),fabric,0,.68,0);
    } else if (state.chairs.shape==='straight') box(chair,.54,.40,.075,fabric,0,.68,.23);
  }
  // Joinery and serving counter sit behind the seating group.
  const premium=state.kitchen;
  box(group,5.6,1.04,.76,premium?walnut:0xb7b8ac,0,.52,-2.86);
  box(group,5.75,.10,.86,premium?stone:0xcacbc1,0,1.09,-2.86);
  for (let i=0;i<8;i++) {
    const x=-2.44+i*.695;
    box(group,.65,.84,.045,premium?walnut:0xe1dfd1,x,.54,-2.46);
    box(group,.19,.025,.03,premium?brass:charcoal,x,.83,-2.42,true);
  }
  if (premium) {
    const island=new THREE.Group();island.name='Stone serving island';group.add(island);
    island.position.set(3.05,0,-.45);
    box(island,1.05,.98,2.65,walnut,0,.49,0);
    for(let i=0;i<28;i++) box(island,.055,.90,.035,oak,.54,.49,-1.27+i*.094);
    box(island,1.29,.13,2.88,stone,0,1.045,0);
    for(const z of [-1.38,1.38]) box(island,1.29,1.02,.09,stone,0,.51,z);
    box(group,5.7,.90,.09,0x779b89,0,1.56,-3.19);
    // A shallow basin and arched tap define the working side of the island.
    box(island,.65,.022,.72,brass,0,1.12,-.68,true);
    box(island,.56,.03,.63,charcoal,0,1.13,-.68);
    const tap = part(island,new THREE.TorusGeometry(.13,.021,8,24,Math.PI),brass,0,1.35,-1.10,true);
    tap.rotation.y=Math.PI/2;
    cyl(island,.022,.022,.25,brass,0,1.23,-1.23,true);
    for(let i=0;i<5;i++) {
      const vein=box(island,1.06,.003,.015,0xb9b7a9,0,1.112,.12+i*.22);
      vein.rotation.y=.28+i*.04;
    }
    box(group,5.45,.06,.31,walnut,0,1.82,-3.04);
    for (const [i,tint] of [0xb96b51,stone,0x598572,0xceb99b].entries()) {
      const x=-1.8+i*1.15;
      cyl(group,.10,.14,.22,tint,x,1.96,-3.02);
      cyl(group,.085,.10,.075,tint,x,2.10,-3.02);
    }
    for(const x of [-1.9,0,1.9]) {
      cyl(group,.014,.014,.60,brass,x,2.79,-2.63,true);
      cyl(group,.10,.34,.22,brass,x,2.40,-2.63,true);
      cyl(group,.30,.30,.035,0xffedbf,x,2.28,-2.63);
    }
  }
  return group;
}

function release(root) {
  const mats=new Set();
  root.traverse(o=>{o.geometry?.dispose();if(o.material)mats.add(o.material);});
  mats.forEach(m=>m.dispose());root.removeFromParent();
}

export function openLayoutDemo({scene,office,renderer,camera,controls,anchor,invalidate,session}) {
  const panel=document.querySelector('#layout-editor');
  const form=panel.querySelector('form'), input=panel.querySelector('textarea');
  const output=panel.querySelector('output'), chips=panel.querySelector('[data-presets]');
  const tour=panel.querySelector('[data-tour]'), undo=panel.querySelector('[data-undo]');
  const signalController=new AbortController(), options={signal:signalController.signal};
  const previous={eye:camera.position.clone(),target:controls.target.clone(),planes:renderer.clippingPlanes,
    toneMapping:renderer.toneMapping};
  const hidden=[];
  for(const node of office.children) {
    if (/^(furniture__|lights__|Seated|Walker|Departing)/.test(node.name) && node.visible) {
      node.visible=false;hidden.push(node);
    }
  }
  const [east,north,up]=anchor;
  const origin=new THREE.Vector3(east,up,-north);
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.clippingPlanes=[
    new THREE.Plane(new THREE.Vector3(1,0,0),-east+5.2),new THREE.Plane(new THREE.Vector3(-1,0,0),east+5.2),
    new THREE.Plane(new THREE.Vector3(0,0,1),north+4.0),new THREE.Plane(new THREE.Vector3(0,0,-1),-north+4.0)
  ];
  document.body.classList.add('editing-layout');panel.hidden=false;
  function frame() {
    controls.target.copy(origin).add(new THREE.Vector3(.5,.55,-.4));
    const distance=Math.max(1,1.12/Math.max(.2,camera.aspect));
    camera.position.copy(controls.target).add(new THREE.Vector3(5.4,6.0,8.5).multiplyScalar(distance));
    controls.update();invalidate();
  }
  const observer=new ResizeObserver(frame);observer.observe(document.querySelector('#viewport'));
  let proposal,timer,step=0;
  function draw() {
    if(proposal) release(proposal);
    proposal=buildFurniture(session.state);proposal.position.copy(origin);scene.add(proposal);
    undo.disabled=!session.history.length;invalidate();
  }
  function stop() { clearTimeout(timer);timer=undefined;tour.textContent='Play demo'; }
  function apply(command) {
    try {
      const next=edit(session.state,command);
      session.history.push(session.state);session.state=next;draw();
      output.textContent='Applied · '+command;return true;
    } catch(e) {output.textContent=e.message;return false;}
  }
  form.addEventListener('submit',event=>{event.preventDefault();stop();apply(input.value);},options);
  chips.replaceChildren(...examples.map(([label,command])=>{
    const button=document.createElement('button');button.type='button';button.textContent=label;
    button.onclick=()=>{stop();input.value=command;input.focus();};return button;
  }));
  function playStep() {
    const example=examples[step++];input.value=example[1];apply(input.value);
    if(step<examples.length)timer=setTimeout(playStep,2300);else stop();
  }
  tour.addEventListener('click',()=>{
    if(timer){stop();return;}
    session.history.push(session.state);session.state=structuredClone(initial);step=0;
    tour.textContent='Stop demo';playStep();
  },options);
  undo.addEventListener('click',()=>{stop();if(session.history.length)session.state=session.history.pop();draw();output.textContent='Last edit undone.';},options);
  panel.querySelector('[data-reset]').addEventListener('click',()=>{
    stop();session.history.push(session.state);session.state=structuredClone(initial);draw();output.textContent='Original proposal restored.';
  },options);
  session.state??=structuredClone(initial);
  input.value=examples[0][1];output.textContent='';draw();frame();
  return ()=>{
    stop();observer.disconnect();signalController.abort();chips.replaceChildren();panel.hidden=true;
    document.body.classList.remove('editing-layout');release(proposal);
    hidden.forEach(node=>node.visible=true);renderer.clippingPlanes=previous.planes;renderer.toneMapping=previous.toneMapping;
    controls.target.copy(previous.target);camera.position.copy(previous.eye);controls.update();invalidate();
  };
}
