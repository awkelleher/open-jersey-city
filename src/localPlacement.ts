import type { Road, StreetObject } from './data';

export const people = ['young_professional','student','resident','older','medical_female_posed','parent_stroller']
  .map(name => 'person_' + name);

export function objectSeed(o:StreetObject) {
  let seed=0;
  for(const c of o.id) seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  return Math.imul(seed,2654435761)>>>0;
}

// Choose once in data order so crossing the detail radius never changes a person's identity.
export function assignLocals(objects:StreetObject[]) {
  const locals=new Map<StreetObject,{name:string,angle:number}>();
  const placed=people.map(()=>[] as StreetObject[]);
  for(const o of objects) {
    if(o.kind!=='person') continue;
    const seed=objectSeed(o);
    const first=(seed>>>8)%people.length;
    let index=first;
    for(let i=0;i<people.length;i++) {
      const j=(first+i)%people.length;
      if(!placed[j].some(p=>(p.x-o.x)**2+(p.y-o.y)**2 < (j===5?18:10)**2)) {
        index=j;
        break;
      }
    }
    placed[index].push(o);
    locals.set(o,{name:people[index],angle:o.angle+((seed&255)/255-.5)*.22});
  }
  return locals;
}

// Illustrative foot traffic on the long mapped Harvard sidewalk. Interpolate
// along the centreline so walking clips can follow the same path as the feet.
export function cornerLocals(roads: Road[], objects: StreetObject[]): StreetObject[] {
  const way = roads.find(r => r.id === 'osm-way-1157544690' && r.kind === 'sidewalk');
  if (!way) return objects;
  const c = way.c;
  const result: StreetObject[] = [...objects,
    {id:'illustrative-pierce-bench',kind:'bench',x:1542.6,y:1969.65,angle:.35,provenance:'illustrative'},
    {id:'illustrative-pierce-mail',kind:'mailbox',x:1548.2,y:1971.82,angle:.35,provenance:'illustrative'},
  ];
  let start = 0;
  for (let i = c.length - 2; i >= 2; i -= 2) {
    const dx = c[i-2]-c[i], dy = c[i-1]-c[i+1], length = Math.hypot(dx,dy);
    for (const [j,d] of [16, 23, 31, 36, 42, 56, 68, 74, 81, 92, 101].entries()) {
      if (d < start || d >= start+length) continue;
      const offset = d<36 ? -.37 : j%2 ? .38 : -.38;
      const x = c[i]+(dx*(d-start)-dy*offset)/length;
      const y = c[i+1]+(dy*(d-start)+dx*offset)/length;
      if (objects.some(o=>Math.hypot(x-o.x,y-o.y)<1.8)) continue;
      result.push({id:'illustrative-harvard-'+j, kind:'person', x, y,
        angle:Math.atan2(dx,-dy)+(j%2 ? Math.PI : 0), sourceId:way.id, provenance:'illustrative'});
    }
    start += length;
  }
  return result;
}
