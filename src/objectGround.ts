import * as THREE from 'three';
import { pierDecks, type World, type StreetObject } from './data';

import { assignLocals } from './localPlacement';

export class ObjectHeights extends Map<object, number> {
  locals:ReturnType<typeof assignLocals>;
  benchSupport=new Map<StreetObject,{x:number,drop:number}>();
  slope=new Map<StreetObject,number>();
  constructor(objects:StreetObject[]) {
    super();
    this.locals=assignLocals(objects);
  }
}

// Sample the same triangles the viewer draws, including raised sidewalk ribbons.
// Index only cells containing anchors, and discard the index after placement.
export function objectGround(world: World, ground: (x:number,y:number)=>number, ribbons: THREE.Mesh[]) {
  const key = (x:number,y:number) => Math.floor(x/12)*100000+Math.floor(y/12);
  const cells = new Map<number, {x:number;y:number}[]>();
  const anchors = [...world.objects,...world.transit.busStops];
  const heights = new ObjectHeights(world.objects);
  const contacts=new Map<StreetObject,{x:number,y:number}[]>();
  const probes = world.objects.flatMap(o=>{
    const local=heights.locals.get(o);
    if(o.kind==='bench'||o.kind==='rack'||o.kind==='bike'||local) {
      const a=local?.angle??o.angle;
      // Bench legs, rack rails and bike wheels span local X. Shoes and pram wheels run along local Z.
      const half=o.kind==='bike' ? .53 : o.kind==='rack' ? .72 : .873;
      const span=local?.name==='person_parent_stroller'?[0,1.29]:local?[-.3,.3]:[-half,half];
      const pts=span.map(d=>({
        x:o.x+d*(local?Math.sin(a):Math.cos(a)),
        y:o.y+d*(local?-Math.cos(a):Math.sin(a))
      }));
      contacts.set(o,pts);
      return pts;
    }
    return [];
  });

  const {cell,x0,y0,w,h} = world.meta.terrain, onPier = pierDecks(world);
  for (const p of [...anchors,...probes]) {
    const x=(p.x-x0)/cell,y=(p.y-y0)/cell;
    const i=Math.max(0,Math.min(w-2,Math.floor(x))),j=Math.max(0,Math.min(h-2,Math.floor(y)));
    const u=x-i,v=y-j,k=j*w+i,t=world.terrain;
    heights.set(p,(u+v<=1?t[k]*(1-u-v)+t[k+1]*u+t[k+w]*v:
      t[k+1]*(1-v)+t[k+w]*(1-u)+t[k+w+1]*(u+v-1))/10);
    if (onPier(p.x,p.y)!==undefined) heights.set(p,ground(p.x,p.y));
    const id=key(p.x,p.y);
    if (!cells.has(id)) cells.set(id,[]);
    cells.get(id)!.push(p);
  }
  for (const mesh of ribbons) {
    const a=mesh.geometry.getAttribute('position');
    for(let i=0;i<a.count;i+=3) {
      const x=a.getX(i),y=-a.getZ(i),bx=a.getX(i+1),by=-a.getZ(i+1),cx=a.getX(i+2),cy=-a.getZ(i+2);
      const det=(bx-x)*(cy-y)-(cx-x)*(by-y);
      if(Math.abs(det)<1e-8) continue;
      for(let ix=Math.floor(Math.min(x,bx,cx)/12);ix<=Math.floor(Math.max(x,bx,cx)/12);ix++)
        for(let iy=Math.floor(Math.min(y,by,cy)/12);iy<=Math.floor(Math.max(y,by,cy)/12);iy++)
          for(const p of cells.get(ix*100000+iy)??[]) {
            const u=((p.x-x)*(cy-y)-(p.y-y)*(cx-x))/det;
            const v=((p.y-y)*(bx-x)-(p.x-x)*(by-y))/det;
            if(u>=0&&v>=0&&u+v<=1) heights.set(p,Math.max(heights.get(p)!,a.getY(i)*(1-u-v)+a.getY(i+1)*u+a.getY(i+2)*v));
          }
    }
  }
  for(const [o,[a,b]] of contacts) {
    const ha=heights.get(a)!, hb=heights.get(b)!;
    const grade=(hb-ha)/Math.hypot(b.x-a.x,b.y-a.y);
    if(o.kind==='bike') {
      // A wheel may rest on either side of a curb. Pitch about the axle
      // midpoint, keeping the lower rim of each wheel at its contact height.
      const pitch=Math.asin(Math.max(-.45,Math.min(.45,grade)));
      heights.slope.set(o,pitch);
      heights.set(o,Math.max(ha,hb)-.53*Math.abs(Math.sin(pitch))+.35*(1-Math.cos(pitch))+.012);
      continue;
    }
    // Don't lean a whole figure over a curb discontinuity.
    if(Math.abs(grade)>.13) {
      if(o.kind==='bench') {
        heights.set(o,Math.max(ha,hb));
        heights.benchSupport.set(o,{x:ha<hb?-.873:.873,drop:Math.abs(hb-ha)});
      }
      continue;
    }
    heights.slope.set(o,Math.atan(grade));
    if(!heights.locals.has(o)) heights.set(o,(ha+hb)/2);
  }
  return heights;
}
