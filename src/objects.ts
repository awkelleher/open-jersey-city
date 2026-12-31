import { objectSeed } from './localPlacement';
import type { ObjectHeights } from './objectGround';
import { BlenderModels } from './blenderModels';
import * as T from 'three';
import type { StreetObject } from './data';
import { ENV, lampLit } from './env';

const iron=0x293939, steel=0x879799, wood=0xad6538, dark=0x20222a, blue=0x174780;
const coats=[0xd75838,0x245f70,0xf1a52d,0x922f4d,0x384769,0x50876b,0xe8d8b7,0x825791];
const LIT=[0xff3120,0xffb01c,0x2fe08a], UNLIT=[0x3a120e,0x372814,0x103228];
const pair=[-1,1], half=Math.PI/2;
const V=T.Vector3;

function contactShadow() {
  const c=document.createElement('canvas');
  c.width=c.height=64;
  const ctx=c.getContext('2d')!;
  const ramp=ctx.createRadialGradient(32,32,0,32,32,32);
  ramp.addColorStop(0,'rgba(0,0,0,.47)');
  ramp.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=ramp;
  ctx.fillRect(0,0,64,64);
  return new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false});
}

// One shared draw per primitive across the entire neighbourhood, including clothing.
export class StreetObjects {
  group=new T.Group();
  private glow=new T.MeshLambertMaterial({emissive:0xffd895});
  private batches = [
    new T.BoxGeometry(), new T.CylinderGeometry(.5,.5,1,10),
    new T.SphereGeometry(.5,9,6), new T.TorusGeometry(.325,.023,6,24),
    new T.BoxGeometry(),new T.SphereGeometry(.5,10,6),
    new T.CylinderGeometry(.5,.39,1,9), new T.PlaneGeometry(),
  ].map((g,i)=>{
    const mat=i===7?contactShadow():i===4?new T.MeshLambertMaterial({transparent:true,opacity:.29,depthWrite:false}):
      i===5?this.glow:lampLit(new T.MeshLambertMaterial());
    const b=new T.InstancedMesh(g,mat,i<3?4096:512);
    b.frustumCulled=false;
    b.castShadow=i!==4 && i!==5 && i!==7;
    b.receiveShadow=true;
    b.count=0;
    this.group.add(b);
    return b;
  });
  /** 0 red, 1 amber, 2 green; set by main.ts once cars are about */
  signal:((id:string)=>number)|null=null;
  private lamps:{id:string;at:number;i:number}[]=[];
  private shows=new Map<string,number>();
  private last=new V(Infinity,0,0);
  private models=new BlenderModels(this.group,()=>this.last.setScalar(Infinity));
  constructor(private objects:StreetObject[],private heights:ObjectHeights) {}
  replace(items:StreetObject[],heights:ObjectHeights){
    this.objects=items;this.heights=heights;this.last.setScalar(Infinity);
  }
  update(pos:T.Vector3,enabled:boolean,alt:number) {
    this.group.visible=enabled&&alt<110;
    if(!this.group.visible) return;
    this.glow.emissiveIntensity=ENV.uNight.value*2;
    if(this.last.distanceToSquared(pos)<16) { this.change(); return; }
    this.last.copy(pos);
    this.lamps=[];
    this.models.reset();
    for(const b of this.batches) b.count=0;
    for(const o of this.objects) {
      const d=(o.x-pos.x)**2+(o.y+pos.z)**2;
      if(d>145**2) continue;
      this.model(o);
    }
    this.models.finish();
    for(const b of this.batches) {
      b.visible=b.count>0;
      b.instanceMatrix.needsUpdate=true;
      if(b.instanceColor) b.instanceColor.needsUpdate=true;
    }
  }

  private lamp(id:string,i:number) { return this.shows.get(id)===i?LIT[i]:UNLIT[i]; }
  /** Relight the signals that have changed. */
  private change() {
    if(!this.signal) return;
    const b=this.batches[1],c=new T.Color(),seen=new Set<string>();
    for(const {id} of this.lamps) if(this.shows.get(id)!==this.signal(id)) { this.shows.set(id,this.signal(id)); seen.add(id); }
    if(!seen.size) return;
    for(const l of this.lamps) if(seen.has(l.id)) b.setColorAt(l.at,c.setHex(this.lamp(l.id,l.i)));
    b.instanceColor!.needsUpdate=true;
  }

  private model(o:StreetObject) {
    const seed=objectSeed(o);
    const root=new T.Matrix4().makeRotationY(o.angle);
    root.setPosition(o.x,this.heights.get(o)!-.012,-o.y);
    if(o.kind==='bike') {
      const pitch=this.heights.slope.get(o)??0;
      root.multiply(new T.Matrix4().makeTranslation(.35*Math.sin(pitch),0,0))
          .multiply(new T.Matrix4().makeRotationZ(pitch));
    }
    const local=new T.Object3D(), color=new T.Color();
    const put=(i:number,c:number)=>{
      const b=this.batches[i];
      if(b.count>=b.instanceMatrix.count) return;
      local.updateMatrix();
      b.setMatrixAt(b.count,local.matrix.premultiply(root));
      b.setColorAt(b.count++,color.setHex(c));
    };
    const part=(i:number,c:number,x:number,y:number,z:number,w:number,h:number,d:number,rx=0,rz=0)=>{
      local.position.set(x,y,z); local.scale.set(w,h,d); local.rotation.set(rx,0,rz); put(i,c);
    };
    const rod=(c:number,w:number,x:number,y:number,z:number,X:number,Y:number,Z:number)=>{
      const dir=new V(X-x,Y-y,Z-z);
      local.position.set((X+x)/2,(Y+y)/2,(Z+z)/2);
      local.scale.set(w,dir.length(),w);
      local.quaternion.setFromUnitVectors(new V(0,1,0),dir.normalize()); put(1,c);
    };
    const box=part.bind(null,0), tube=part.bind(null,1), oval=part.bind(null,2);
    if(o.kind!=='signal') {
      const width=({bench:2.35,picnic:2.6,bike:2,station:3.7,shelter:3.6} as Record<string,number>)[o.kind]??.99;
      part(7,0xffffff,0,.031,0,width,1.02,1,-half);
    }
    if(o.wave) { // black slats bent in a wave: a deep seat that rises into the back
      const wave=[[.3,.37],[.27,.42],[.22,.45],[.17,.455],[.12,.45],[.07,.44],[.02,.43],[-.03,.425],[-.08,.425],[-.13,.435],[-.18,.46],[-.22,.5],[-.25,.55],[-.275,.605],[-.3,.66],[-.32,.715],[-.345,.77],[-.375,.82],[-.41,.86],[-.455,.88],[-.5,.875]];
      wave.forEach(([z,y],i)=>{ const [a,b]=wave[Math.max(0,i-1)],[c,d]=wave[Math.min(wave.length-1,i+1)]; box(0x1d2022,0,y,z,1.8,.055,.02,Math.atan2(b-d,a-c)); });
      for(const s of pair) { rod(0x1d2022,.06,s*.6,-.05,-.08,s*.6,.41,-.08); box(0x1d2022,s*.6,.4,-.02,.05,.03,.5); box(0x1d2022,s*.6,.012,-.08,.2,.02,.2); }
      return;
    }
    if(this.models.place(o,this.heights)) {
      const support=this.heights.benchSupport.get(o);
      if(support) {
        // The procedural root is 12 mm below the GLB origin.
        box(0x383339,support.x,.012-support.drop/2,0,.068,support.drop+.024,.12);
      }
      return;
    }
    // Keep a simple silhouette while the assigned model loads or if it fails.
    switch(o.kind) {
      case 'bench':
        for(const s of pair) {
          for(const z of pair) rod(iron,.062,s*.67,-.08,z*.21,s*.67,.435,z*.16);
          box(iron,s*.67,.402,0,.08,.082,.56);
          rod(iron,.055,s*.67,.39,-.19,s*.67,.91,-.31);
          rod(iron,.048,s*.67,.42,.18,s*.67,.665,.18);
          rod(iron,.048,s*.67,.665,.18,s*.67,.665,-.25);
        }
        for(let i=0;i<4;i++) box(wood,0,.468,i*.126-.19,1.81,.057,.112);
        for(let i=0;i<3;i++) box(wood,0,.604+i*.125,-.203-i*.029,1.81,.106,.052,-.22);
        break;
      case 'picnic':
        for(const s of pair) {
          box(wood,0,.46,s*.75,1.95,.08,.32);
          box(iron,s*.68,.385,0,.09,.08,1.7);
          for(const t of pair) rod(iron,.084,s*.68,-.065,t*.64,s*.68,.77,t*.17);
        }
        for(let i=-2;i<=2;i++) box(wood,0,.785,i*.158,2,.085,.145);
        break;
      case 'mailbox':
        for(const s of pair) for(const t of pair) box(blue,s*.255,.19,t*.22,.065,.46,.07);
        box(blue,0,.68,0,.64,.72,.57);
        tube(blue,0,1.035,0,.574,.641,.574,0,half);
        box(dark,0,1.046,.284,.49,.071,.025);
        box(blue,0,.981,.317,.524,.061,.086);
        box(0xe2e6dc,0,.758,.288,.253,.172,.01);
        box(blue,0,.79,.295,.227,.032,.01);
        break;
      case 'bin':
        tube(iron,0,.425,0,.55,.87,.55);
        for(let i=0;i<12;i++) tube(0x426056,Math.cos(i*.524)*.273,.436,Math.sin(i*.524)*.273,.033,.78,.033);
        tube(dark,0,.887,0,.594,.099,.594);
        oval(iron,0,.955,0,.59,.17,.59);
        box(dark,0,.81,.268,.31,.146,.055);
        break;
      case 'hydrant': {
        const red=0xb33624;
        tube(red,0,.369,0,.245,.77,.245);
        for(const y of [.08,.638,.74]) tube(red,0,y,0,.312,.055,.312);
        oval(red,0,.77,0,.29,.216,.29);
        tube(steel,0,.885,0,.08,.072,.08);
        tube(red,0,.495,0,.142,.46,.142,0,half);
        tube(iron,0,.459,.135,.164,.15,.164,half);
        break;
      }
      case 'fountain':
        tube(iron,0,.443,0,.186,.955,.186);
        part(6,steel,0,.916,0,.426,.137,.426);
        tube(steel,0,1.02,-.14,.06,.11,.06);
        break;
      case 'lamp':
        tube(iron,0,2.19,0,.109,4.48,.109);
        tube(iron,0,.31,0,.235,.72,.235);
        for(const y of [.66,4.33]) tube(iron,0,y,0,.194,.088,.194);
        part(5,0xfff2cf,0,4.624,0,.413,.537,.413);
        oval(iron,0,4.84,0,.47,.155,.47);
        tube(iron,0,4.94,0,.08,.133,.08);
        break;
      case 'rack':
        for(const s of pair) {
          tube(steel,0,.365,s*.312,.062,.82,.062);
          rod(steel,.062,0,.77,s*.312,0,.878,s*.217);
        }
        tube(steel,0,.878,0,.062,.455,.062,half);
        break;
      case 'station':
        box(iron,0,.062,0,3.44,.14,.436);
        for(let i=-1;i<=1;i++) box(blue,i*.84,.376,-.412,.166,.75,.27);
        box(iron,1.46,.87,0,.398,1.76,.211);
        box(0x44a8cb,1.46,1.59,.112,.376,.27,.025);
        box(steel,1.46,1.234,.114,.284,.28,.025);
        break;
      case 'bike': {
        const paint=coats[seed%8];
        for(const s of pair) {
          part(3,dark,s*.53,.35,0,1,1,1);
          for(let i=0;i<5;i++) tube(steel,s*.53,.35,0,.008,.635,.008,0,i*.628);
        }
        for(const [x,y] of [[-.53,.35],[.32,.87]]) {
          rod(paint,.039,x,y,0,-.04,.328,0);
          rod(paint,.038,x,y,0,-.21,.879,0);
        }
        rod(paint,.037,-.04,.328,0,-.236,.964,0);
        rod(steel,.037,.53,.35,0,.273,1.05,0);
        tube(dark,.273,1.05,0,.037,.484,.037,half);
        oval(dark,-.239,.956,0,.26,.084,.177);
        tube(iron,-.04,.328,0,.148,.062,.148,half);
        break;
      }
      case 'shelter':
        for(const s of pair) for(const t of pair) tube(iron,s*1.43,1.17,t*.56,.073,2.51,.073);
        box(iron,0,2.404,0,3.22,.144,1.52);
        box(0xe6b43d,0,2.34,.764,3.18,.052,.024);
        part(4,0x81bac9,0,1.276,-.56,2.85,2.09,.028);
        for(const s of pair) part(4,0x81bac9,s*1.43,1.276,0,.027,2.09,1.12);
        box(iron,0,1.05,-.56,2.87,.05,.072);
        break;
      case 'signal': {
        const r=o.reach!;
        // Illustrative traffic furniture. The lights change for the cars (driving.ts), not to any real timing.
        this.shows.set(o.id,this.signal?.(o.id)??0);
        const enamel=0x23312d;
        tube(enamel,-r,2.975,0,.205,6.35,.205);
        tube(enamel,-r,.49,0,.34,1.03,.34);
        for(const y of [1,5.87,6.23]) tube(enamel,-r,y,0,.27,.07,.27);
        rod(enamel,.16,-r,6.16,0,.43,6.16,0);
        rod(enamel,.075,-r,5.23,0,-r*.72,6.15,0);
        box(enamel,0,5.505,0,.47,1.19,.35);
        box(0x161917,0,5.505,0,.62,1.35,.062);
        for(const s of pair) for(let i=0;i<3;i++){
          const y=5.86-i*.35;
          tube(0x111414,0,y,s*.191,.317,.058,.317,half);
          this.lamps.push({id:o.id,at:this.batches[1].count,i});
          tube(this.lamp(o.id,i),0,y,s*.23,.255,.035,.255,half);
          box(enamel,0,y+.154,s*.274,.324,.036,.212);
        }
        break;
      }
    }
  }
}
