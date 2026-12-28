import type { StreetObject } from './data';

const base=import.meta.env.BASE_URL+'data/blocks/';
async function read<T>(file:string,signal?:AbortSignal):Promise<T>{
  const response=await fetch(base+file+'.json',{signal});
  if(!response.ok)throw Error('Street objects unavailable');
  return response.json();
}
export async function objectTiles(replace:(items:StreetObject[])=>void){
  const index=new Set(await read<string[]>('index'));
  const tiles=new Map<string,StreetObject[]>();
  let last='',request:AbortController|undefined,retry=0;
  return (x:number,y:number)=>{
    const keys:string[]=[];
    // A 200 m buffer covers the 145 m drawing radius on both sides of a seam.
    for(let i=Math.floor((x-200)/384);i<=Math.floor((x+200)/384);i++)
      for(let j=Math.floor((y-200)/384);j<=Math.floor((y+200)/384);j++){
        const key=i+'_'+j;if(index.has(key))keys.push(key);
      }
    const id=keys.join('/');
    if(last===id||performance.now()<retry)return;
    request?.abort();last=id;
    const {signal}=request=new AbortController();
    Promise.all(keys.map(k=>tiles.get(k)??read<StreetObject[]>(k,signal))).then(rows=>{
      if(signal.aborted)return;
      tiles.clear();keys.forEach((k,i)=>tiles.set(k,rows[i]));
      replace(rows.flat());
    }).catch(()=>{
      if(signal.aborted)return;
      last='';retry=performance.now()+3000;
    });
  };
}
