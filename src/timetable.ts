export type Route={line:string;path:number[][];stops:string[];indices:number[];runs:number[][];profiles:number[][][]};
export type Service={week:string;routes:Route[]};
const distances=new WeakMap<Route,number[]>();
function chain(r:Route){
  let a=distances.get(r);
  if(!a){
    a=[0];
    for(let i=1;i<r.path.length;i++){
      const [x,y]=r.path[i-1];
      a.push(a[i-1]+Math.hypot(r.path[i][0]-x,r.path[i][1]-y));
    }
    distances.set(r,a);
  }
  return a;
}
// Some minute-rounded bus times tie. Interpolate intermediate stops inside the published interval.
const offsets=new WeakMap<number[][],number[]>();
export function times(r:Route,run:number[]){
  const p=r.profiles[run[1]];
  if(offsets.has(p))return offsets.get(p)!;
  const t=p.map(a=>a[1]);
  for(let i=1;i<t.length;i++)if(t[i]<=t[i-1]){
    let j=i+1;
    while(j<t.length&&t[j]<=t[i-1])j++;
    if(j===t.length){
      for(let k=i;k<t.length;k++)t[k]=t[k-1]+18;
    }else for(let k=i;k<j;k++)t[k]=t[i-1]+(t[j]-t[i-1])*(k-i+1)/(j-i+1);
    i=j;
  }
  offsets.set(p,t);return t;
}
export function nextRun(r:Route,i:number,day:number,sec:number){
  let best=Infinity,chosen:number[]|undefined;
  for(const run of r.runs){
    if(!(run[2]&(1<<day)))continue;
    const dep=run[0]+times(r,run)[i];
    if(dep>=sec&&dep<best){best=dep;chosen=run}
  }
  return chosen;
}
export function position(r:Route,run:number[],seconds:number){
  const t=times(r,run),elapsed=seconds-run[0],last=t.length-1;
  let i=0;while(i<last&&elapsed>=t[i+1]-6)i++;
  const dwell=t[i]-elapsed;
  const f=i===last?0:Math.max(0,Math.min(1,-dwell/Math.max(1,t[i+1]-6-t[i])));
  const a=chain(r),start=a[r.indices[i]],end=a[r.indices[Math.min(last,i+1)]];
  const d=start+(end-start)*f*f*(3-2*f);
  function at(m:number){
    let k=1;
    while(k<a.length-1&&a[k]<m)k++;
    const u=Math.min(1,Math.max(0,(m-a[k-1])/Math.max(.001,a[k]-a[k-1])));
    return r.path[k].map((v,j)=>r.path[k-1][j]*(1-u)+v*u);
  }
  const [ax,ay]=at(d-5),[bx,by]=at(d+5),[x,y]=at(d);
  const heading=Math.atan2(bx-ax,by-ay),offset=r.line==='66'?1.6:0;
  return {x:x+offset*Math.cos(heading),y:y-offset*Math.sin(heading),heading,i,dwell,last,
    door:Math.max(0,Math.min(1,dwell,6-dwell))};
}
