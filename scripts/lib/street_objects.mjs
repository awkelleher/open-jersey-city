import { project, pointInRing } from './geo.mjs';

const types = {
  bench:'bench', post_box:'mailbox', waste_basket:'bin', bicycle_parking:'rack',
  bicycle_rental:'station', drinking_water:'fountain', fire_hydrant:'hydrant',
  picnic_table:'picnic', street_lamp:'lamp', traffic_signals:'signal',
};
const round = n => Math.round(n * 100) / 100;
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
function nearest(s,x,y) {
  const t = Math.max(0,Math.min(s.len,(x-s.x)*s.u+(y-s.y)*s.v));
  return Math.hypot(x-s.x-t*s.u,y-s.y-t*s.v);
}

export function streetObjects(raw, {Grid, rails, transitLines, roads, buildings, trees, stores, busStops, inTown, chunk2, bboxOf}) {
  const lines = new Grid(32), walls = new Grid(32), occupied = new Grid(16), busy = new Grid(40);
  const features = [];
  const add = f => { features.push(f); occupied.insertPoint(f,f.x,f.y); };
  for (const p of [...trees,...busStops]) occupied.insertPoint(p,p.x,p.y);
  for (const p of [...stores,...busStops]) busy.insertPoint(p,p.x,p.y);
  for (const b of buildings) {
    const ring = chunk2(b.rings[0]);
    walls.insertBBox(ring,...bboxOf(ring));
  }
  const walks = [];
  const tracks = [...rails.filter(r=>!r.tunnel),...transitLines.filter(l=>['Green-C','Green-D'].includes(l.route))]
    .map(r=>({kind:'rail',w:r.route?4.2:3.2,c:r.c}));
  for (const r of [...roads,...tracks]) {
    if (r.bridge || r.tunnel) continue;
    let along = 0;
    for (let i=2;i<r.c.length;i+=2) {
      const [x,y,X,Y] = r.c.slice(i-2,i+2), len = Math.hypot(X-x,Y-y);
      if (!len) continue;
      const s = {x,y,len,u:(X-x)/len,v:(Y-y)/len,r,along};
      lines.insertBBox(s,Math.min(x,X),Math.min(y,Y),Math.max(x,X),Math.max(y,Y));
      if (['sidewalk','pedestrian','path'].includes(r.kind)) walks.push(s);
      along += len;
    }
  }
  const blocked = (x,y) => walls.query(x,y,.4).some(ring =>
    [[0,0],[.4,0],[-.4,0],[0,.4],[0,-.4]].some(([dx,dy]) => pointInRing([x+dx,y+dy],ring)));
  for (const e of raw.elements) {
    const t = e.tags;
    const kind = t.shelter_type==='public_transport' && t.amenity==='shelter' ? 'shelter' :
      [t.amenity,t.highway,t.emergency,t.leisure].map(k=>types[k]).find(Boolean);
    if (!kind) continue;
    const p = e.center ?? e;
    const [x,y] = project(p.lon ?? (e.bounds.minlon+e.bounds.maxlon)/2,p.lat ?? (e.bounds.minlat+e.bounds.maxlat)/2).map(round);
    if (!inTown(x,y)) continue;
    const id = 'osm-'+e.type+'-'+e.id;
    const near = lines.query(x,y,30).filter(s=>s.r.kind==='road'||(kind==='bench'&&['sidewalk','path'].includes(s.r.kind)))
      .sort((a,b)=>nearest(a,x,y)-nearest(b,x,y))[0];
    // Local X runs along the street. Face the nearest line with local +Z.
    let angle = near ? Math.atan2(near.v,near.u) : 0;
    if (near && (y-near.y)*near.u-(x-near.x)*near.v<0) angle+=Math.PI;
    // A signal node is often in the carriageway. Put its head overhead
    // and search outwards on either side for a clear mast footing.
    let reach;
    if (kind==='signal') {
      const base=angle+Math.PI/2;
      search: for (let r=(near?.r.w??10)/2+1;r<=26;r+=1) {
        for(const turn of [0,Math.PI,.45,-.45,Math.PI+.45,Math.PI-.45]) {
          const a=round(base+turn), X=x-r*Math.cos(a), Y=y-r*Math.sin(a);
          if (blocked(X,Y)||lines.query(X,Y,15).some(l=>['road','cycleway','crossing','rail'].includes(l.r.kind)&&nearest(l,X,Y)<l.r.w/2+.3)) continue;
          angle=a;
          reach=round(r);
          break search;
        }
      }
      if (!reach) { angle=base; reach=round((near?.r.w??10)/2+1); }
    }
    if (kind==='rack') angle+=Math.PI/2;
    add({id,kind,x,y,angle:round(angle),reach,provenance:'measured',anchor:e.type==='node'?'node':'bounds centre'});
    if (kind==='rack'||kind==='station') {
      for (const d of kind==='rack'?[.18]:[-.84,0,.84]) {
        const bx=round(x+d*Math.cos(angle)), by=round(y+d*Math.sin(angle));
        const clear = [-.53,0,.53].every(t=>!blocked(bx-t*Math.sin(angle),by+t*Math.cos(angle)));
        if (clear) add({id:'bike-'+id+'-'+d,kind:'bike',x:bx,y:by,angle:round(angle+Math.PI/2),sourceId:id,provenance:'illustrative'});
      }
    }
  }
  // Sample in metres along each way, independent of vertex density.
  for (const kind of ['lamp','person']) for (const s of walks) {
    const lamp = kind==='lamp';
    if (lamp && s.r.kind!=='sidewalk') continue;
    const step = lamp ? 34 : 6;
    const seed = Number(s.r.id.split('-').at(-1));
    for (let a=lamp?17:1+seed%5;a<s.along+s.len;a+=step) {
      if (a<s.along) continue;
      const n=Math.floor(a/step), hash = Math.imul(seed+n,2654435761)>>>0;
      const offset = lamp ? Math.min(.7,s.r.w*.36) : (hash%51-25)/100;
      const x=round(s.x+(a-s.along)*s.u-offset*s.v), y=round(s.y+(a-s.along)*s.v+offset*s.u);
      const commercial = busy.query(x,y,45).some(p=>distance(p,{x,y})<45);
      if (!commercial && (lamp || hash%8!==0)) continue;
      if (!inTown(x,y)||blocked(x,y)) continue;
      if (lines.query(x,y,15).some(l=>['road','cycleway','crossing','rail'].includes(l.r.kind)&&nearest(l,x,y)<l.r.w/2+.6)) continue;
      if (occupied.query(x,y,lamp?20:2).some(p=>distance(p,{x,y})<(lamp&&p.kind==='lamp'?20:p.kind==='shelter'?2:1.25))) continue;
      const angle = Math.atan2(s.v,s.u)+(lamp?0:(hash&256?1:-1)*Math.PI/2+(hash%91-45)/100);
      add({id:kind+'-'+s.r.id+'-'+n,kind,x,y,angle:round(angle),sourceId:s.r.id,provenance:'illustrative'});
    }
  }
  return features;
}
