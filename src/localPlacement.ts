import type { StreetObject } from './data';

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
