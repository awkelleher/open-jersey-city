// Node 24+. Check the visual overlay against the current baked Town footprints.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {schedule,scheduledNodes} from '../src/frontageSchedule.ts';
const read = path => JSON.parse(readFileSync(path,'utf8'));
const footprints = new Map(read('public/data/buildings.json').features.map(b=>[b.id,b]));
const roofs=read('src/pierceRoofs.json');
assert.equal(Object.keys(roofs).length,6);
for(const [key,profile] of Object.entries(roofs)){
  assert(footprints.has('bldg-'+key) && profile.returns>100 && profile.ridge>0,key);
}
const tower=roofs['369ba636'];
assert(tower.height>tower.ridge && tower.apex.every(Number.isFinite));
const names=[];
for(const [id,faces] of schedule) for(const [edge,{shop}] of faces){
  if(!shop)continue;
  const ring=footprints.get(id).rings[0], i=2*edge, j=(i+2)%ring.length;
  const length=Math.hypot(ring[i]-ring[j],ring[i+1]-ring[j+1]);
  assert(length>1.8,id+' '+edge+' '+shop+' '+length);
  if(!['bank','bankSide','return'].includes(shop)) names.push(shop);
}
assert.deepEqual(names.sort(),['book','burdick','entrance','mini','paris','realty','taco','top','verizon','wax']);
assert(scheduledNodes.has('osm-node-2320137668'));
assert(scheduledNodes.has('osm-node-2458211526'));
console.log('Checked six Pierce roof profiles and the corner storefront schedule.');
