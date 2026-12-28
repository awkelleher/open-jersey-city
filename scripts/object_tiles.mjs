import { readFileSync } from 'node:fs';

// Keep canonical source data intact. Production and dev serve the same tile bytes.
export function objectTiles(){
  function generate(){
    const buckets=new Map(),files=new Map();
    const {features}=JSON.parse(readFileSync('public/data/objects.json','utf8'));
    for(const o of features){
      const key=Math.floor(o.x/384)+'_'+Math.floor(o.y/384);
      if(!buckets.has(key))buckets.set(key,[]);
      buckets.get(key).push(o);
    }
    for(const [key,bucket] of buckets)files.set(key+'.json',JSON.stringify(bucket));
    files.set('index.json',JSON.stringify([...buckets.keys()]));
    return files;
  }
  return {name:'brookline-object-tiles',
    configureServer(server){
      const files=generate();
      server.middlewares.use('/data/blocks',(req,res,next)=>{
        const payload=files.get(req.url.slice(1));
        if(!payload)return next();
        res.setHeader('Content-Type','application/json');res.end(payload);
      });
    },
    generateBundle(){
      for(const [name,source] of generate())this.emitFile({type:'asset',fileName:'data/blocks/'+name,source});
    }};
}
