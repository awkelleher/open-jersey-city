// For trusted self-hosted previews only. No public file serving or list endpoint.
import { mkdir, writeFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function intake(){
  const install=server=>void server.middlewares.use('/field-note',async(req,res)=>{
    const end=code=>{res.writeHead(code,{'Cache-Control':'no-store'});res.end();};
    if(req.method!=='POST')return end(405);
    if(!req.headers.host || !['https://','http://'].some(protocol=>req.headers.origin===protocol+req.headers.host)
      || req.headers['content-type']!=='application/json'||req.headers['x-field-note']!=='1')return end(403);
    const limit=4*1024*1024;
    if(!Number(req.headers['content-length']) || Number(req.headers['content-length'])>limit)return end(413);
    try{
      const chunks=[];let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>limit)return end(413);chunks.push(chunk);}
      const {pin,text,photo,date,consent,proposal}=JSON.parse(Buffer.concat(chunks).toString());
      const short=s=>typeof s==='string'&&s.length<=240;
      if(consent!==true || !short(pin?.place)||!short(pin.mode)||!short(date)
        || typeof text!=='string'||text.length>800||(!text.trim()&&!photo&&!proposal)
        || (proposal!==undefined && (!/^bldg-[a-z0-9-]+$/i.test(pin.target)||!Number.isFinite(proposal?.height)
          ||proposal.height<1||proposal.height>150||!short(proposal.sign)||proposal.sign.length>68
          ||!short(proposal.colour)||!/^#[a-f0-9]{6}$/i.test(proposal.colour)))
        || (photo!==undefined && (typeof photo!=='string'||!/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(photo)))
        || !Number.isFinite(pin.lat)||!Number.isFinite(pin.lon)
        || Math.abs(pin.lat-42.325)>.07||Math.abs(pin.lon+71.14)>.09)return end(400);
      const {lat,lon,place,mode}=pin;
      const entry={pin:{lat,lon,place,mode,target:short(pin.target)?pin.target:undefined,
        heading:Number.isFinite(pin.heading)?pin.heading:undefined,height:Number.isFinite(pin.height)?pin.height:undefined},
        proposal:proposal?{height:proposal.height,sign:proposal.sign,colour:proposal.colour}:undefined,
        text,photo,date,received:new Date().toISOString(),rights:'Review only. No publication permission.'};
      const dir=join(homedir(),'.open-brookline','pending');
      await mkdir(dir,{recursive:true,mode:0o700});
      if((await readdir(dir)).length>=500)return end(507);
      await writeFile(join(dir,randomUUID()+'.json'),JSON.stringify(entry),{mode:0o600,flag:'wx'});
      end(201);
    }catch(e){end(e instanceof SyntaxError||e instanceof TypeError?400:500);}
  });
  return {name:'private-field-inbox',configurePreviewServer:install,configureServer:install};
}
