// Node 24+, after npm run build.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {position,nextRun,times} from '../src/timetable.ts';
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const {routes}=read('public/data/rides.json');
assert.equal(routes.length,6);
let runs=0;
for(const route of routes){
  const {indices,stops,path}=route;
  assert.equal(stops.length,indices.length);
  assert.equal(indices.at(-1),path.length-1);
  for(let day=0;day<7;day++){
    for(let i=0;i<stops.length-1;i++){
      const run=nextRun(route,i,day,36000);
      assert(run&&run[2]&(1<<day));
      assert(run[0]+times(route,run)[i]>=36000);
    }
  }
  for(const run of route.runs){
    runs++;
    const t=times(route,run);
    t.forEach((sec,i)=>{
      if(i)assert(sec>t[i-1]);
      const p=position(route,run,run[0]+sec-3);
      assert.equal(p.i,i);assert.equal(p.door,1);
      assert(Number.isFinite(p.heading));
      const [x,y]=path[indices[i]];
      assert(Math.hypot(x-p.x,y-p.y)<1.7);
    });
  }
}
const keys=read('dist/data/blocks/index.json');
const tiled=keys.flatMap(k=>read('dist/data/blocks/'+k+'.json'));
const ids=a=>a.map(o=>o.id).sort();
assert.deepEqual(ids(tiled),ids(read('public/data/objects.json').features));
console.log({runs,tiles:keys.length,objects:tiled.length});
