import { pane } from './shopGlass';
import * as T from 'three';
import { ENV } from './env';
import { awningCanvas, cutLetters, paintBoard, signMaterial } from './shopFinish';

// Text and visual references are listed in COOLIDGE.md. Only the schematized
// finish and the placement of each opening are specified here, never leases.
export type Shop = 'bank'|'entrance'|'bankSide'|'burdick'|'paris'|'taco'|'verizon'|'wax'|'mini'|'top'|'book'|'realty'|'return';
const signs:Record<Shop,string>={
  bank:'Beacon Bank',entrance:'Beacon Bank',bankSide:'',burdick:'L.A. BURDICK',
  paris:'Paris Crêperie',taco:'TACO BELL   CANTINA',verizon:'verizon',wax:'EUROPEAN WAX CENTER',
  mini:'MiniLuxe',top:'TOPDRAWER',book:'BROOKLINE BOOKSMITH',realty:"Unlimited Sotheby’s",return:''
};
type Box=(x:number,y:number,z:number,w:number,h:number,d:number,color:number)=>void;
const blue=0x234477, bronze=0x302620;
const canvasMap=(c:HTMLCanvasElement)=>{
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t;
};
const panels=new Map<string,T.MeshStandardMaterial>();
function panel(kind:Shop,width:number,n:number,arch:boolean,entry:boolean) {
  const key=[kind,width.toFixed(1),n,entry].join(':');
  const cached=panels.get(key);if(cached) return cached;
  const bank=kind.startsWith('bank')||kind==='entrance';
  const c=document.createElement('canvas');
  c.width=Math.max(256,Math.round(width*146));c.height=600;
  const ctx=c.getContext('2d')!;
  const w=c.width, bay=w/n;
  function rect(x:number,y:number,a:number,b:number,color:string){
    ctx.fillStyle=color;ctx.fillRect(x,y,a,b);
  }
  let seed=801;
  const rand=()=> (seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  const field=bank?'#d6cab2':arch?'#ac674e':'#514942';
  rect(0,0,w,600,field);
  const h=bank?54:10, bw=bank?99:32;
  for(let row=0;row<600/h;row++)for(let x=-(row%2)*bw/2;x<w;x+=bw){
    ctx.globalAlpha=.08+rand()*.23;
    rect(x,row*h,bw-1,h-1,rand()<.5?'#f2d7ba':'#482515');
    ctx.globalAlpha=1;
  }
  rect(0,537,w,63,bank?'#837e79':'#a38e7c');
  rect(0,200,w,11,bank?'#e2d8c6':'#c4af95');
  for(let j=0;j<n;j++){
    const door=entry && j===Math.floor(n/2);
    const x=(j+.5)*bay,r=bay*(arch?.353:.44), spring=204;
    const rise=arch?Math.min(114,r*.82):1;
    const bottom=door?600:526;
    if(arch) for(let k=0;k<19;k++){
      ctx.beginPath();
      const a=Math.PI*(1+k/19), b=a+Math.PI/19-.008;
      ctx.ellipse(x,spring,r+24,rise+25,0,a,b);
      ctx.ellipse(x,spring,r,rise,0,b,a,true);ctx.closePath();
      ctx.fillStyle=bank?'#e2d8c6':k%4===1?'#eadbbb':'#8d4938';ctx.fill();
    }
    ctx.save();ctx.beginPath();ctx.moveTo(x-r,bottom);
    ctx.ellipse(x,spring,r,rise,0,Math.PI,Math.PI*2);ctx.lineTo(x+r,bottom);ctx.closePath();
    ctx.strokeStyle='#291e19';ctx.lineWidth=13;ctx.stroke();ctx.clip();
    const bg=ctx.createLinearGradient(0,143,0,564);
    bg.addColorStop(0,'#29414b');bg.addColorStop(.41,'#15191a');bg.addColorStop(.66,bank?'#685443':'#805435');bg.addColorStop(1,'#202426');
    ctx.fillStyle=bg;ctx.fillRect(x-r,85,2*r,530);
    // Illustrative room lighting and furniture behind the glazing.
    for(let i=-1;i<=1;i++) {
      const cx=x+i*r*.62;
      rect(cx,229,2,42,'#19171a');rect(cx-10,271,20,6,'#ffdfa2');
      rect(cx-6,276,12,3,'#fff7db');
    }
    if(bank) {
      // Low counters and the far wall are visible through the glass.
      rect(x-r,365,r*2,54,'#6a5f51');
      rect(x-r,361,r*2,6,'#cfbe9e');
      for(let k=-1;k<=1;k++)rect(x+r*k*.66,369,3,49,'#443b34');
    } else if(kind==='book'||kind==='top'||kind==='burdick') {
      for(let y=338;y<493;y+=47){
        for(let t=x-r;t<x+r;t+=10)rect(t,y-12-rand()*12,9,28,['#b49758','#523b30','#ccc4ac','#84422c'][Math.floor(rand()*4)]);
        rect(x-r,y+12,2*r,7,'#342415');
      }
    } else {
      for(let k=-1;k<=1;k++){rect(x+k*r*.64-18,392,36,7,'#ddbd86');rect(x+k*r*.64,396,4,46,'#211910');}
    }
    ctx.globalAlpha=.38;rect(x-r,181,2*r,365,'#1e3642');ctx.globalAlpha=1;
    for(let y=133;y<222;y+=35)rect(x-r,y,r*2,5,'#31261f');
    for(let t=x-r;t<x+r;t+=31)rect(t,80,5,140,'#2e241e');
    rect(x-r,210,2*r,13,'#36281f');
    if(door){
      ctx.globalAlpha=.48;rect(x-r,222,2*r,380,'#19282d');ctx.globalAlpha=1;rect(x-r,224,2*r,23,'#29211d');
      ctx.fillStyle='#f2d698';ctx.font='bold 18px Georgia';ctx.textAlign='center';
      if(bank)ctx.fillText('1324',x,242);
      rect(x-r,552,2*r,48,'#26211e');
    }
    if(bank){
      if(door){
        rect(x-r,173,r*2,69,'#221e19');
        for(let row=0;row<2;row++)for(let col=0;col<6;col++)
          rect(x-r+5+col*r/3,178+row*22,r/3-7,17,'#647072');
        ctx.font='bold 14px Georgia';ctx.fillStyle='#f7ebd4';ctx.fillText('1324',x,237);
      }
    }
    ctx.restore();
  }
  const map=canvasMap(c);
  const m=new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffd6a6,emissiveIntensity:.14,roughness:.68});
  m.onBeforeCompile=s=>{
    s.uniforms.uNight=ENV.uNight;
    s.fragmentShader='uniform float uNight;\n'+s.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      float lit = 1.-smoothstep(.47,.75,vMapUv.y);
      totalEmissiveRadiance += uNight*diffuseColor.rgb*vec3(1.3,.86,.51)*(.45+lit);
    `);
  };
  panels.set(key,m);return m;
}

function label(group:T.Group,text:string,x:number,y:number,z:number,w:number,h:number,bg:string,ink:string,font='Arial'){
  const c=document.createElement('canvas'); c.width=Math.ceil(120*w/h); c.height=120;
  const ctx=c.getContext('2d')!;paintBoard(ctx,c.width,120,bg);
  ctx.font='bold 76px '+font;ctx.textAlign='center';ctx.textBaseline='middle';cutLetters(ctx,text,c.width/2,64,ink,76,c.width*.92);
  const board=new T.Mesh(new T.PlaneGeometry(w,h),signMaterial(c));
  board.position.set(x,y,z);board.name=text;group.add(board);
}

export function shopFront(kind:Shop,len:number,group:T.Group,box:Box){
  const bank=kind==='entrance'||kind==='bank'||kind==='bankSide';
  const entry=kind==='entrance'||!bank&&kind!=='return';
  const arch=bank||['burdick','paris','taco','return'].includes(kind);
  const n=kind==='entrance'?1:Math.max(1,Math.round(len/(arch?3.15:3.6))), bay=len/n;
  const wall=new T.Mesh(new T.PlaneGeometry(len,4.1),panel(kind,len,n,arch,entry));
  wall.position.set(0,1.88,.069);wall.receiveShadow=true;group.add(wall);
  const frame=bank?0x282420:bronze;
  box(0,3.88,.17,len,.16,.38,frame);
  box(0,3.74,.145,len,.09,.27,0x977955);
  const title=signs[kind];
  if(bank){
    box(0,3.48,.11,len,.46,.13,0xd4c8ab);
    if(kind==='entrance')
      label(group,'S.S. PIERCE BUILDING',0,3.48,.184,Math.min(len*.93,3.8),.42,'#d4c8ab','#604621','Georgia');
  }
  for(let j=0;j<n;j++){
    const x=(j+.5)*bay-len/2,door=entry&&j===Math.floor(n/2),r=bay*(arch?.353:.44);
    for(const s of [-1,1]){
      box(x+s*r,1.49,.11,.066,2.49,.085,frame);
      if(door){
        box(x+s*r*.49,.29,.139,r*.93,.16,.045,0x524738);
        box(x+s*.088,1.24,.17,.026,.54,.075,0xb6965a);
      }
    }
    // Bonded plinths and stone returns make the door sit back from the piers.
    for(const side of [-1,1]){
      const jamb=x+side*(r+.102);
      if(bank || door){
        box(jamb,1.37,.184,.17,2.44,.234,bank?0xcaba9e:0x794a39);
        box(jamb,.31,.218,.22,.54,.32,0x857769);
        box(jamb,2.38,.22,.246,.12,.32,bank?0xe1d5be:0xb88664);
        for(let k=1;k<=4;k++) box(jamb,.55+k*.36,.303,.17,.014,.016,0x726554);
      }
    }
    const glass=pane(kind,2*r-.04,door?1.91:2.01,door,Math.abs(Math.round(group.position.x*7)+j));
    glass.position.set(x,door?1.245:1.392,.117);group.add(glass);
    box(x,door?2.21:2.365,.146,2*r,.048,.08,frame);
    if(door){
      box(x,.164,.18,r*2,.084,.4,0x857563);
      for(const side of [-1,1]){
        box(x+side*(r-.04),1.32,.28,.085,2.32,.40,frame);
        box(x+side*.095,1.23,.226,.038,.58,.052,0xceb27f);
      }
      box(x,2.29,.271,r*2,.085,.422,frame);
      box(x,1.19,.14,.055,2.1,.09,frame);
      if(bank)for(const s of [-1,1]){
        box(x+s*(r-.035),1.28,.184,.105,2.28,.26,frame);
        box(x+s*(r+.066),1.42,.187,.126,2.82,.27,0xd5c9b6);
        box(x+s*(r+.066),.396,.202,.13,.79,.31,0x817d75);
      }
    }
    else {
      box(x,.34,.13,2*r+.12,.095,.21,frame);
      box(x,.245,.16,2*r+.21,.125,.36,bank?0x928777:0xb39276);
      box(x,2.12,.136,2*r,.036,.054,frame);
      if(r>1.24 || bank)box(x,1.39,.137,.04,2.03,.07,frame);
    }
    box(x,2.44,.13,2*r+.08,.084,.125,frame);
    if(arch&&!bank&&kind!=='paris'){
      const rise=Math.min(.78,r*.82);
      for(let k=0;k<17;k++){
        const a=(k+.5)*Math.PI/17;
        const block=new T.Mesh(archBlock,k%4===0?stone:brick);
        block.scale.set(.115,Math.hypot(r*Math.sin(a),rise*Math.cos(a))*.173,.1);
        block.rotation.z=Math.atan2(r*Math.sin(a),rise*Math.cos(a));
        block.position.set(x+(r+.087)*Math.cos(a),2.526+(rise+.08)*Math.sin(a),.111);
        block.castShadow=block.receiveShadow=true;group.add(block);
      }
    }
    if(bank||kind==='paris'){
      const width=Math.min(bay*.88,2.78);
      const dome=new T.Mesh(new T.SphereGeometry(1,24,10,0,Math.PI,0,Math.PI/2),bank?awning:coffee);
      dome.scale.set(width*.5,.63,.91);dome.position.set(x,2.67,.104);
      dome.castShadow=dome.receiveShadow=true;group.add(dome);
      const lip=new T.Mesh(new T.CylinderGeometry(1,1,.236,32,1,true,-Math.PI/2,Math.PI),bank?awning:coffee);
      lip.scale.set(width*.5,1,.91);lip.position.set(x,2.552,.104);lip.castShadow=lip.receiveShadow=true;group.add(lip);
      if(bank){
        // Folded canvas hem and a narrow contrasting welt follow the curved valance.
        const welt=new T.Mesh(new T.CylinderGeometry(1,1,.019,32,1,true,-Math.PI/2,Math.PI),piping);
        welt.scale.set(width*.502,1,.915);welt.position.set(x,2.465,.104);group.add(welt);
      }
      if(door&&title)
        label(group,title,x,2.559,1.018,width*.68,.238,bank?'#113c80':'#362523','#ffffff');
    }
  }
  if(!bank&&kind!=='paris'&&title){
    const bg=kind==='burdick'?'#3b211a':kind==='taco'?'#231c2b':kind==='realty'?'#193452':kind==='wax'?'#9e3732':'#212124';
    const w=Math.min(len-.3,title.length*.38+1.2);
    if(kind==='burdick' && len>4){
      const at=len/2-.24;
      box(at,3.7,.77,.065,.075,1.42,frame);
      box(at,3.18,.88,.13,.78,1.09,frame);
      for(const side of [-1,1]){
        const face=new T.Group();
        face.position.set(at+side*.069,3.18,.88);face.rotation.y=side*Math.PI/2;
        label(face,title,0,0,0,1.04,.72,bg,'#ffe4aa','Georgia');group.add(face);
      }
    }
    box(0,3.37,.143,w+.12,.59,.19,frame);
    for(const y of [3.05,3.69])box(0,y,.2,w+.18,.045,.3,0x977955);
    // gooseneck lamps over the sign
    for(let k=0,m=Math.max(2,Math.round(w/1.7));k<m;k++){
      const x=((k+.5)/m-.5)*w;
      box(x,3.8,.36,.026,.026,.42,0x1b1a1a);box(x,3.75,.57,.13,.09,.13,0x1b1a1a);box(x,3.7,.57,.09,.016,.09,0xffe3a8);
    }
    label(group,title,0,3.37,.25,w,.53,bg,kind==='burdick'?'#ffe4aa':'#faf6e9',kind==='burdick'?'Georgia':'Arial');
  }
}
const piping=new T.MeshStandardMaterial({color:0xbdc5cc,roughness:.94,side:T.DoubleSide});
const awning=awningCanvas(blue);
const coffee=awningCanvas(0x4a3a30);

const archBlock=new T.BoxGeometry();
const stone=new T.MeshStandardMaterial({color:0xe9d6b5});
const brick=new T.MeshStandardMaterial({color:0x924631});
