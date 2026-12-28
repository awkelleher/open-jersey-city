// Uniforms shared by every custom shader (facades, roads, terrain, trees).
// atmosphere.ts writes them each frame from the weather and the time of day.
import * as THREE from 'three';

export const ENV = {
  uTime: { value: 0 },
  /** 0 = full daylight, 1 = night (drives lit windows) */
  uNight: { value: 0 },
  /** 0 dry … 1 soaked (rain) */
  uWet: { value: 0 },
  /** 0 none … 1 fully snow covered */
  uSnow: { value: 0 },
  /** 1 = interior mapping behind windows (high quality) */
  uInterior: { value: 1 },
  /** colour of the sky near the horizon, for cheap wet reflections */
  uSkyCol: { value: new THREE.Color('#c9d3dc') },
};

/** GLSL helpers shared by the shaders. */
export const GLSL_COMMON = /* glsl */ `
// Wrap first: at town coordinates (kilometres x frequency) the products outgrow 32-bit floats and the
// noise collapses into a visible dot grid.
float obH21(vec2 p) { p = mod(p, 289.0); p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float obNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(obH21(i), obH21(i + vec2(1.0, 0.0)), f.x), mix(obH21(i + vec2(0.0, 1.0)), obH21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float obFbm(vec2 p) { return obNoise(p) * 0.55 + obNoise(p * 2.13 + 7.1) * 0.3 + obNoise(p * 4.7 + 3.3) * 0.15; }
`;

// Packed linear texture. R is aggregate, G is unsealed cracks, B is tar repairs.
// World-space sampling keeps wear continuous across adjoining road ribbons.
let wear: THREE.CanvasTexture | undefined;
export function surfaceWear() {
  if (wear) return wear;
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d')!;
  let seed = 743;
  const rand = () => (seed = Math.imul(seed,1664525)+1013904223 >>> 0)/4294967296;
  const pixels = ctx.createImageData(1024,1024);
  for(let i=0;i<pixels.data.length;i+=4) {
    pixels.data[i]=rand()*255;
    pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  ctx.globalCompositeOperation='lighter';
  const crack=(x:number,y:number,a:number,n:number,seal:boolean)=>{
    ctx.beginPath(); ctx.moveTo(x,y);
    for(let i=0;i<n;i++) {
      a+=(rand()-.5)*.87;
      x+=Math.cos(a)*6; y+=Math.sin(a)*6;
      ctx.lineTo(x+rand()*4,y+rand()*4);
    }
    ctx.strokeStyle=seal?'#0000ca':'#00ed00';
    ctx.lineWidth=seal?4.7:.65+rand()*1.5;
    ctx.stroke();
  };
  for(let i=0;i<22;i++){
    const x=rand()*1024,y=rand()*1024;
    crack(x,y,rand()*6,15+rand()*52,i<3);
    crack(x,y,rand()*6,19,false);
  }
  wear=new THREE.CanvasTexture(c);
  wear.wrapS=wear.wrapT=THREE.RepeatWrapping;
  wear.anisotropy=4;
  return wear;
}

// Generic illustrated displays, never tenant records. Each tile has a fascia
// above a display, sampled separately so the merchandise can sit behind glass.
export function shopAtlas(frontage = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 6 * 512;
  const ctx = canvas.getContext('2d')!;
  const colours = ['#354342','#514842','#33404a','#484b43','#484247','#393a40'];
  const goods = ['#d99947','#ac4635','#ecdaac','#518977','#c97e67','#64879c'];
  let seed = 19;
  const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  const rect = (x:number,y:number,w:number,h:number,c:string) => {
    ctx.fillStyle=c; ctx.fillRect(x,y,w,h);
  };
  const oval = (x:number,y:number,w:number,h:number,c:string) => {
    ctx.fillStyle=c; ctx.beginPath(); ctx.ellipse(x,y,w,h,0,0,Math.PI*2); ctx.fill();
  };
  colours.forEach((colour, i) => {
    rect(0,0,512,100,colour);
    rect(0,7,512,3,'#928976');
    rect(0,91,512,4,'#26282a');
    const wall=ctx.createLinearGradient(0,100,0,512);
    wall.addColorStop(0,'#17191c'); wall.addColorStop(.65,i===2?'#729397':'#784a2e'); wall.addColorStop(1,'#241912');
    ctx.fillStyle=wall; ctx.fillRect(0,100,512,412);
    if(frontage && i===2){
      // Wine bottles with foil necks and paper labels.
      for(const y of [300,397,494]){
        rect(0,y,512,9,'#bd8750');
        for(let x=14;x<512;x+=30){
          const glass = ['#283722','#4c2522','#202823'][Math.floor(rand()*3)];
          rect(x-4,y-75,8,26,glass);
          rect(x-5,y-77,10,10,'#cda654');
          oval(x,y-48,10,10,glass);
          rect(x-10,y-48,20,48,glass);
          rect(x-9,y-36,18,23,'#eedab5');
          rect(x-6,y-29,12,4,'#973e33');
        }
      }
    } else if(frontage && i===5){
      // Boutique rail, hangers and folded garments.
      rect(0,205,512,6,'#dbaf72');
      for(let x=32;x<512;x+=64){
        rect(x-1,210,3,22,'#caa86e');
        ctx.fillStyle=goods[Math.floor(rand()*6)];
        ctx.beginPath();
        for(const [u,v] of [[-11,228],[-30,240],[-34,280],[-21,284],[-17,267],[-22,380],[22,380],[17,267],[21,284],[34,280],[30,240],[11,228],[0,245]]) ctx.lineTo(x+u,v);
        ctx.fill();
        rect(x-4,259,8,107,'#ffffff14');
        for(let k=0;k<4;k++) rect(x-27,476-13*k,54,11,goods[(k+Math.floor(x/64))%6]);
      }
      rect(0,488,512,10,'#b68455');
    } else if(i===0 || i===2){
      for(let row=0;row<4;row++){
        const y=494-row*77;
        rect(0,y,512,10,i===0?'#ab8055':'#d2e7e4');
        for(let x=4;x<500;){
          const w=i===0?6+rand()*14:26, h=35+rand()*31;
          rect(x,y-h,w,h,goods[Math.floor(rand()*6)]);
          rect(x,y-h+6,w,i===0?3:23,'#f2e2bd'); x+=w+2;
        }
      }
    } else if(i===3){
      for(let x=25;x<510;x+=74){
        rect(x-20,414,60,85,'#ae6038');
        for(let j=0;j<36;j++) {
          const u=x+rand()*94-43,v=266+rand()*144;
          rect(u,v,3,423-v,'#638633'); oval(u,v,10,9,goods[j%3]);
        }
      }
    } else {
      rect(0,377,512,135,'#502e20'); rect(0,375,512,10,'#e5b781');
      rect(58,188,166,154,'#c7884a'); rect(65,195,152,140,'#182928');
      for(let j=0;j<5;j++) rect(81,246+16*j,65+rand()*60,3,'#ece2c6');
      for(let j=0;j<3;j++){
        rect(248,386+j*40,264,6,'#b68651');
        for(let k=0;k<5;k++) oval(276+50*k,373+j*40,22,10+j,i===5?'#c18651':'#ffbc60');
      }
    }
    if(frontage){
      if(i===1){
        rect(254,192,232,154,'#37251b');
        for(const y of [261,333]){
          rect(254,y,232,6,'#cc9555');
          for(let x=276;x<485;x+=46){
            oval(x,y-14,21,12,'#f5ae52');
            for(let k=-1;k<=1;k++) oval(x+9*k,y-18,2,6,'#ffe0a0');
          }
        }
      }
      for(const x of [100,412]){
        const glow=ctx.createRadialGradient(x,188,5,x,188,175);
        glow.addColorStop(0,'#ffcf79a8'); glow.addColorStop(1,'#ffb84f00');
        ctx.fillStyle=glow; ctx.fillRect(x-175,100,350,270);
        rect(x-2,100,4,65,'#302321');
        oval(x,168,29,13,'#a36a32'); oval(x,174,27,6,'#fff1bb');
      }
      const reflection=ctx.createLinearGradient(0,100,512,320);
      reflection.addColorStop(0,'#bfdeff08'); reflection.addColorStop(.3,'#bfdeff25');
      reflection.addColorStop(.31,'#bfdeff05'); reflection.addColorStop(.8,'#bfdeff12');
      reflection.addColorStop(.81,'#bfdeff25');
      ctx.fillStyle=reflection; ctx.fillRect(0,100,512,412);
    }
    ctx.translate(0,512);
  });
  const tex=new THREE.CanvasTexture(canvas);
  tex.colorSpace=THREE.SRGBColorSpace; tex.anisotropy=8;
  return tex;
}
