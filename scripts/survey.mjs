// Prioritize a walk without mixing unverified third-party records into civic data.
import {readFileSync,existsSync,mkdirSync,writeFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const {origin}=read('public/data/meta.json');
const roofs=read('src/pierceRoofs.json');
const home=join(homedir(),'.open-brookline'),dir=join(home,'pending');
const notes=[];
for(const file of existsSync(dir)?readdirSync(dir):[]){
  if(!/^[0-9a-f-]+\.json$/.test(file))continue;
  const n=read(join(dir,file));
  notes.push({file,target:n.pin.target,photo:!!n.photo});
}
const latScale=Math.PI/180*6378137,lonScale=latScale*Math.cos(origin.lat*Math.PI/180);
const candidates=read('public/data/buildings.json').features.filter(b=>Math.hypot(b.c[0]-1570,b.c[1]-1970)<200);
const comparison=process.argv[2]?read(process.argv[2]).features:[];
const inside=([x,y],r)=>{
  let hit=false;
  for(let i=0,j=r.length-2;i<r.length;j=i,i+=2){
    if((r[i+1]>y)!==(r[j+1]>y)&&x<(r[j]-r[i])*(y-r[i+1])/(r[j+1]-r[i+1])+r[i])hit=!hit;
  }
  return hit;
};
const features=candidates.map(b=>{
  const [x,y]=b.c,lat=origin.lat+y/latScale,lon=origin.lon+x/lonScale;
  const lidar=roofs[b.id.slice(5)];
  const distance=Math.round(Math.hypot(x-1570,y-1970));
  const gaps=[];
  if(['bldg-5d7fcd62','bldg-968a0e4b'].includes(b.id))gaps.push('Burdick entrance and adjacent parcel assignment');
  if(['bldg-10946677','bldg-8d6295a3'].includes(b.id))gaps.push('Booksmith entrance and adjacent parcel assignment');
  if(b.storefronts?.some(s=>s.status==='Vacant'))gaps.push('recent occupancy check');
  if(b.storefronts?.length>1)gaps.push('multi-tenant bay sequence');
  if(b.fac?.shop)gaps.push('shop order, doors, sign and awning');
  if(b.hProv==='estimated')gaps.push('height or storey count');
  if(!lidar)gaps.push('roof profile');
  if(b.fac?.mSrc==='estimated')gaps.push('wall material');
  const priority=(lidar?100:0)+(b.mhc?30:0)+(b.fac?.shop?25:0)+(b.hProv==='estimated'?15:0)+Math.min(30,b.h)-distance/5;
  const matches=comparison.filter(f=>{
    const g=f.geometry,polys=g?.type==='MultiPolygon'?g.coordinates:g?.type==='Polygon'?[g.coordinates]:[];
    return polys.some(poly=>inside([lon,lat],poly[0].flat())&&!poly.slice(1).some(r=>inside([lon,lat],r.flat())));
  }).map(f=>({id:f.properties.id,height:f.properties.height,levels:f.properties.num_floors}));
  return {type:'Feature',geometry:{type:'Point',coordinates:[lon,lat]},properties:{
    id:b.id,distance,priority:Math.round(priority),gaps,roofEstimate:lidar?.height??lidar?.ridge,
    pending:notes.filter(n=>n.target===b.id).map(n=>n.file),
    comparisonOnly:matches,
    mapillary:'https://www.mapillary.com/app/?lat='+lat+'&lng='+lon+'&z=18',
    panoramax:'https://api.panoramax.xyz/api/search?bbox='+[lon-.0005,lat-.0004,lon+.0005,lat+.0004].join(',')
  }};
}).sort((a,b)=>b.properties.priority-a.properties.priority);
mkdirSync(home,{recursive:true,mode:0o700});
writeFileSync(join(home,'survey.geojson'),JSON.stringify({type:'FeatureCollection',features,
  attribution:'Town of Brookline GIS, MassGIS, USGS and © OpenStreetMap contributors. Optional Overture Buildings under ODbL. Internal review only.'}),{mode:0o600});
console.log({within200m:candidates.length,estimatedHeight:candidates.filter(b=>b.hProv==='estimated').length,
  storefrontCandidates:candidates.filter(b=>b.fac?.shop).length,verified:candidates.filter(b=>b.verified).length,
  pending:notes.length,photos:notes.filter(n=>n.photo).length,comparisonRecords:comparison.length});
console.log('Local queue written to ~/.open-brookline/survey.geojson');
