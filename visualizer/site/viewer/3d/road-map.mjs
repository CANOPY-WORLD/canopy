import * as THREE from 'three';
import {roadIndex} from './road-network-index.mjs';

const CELL = 500;
const key = (x,z) => Math.floor(x/CELL)+','+Math.floor(z/CELL);
const fold = text => text.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('en-GB').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const compact = text => fold(text).replaceAll(' ','');
const ranks = new Map([
  ...['motorway','trunk','primary'].map(k=>[k,0]),
  ...['secondary','tertiary'].map(k=>[k,1]),
  ...['living_street','residential','unclassified','pedestrian','service'].map(k=>[k,2])
]);
const roadRank = part => ranks.get(part.class.replace(/_link$/,'')) ?? 3;

function partAtAnchor(street) {
  const [x,z]=street.anchor;
  let nearest=Infinity, matched=street.segments[0];
  for(const part of street.segments) {
    for(let i=1;i<part.xz.length;i++) {
      const [ax,az]=part.xz[i-1], dx=part.xz[i][0]-ax, dz=part.xz[i][1]-az;
      const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
      const d=Math.hypot(x-ax-t*dx,z-az-t*dz);
      if(d<nearest){nearest=d;matched=part;}
    }
  }
  return matched;
}

function buildLookup(streets) {
  const grid = new Map();
  function anchor(id, x, z, part) {
    const cell = key(x,z);
    if (!grid.has(cell)) grid.set(cell,[]);
    grid.get(cell).push({id,x,z,part,rank:roadRank(part)});
  }
  const search = streets.map((street,id) => {
    // Place repeated candidate anchors so a long street can be labelled near either end.
    for (const part of street.segments) {
      const pts = part.xz;
      let travelled=0, mark=0;
      for (let i=1;i<pts.length;i++) {
        const [x,z]=pts[i-1], dx=pts[i][0]-x, dz=pts[i][1]-z, length=Math.hypot(dx,dz);
        while(length>0 && mark<=travelled+length) {
          const frac=(mark-travelled)/length;
          anchor(id,(x+frac*dx)/10,(z+frac*dz)/10,part);
          mark+=2000;
        }
        travelled+=length;
      }
    }
    const [x,z]=street.anchor;
    anchor(id,x/10,z/10,partAtAnchor(street));
    return {id,name:fold(street.name),terms:[street.name,...street.aliases].map(compact)};
  });
  return {grid,search};
}

// A long segment can cross a narrow screen while both OSM vertices are off-screen.
function crossesViewport(a,b,w,h) {
  let enter=0,exit=1;
  for(const [start,end,max] of [[a[0],b[0],w],[a[1],b[1],h]]) {
    const step=end-start;
    if(step===0){if(start<0||start>max)return false;continue;}
    const t0=-start/step,t1=(max-start)/step;
    enter=Math.max(enter,Math.min(t0,t1));exit=Math.min(exit,Math.max(t0,t1));
  }
  return enter<=exit;
}

function surfaceY(terrain,x,z,part) {
  if (!terrain.enabled) return terrain.roadOffset;
  if (!part.structural) return (terrain.parkFloor(x,z) ?? (terrain.localRoadHeight(x,-z)+terrain.roadOffset));
  let best=Infinity, height=part.heights[0]/10;
  for(let i=1;i<part.xz.length;i++){
    const [ax,az]=part.xz[i-1], dx=part.xz[i][0]-ax, dz=part.xz[i][1]-az;
    const t=Math.max(0, Math.min(1, ((10*x-ax)*dx+(10*z-az)*dz)/(dx*dx+dz*dz)));
    const distance=(10*x-ax-t*dx)**2+(10*z-az-t*dz)**2;
    if(distance<best){best=distance;height=(part.heights[i-1]+t*(part.heights[i]-part.heights[i-1]))/10;}
  }
  return height+terrain.roadOffset;
}

export function mountRoadMap(viewer, terrain, focusAt) {
  let streets;
  let lookup;
  const roadButton=document.querySelector('#road-toggle'), panel=document.querySelector('#road-panel');
  const input=panel.querySelector('input'), results=panel.querySelector('[data-results]');
  const info=panel.querySelector('[role=status]'), toggleLabels=panel.querySelector('[type=checkbox]');
  const canvas=document.querySelector('#road-overlay'), ctx=canvas.getContext('2d');
  const height=(x,z,part)=>surfaceY(terrain,x,z,part), point=new THREE.Vector3(), camera=viewer.camera;
  const labels=[];
  const lastWorld=new THREE.Matrix4(), lastProjection=new THREE.Matrix4();
  let lastTerrain;
  let selected=-1, open=false, dirty=true, announceAfterPaint=false;
  let count=0,timer=0,lastRank=-1,labelCap=0,selectedVisible=false;
  function hideLabelsFrom(first) {
    for(let i=first;i<labels.length;i++) labels[i].hidden=true;
  }
  function positionLabel(index,text,x,y,highlight) {
    let label=labels[index];
    if(!label) {
      label=document.createElement('span');
      label.className='road-map-label';
      label.setAttribute('aria-hidden','true');
      document.body.append(label);
      labels.push(label);
    }
    label.hidden=false;
    label.classList.toggle('highlighted',highlight);
    if(label.textContent!==text)label.textContent=text;
    label.style.left=x+'px';
    label.style.top=y+'px';
  }

  let shownRanks=[];
  const update=()=>{dirty=true;};
  // Native controls can invalidate a render without moving the camera.
  // Observe the camera matrix separately so a standing view keeps its labels.
  const panelLayout = new ResizeObserver(update);
  for (const el of [panel,document.getElementById('tabs')]) panelLayout.observe(el);
  panel.addEventListener('scroll',update,{passive:true});
  window.addEventListener('resize',update);
  function project(x,y,z,w,h) {
    point.set(x,y,z).project(camera);
    if(point.z < -1 || point.z>1 || !Number.isFinite(point.x+point.y)) return null;
    return [(point.x+1)*w/2,(1-point.y)*h/2];
  }
  function focus(id) {
    const s=streets[id],[x,z]=s.anchor.map(v=>v/10);
    focusAt(x, height(x,z,partAtAnchor(s)), z);
  }
  function select(id) {
    selected=id;
    selectedVisible=false;
    canvas.hidden=true;
    hideLabelsFrom(0);
    count=0;
    focus(id);
    input.value=streets[id].name;
    results.replaceChildren();
    info.textContent='';
    announceAfterPaint=true;
    update();
  }
  function findMatches() {
    announceAfterPaint=false;
    results.replaceChildren();
    const term=compact(input.value); if(!term){info.textContent='';return [];}
    const target=viewer.controls.target;
    const matches=[];
    for(const s of lookup.search) {
      const scores=s.terms.map(t=>t===term?0:t.startsWith(term)?1:t.includes(term)?2:3);
      const score=Math.min(...scores); if(score===3)continue;
      const item=streets[s.id];
      matches.push({id:s.id,score,distance:Math.hypot(item.anchor[0]/10-target.x,item.anchor[1]/10-target.z)});
    }
    matches.sort((a,b)=>a.score-b.score||a.distance-b.distance||streets[a.id].name.localeCompare(streets[b.id].name));
    for(const m of matches.slice(0,8)) {
      const item=streets[m.id], btn=document.createElement('button');
      btn.type='button'; btn.textContent=item.name;
      const detail=document.createElement('small');
      const [x,z]=item.anchor;
      detail.textContent=(Math.abs(x)<3000?'central':x<0?'west':'east')+' / '+(z<0?'north':'south')+' · '+(m.distance/1000).toFixed(1)+' km';
      btn.append(detail);btn.addEventListener('click',()=>select(m.id));results.append(btn);
    }
    info.textContent=matches.length ? (matches.length>8?'Showing 8 of '+matches.length:matches.length)+' matching locations' : 'No matching road';
    return matches;
  }
  input.addEventListener('input',findMatches);
  input.addEventListener('keydown',e=>{
    if(e.key==='Enter'){const [first]=findMatches();if(first){e.preventDefault();select(first.id);}}
    if(e.key==='ArrowDown'){e.preventDefault();results.querySelector('button')?.focus();}
  });
  results.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      (e.key==='ArrowDown'?e.target.nextElementSibling:e.target.previousElementSibling)?.focus();
    }
  });
  function display(value) {
    open=value;document.body.classList.toggle('roads-open',value);roadButton.setAttribute('aria-expanded',String(value));panel.hidden=!value;
    if(value) {
      streets??=roadIndex(terrain.network).streets;
      lookup??=buildLookup(streets);
      input.focus({preventScroll:true});
      update();
      tick();
    } else {
      clearTimeout(timer);
      hideLabelsFrom(0);
      canvas.hidden=true;
      selectedVisible=false;
      count=0;
      roadButton.focus({preventScroll:true});
    }
  }
  const dismiss = () => { if (open) display(false); };
  document.getElementById('tabs').addEventListener('click',event=>{
    if(event.target.closest('button,select') && !roadButton.contains(event.target)) dismiss();
  });
  document.getElementById('tabs').addEventListener('change',dismiss);
  panel.addEventListener('keydown',event=>event.stopPropagation());
  roadButton.addEventListener('click',()=>display(!open));
  panel.querySelector('[data-close]').addEventListener('click',()=>display(false));
  panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();display(false);}});
  panel.querySelector('[data-clear]').addEventListener('click',()=>{
    selected=-1;selectedVisible=false;canvas.hidden=true;input.value='';findMatches();input.focus();update();
  });
  toggleLabels.addEventListener('change',update);

  function blockedRects() {
    return [...document.querySelectorAll('#tabs,#road-panel,.navigation-control,.timebar,#model-card,#city-tools,#loading:not(.hide)')].filter(el=>
      !el.hidden && el.getClientRects().length && getComputedStyle(el).visibility!=='hidden'
    ).map(el=>el.getBoundingClientRect());
  }
  const overlap=(a,b)=>a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
  function paint(w,h,rects) {
    canvas.hidden=selected<0;
    const target=viewer.controls.target, distance=camera.position.distanceTo(target);
    const level=distance>2900?0:distance>1200?1:distance>450?2:3;
    const cap=w<600?[5,7,10,12][level]:[10,14,20,24][level];
    lastRank=level;labelCap=cap;selectedVisible=false;
    if(selected>=0) {
      const dpr=Math.min(devicePixelRatio||1,2);
      const width=Math.round(w*dpr),heightPixels=Math.round(h*dpr);
      if(canvas.width!==width)canvas.width=width;
      if(canvas.height!==heightPixels)canvas.height=heightPixels;
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
      ctx.beginPath();
      for(const part of streets[selected].segments) {
        let last=null;
        for(const [ix,iz] of part.xz){
          const x=ix/10,z=iz/10,y=height(x,z,part);
          const p=y===null?null:project(x,y+1,z,w,h);
          if(p){if(last)ctx.lineTo(...p);else ctx.moveTo(...p);
            if(crossesViewport(last??p,p,w,h))selectedVisible=true;
          }
          last=p;
        }
      }
      ctx.lineJoin='round';ctx.lineCap='round';ctx.lineWidth=6;ctx.strokeStyle='#fff';ctx.stroke();
      ctx.lineWidth=3.5;ctx.strokeStyle='#b9441b';ctx.stroke();
      if(announceAfterPaint && selectedVisible) {
        info.textContent='Highlighted: '+streets[selected].name;
        announceAfterPaint=false;
      }
    }
    shownRanks=[];count=0;
    if(!toggleLabels.checked){hideLabelsFrom(0);return;}
    const rad=Math.min(12000,Math.max(450,distance*3));
    const pool=[];
    for(let i=Math.max(-8,Math.floor((target.x-rad)/CELL));i<=Math.min(8,Math.floor((target.x+rad)/CELL));i++)
      for(let j=Math.max(-8,Math.floor((target.z-rad)/CELL));j<=Math.min(8,Math.floor((target.z+rad)/CELL));j++){
        for(const a of lookup.grid.get(i+','+j)||[]){
          if(a.rank>level)continue;
          const rough=project(a.x,target.y,a.z,w,h);if(!rough||rough[0]<-80||rough[0]>w+80||rough[1]<-80||rough[1]>h+80)continue;
          pool.push({a,priority:(a.id===selected?-2:a.rank)+Math.hypot(rough[0]/w-.5,rough[1]/h-.5)});
        }
      }
    pool.sort((a,b)=>a.priority-b.priority);
    const names=new Set(),occupied=[...rects];
    ctx.font='600 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
    for(const {a} of pool){
      if(count>=cap)break;
      const label=streets[a.id].name;
      if(names.has(label.toLowerCase()))continue;
      const y=height(a.x,a.z,a.part);if(y===null)continue;
      const p=project(a.x,y+2,a.z,w,h);if(!p)continue;
      const half=ctx.measureText(label).width/2+5;
      const area={left:p[0]-half,right:p[0]+half,top:p[1]-10,bottom:p[1]+10};
      if(area.left<3||area.top<3||area.right>w-3||area.bottom>h-3||occupied.some(r=>overlap(area,r)))continue;
      occupied.push(area);names.add(label.toLowerCase());
      positionLabel(count,label,p[0],p[1],a.id===selected);
      count++;shownRanks.push(a.rank);
    }
    hideLabelsFrom(count);
  }
  function tick() {
    timer=setTimeout(tick,100);
    if(!dirty && lastTerrain===terrain.enabled && lastWorld.equals(camera.matrixWorld) && lastProjection.equals(camera.projectionMatrix))return;
    lastTerrain=terrain.enabled;
    lastWorld.copy(camera.matrixWorld);
    lastProjection.copy(camera.projectionMatrix);
    dirty=false;
    paint(innerWidth,innerHeight,blockedRects());
  }
  return {readout:()=>({open,visibleLabels:count,cap:labelCap,maxRank:lastRank,drawnRanks:[...shownRanks],selected:selected<0?null:streets[selected].name,selectedVisible})};
}
