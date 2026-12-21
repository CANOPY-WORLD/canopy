// The Viewer has already decoded context/terrain/road-network.json.gz.
// Keep the source edge and lane IDs with every visible line.
const extent = 4000;
const entities = {amp:'&', apos:"'", lt:'<', gt:'>', quot:'"'};
function decodeName(name) {
  return name.replace(/&(amp|apos|lt|gt|quot|#\d+|#x[\da-f]+);/gi, (literal, entity) => {
    if (entity[0] !== '#') return entities[entity.toLowerCase()];
    const hex = entity[1].toLowerCase() === 'x';
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code) : literal;
  }).trim();
}

function clipSegment(a, b) {
  let start = 0, end = 1;
  for (const axis of [0, 1]) {
    const delta = b[axis] - a[axis];
    if (!delta) {
      if (Math.abs(a[axis]) > extent) return null;
      continue;
    }
    const t = (-extent-a[axis])/delta, u = (extent-a[axis])/delta;
    start = Math.max(start, Math.min(t,u));
    end = Math.min(end, Math.max(t,u));
    if (end <= start) return null;
  }
  const at = t => a.map((v, i) => v+t*(b[i]-v));
  return [at(start), at(end)];
}

function clippedLines(shape) {
  const parts = [];
  let path;
  for (let i=1; i<shape.length; i++) {
    const clip = clipSegment(shape[i-1], shape[i]);
    if (!clip) { path = undefined; continue; }
    // x east, z south and elevation, in decimetres as used by the Bristol UI.
    const [a,b] = clip.map(([x,n,h]) => [Math.round(10*x), Math.round(-10*n), Math.round(10*h)]);
    if (a[0] === b[0] && a[1] === b[1]) continue;
    if (!path || a.some((v,k) => v !== path.at(-1)[k])) { path = [a]; parts.push(path); }
    path.push(b);
  }
  return parts;
}

function centre(street) {
  let total = 0, sx = 0, sz = 0;
  for (const {xz} of street.segments) for (let i=1; i<xz.length; i++) {
    const a=xz[i-1], b=xz[i], d=Math.hypot(b[0]-a[0], b[1]-a[1]);
    sx+=d*(a[0]+b[0])/2; sz+=d*(a[1]+b[1])/2; total+=d;
  }
  const x=sx/total, z=sz/total;
  let best=Infinity;
  for (const part of street.segments) {
    for (let i=1; i<part.xz.length; i++) {
      const [ax,az]=part.xz[i-1], dx=part.xz[i][0]-ax, dz=part.xz[i][1]-az;
      const t=Math.min(1, Math.max(0, ((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
      const px=ax+t*dx, pz=az+t*dz, d=(px-x)**2+(pz-z)**2;
      if (d < best) { best=d; street.anchor=[Math.round(px), Math.round(pz)]; }
    }
  }
}

// A divided road can have separate junction IDs for each carriageway. Group
// components with the same display name when their retained vertices are
// less than 30 m apart in plan. Keep every directed segment for highlighting.
function mergeNearby(components) {
  if (components.length < 2) return components;
  const radius = 300; // decimetres
  const parent = components.map((_, index) => index);
  function root(index) {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  }

  const cells = new Map();
  for (const [index, component] of components.entries()) {
    const vertices = component.segments.flatMap(segment => segment.xz);
    for (const [x, z] of vertices) {
      const cx = Math.floor(x / radius), cz = Math.floor(z / radius);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const neighbours = cells.get((cx + dx) + ',' + (cz + dz));
        if (!neighbours) continue;
        for (const [px, pz, previous] of neighbours) {
          if ((x - px) ** 2 + (z - pz) ** 2 < radius ** 2) {
            const a = root(index), b = root(previous);
            parent[Math.max(a, b)] = Math.min(a, b);
          }
        }
      }
    }
    for (const [x, z] of vertices) {
      const key = Math.floor(x / radius) + ',' + Math.floor(z / radius);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push([x, z, index]);
    }
  }

  const places = new Map();
  components.forEach((component, index) => {
    const group = root(index);
    if (!places.has(group)) places.set(group, component);
    else for (const segment of component.segments) places.get(group).segments.push(segment);
  });
  return [...places.values()];
}

export function roadIndex(network) {
  const parents=[], junctions=new Map(), rows=[];
  const root = id => {
    while (parents[id] !== id) { parents[id]=parents[parents[id]]; id=parents[id]; }
    return id;
  };
  const inside = p => Math.abs(p[0])<=extent && Math.abs(p[1])<=extent;
  for (const edge of network.edges) {
    const name=decodeName(edge.name || '');
    if (!name) continue;
    // One real lane per directed edge. Opposite carriageways retain separate geometry.
    const lane=network.lanes[edge.lanes[Math.floor(edge.lanes.length/2)]];
    if (!lane || lane.shape.length<2) continue;
    const lines=clippedLines(lane.shape);
    for (const [i,line] of lines.entries()) {
      const id=rows.length;
      parents.push(id);
      const structure=edge.structure || [];
      const segment={edge:edge.id, lane:lane.id, class:edge.type.replace(/^highway\./,''),
        bridge:Number(edge.level)>0 || structure.includes('bridge'),
        structural:Number(edge.level)>0 || structure.some(s=>['bridge','tunnel','covered'].includes(s)),
        xz:line.map(p=>p.slice(0,2)), heights:line.map(p=>p[2])};
      rows.push({name,segment});
      const share = node => {
        const k=name.toLocaleLowerCase('en-GB')+'\0'+node;
        if (!junctions.has(k)) junctions.set(k,id);
        else parents[root(id)]=root(junctions.get(k));
      };
      if (i===0 && inside(lane.shape[0])) share(edge.from);
      if (i===lines.length-1 && inside(lane.shape.at(-1))) share(edge.to);
    }
  }
  const groups=new Map();
  rows.forEach(({name,segment},i)=>{
    const group=root(i);
    if (!groups.has(group)) groups.set(group,{name,aliases:[],segments:[]});
    groups.get(group).segments.push(segment);
  });
  const byName = new Map();
  for (const component of groups.values()) {
    if (!byName.has(component.name)) byName.set(component.name, []);
    byName.get(component.name).push(component);
  }
  const streets = [...byName.values()].flatMap(mergeNearby);
  streets.forEach(centre);
  return {streets};
}
