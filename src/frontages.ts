import { pane } from './shopGlass';
import survey from './pierceRoofs.json';
import { shopFront } from './cornerShops';
import { cutLetters, paintBoard, signMaterial, stripedCanvas } from './shopFinish';
import * as T from 'three';
import { ENV, GLSL_COMMON, shopAtlas } from './env';
import type { StreetWall } from './buildings';
import type { Front } from './frontageSchedule';

const fabrics = { green: 0x164638, wine: 0x702c36, slate: 0x303636, navy: 0x20354c };
const timber = 0x47312a, cream = 0xe1cfac, brass = 0xc69b53;
// Share one atlas and material across bays. Skip each tile's printed fascia
// and leave a small gutter for mip filtering at oblique street angles.

let display: T.MeshStandardMaterial;
function shopWindow(width: number, tile: number) {
  if (!display) {
    const map = shopAtlas(true);
    display = new T.MeshStandardMaterial({
      map, emissiveMap: map, emissive: 0xffefda, emissiveIntensity: .68, roughness: .24,
    });
  }
  const geo = new T.PlaneGeometry(width, 2.42);
  const uv = geo.attributes.uv;
  for (let i=0; i<uv.count; i++) {
    uv.setY(i, 1 - (tile + T.MathUtils.lerp(.99,.21,uv.getY(i))) / 6);
  }
  return new T.Mesh(geo, display);
}

const cube = new T.BoxGeometry();
const windowGlass = new T.MeshStandardMaterial({roughness:.16,metalness:.32,envMapIntensity:1.55});
// Reflected skyline and blinds are illustrative. Sample the reflected ray
// in world space so highlights move with the viewer, not with the sash.
windowGlass.onBeforeCompile = shader => {
  shader.uniforms.uSkyCol=ENV.uSkyCol;
  shader.uniforms.uNight=ENV.uNight;
  shader.vertexShader = 'varying vec2 paneUV; varying float shade;\n'+shader.vertexShader.replace(
    '#include <begin_vertex>', `#include <begin_vertex>
    paneUV = uv;
    shade = fract(dot(instanceMatrix[3].xy,vec2(3.71,7.31))); `);
  shader.fragmentShader = `varying vec2 paneUV; varying float shade;
    uniform vec3 uSkyCol; uniform float uNight;
    ${GLSL_COMMON}
  `+shader.fragmentShader.replace('#include <opaque_fragment>',`
    vec3 ray = inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
    float across = atan(ray.z,ray.x)*6.;
    float roof = .07+.22*obH21(vec2(floor(across),2.));
    float sky = smoothstep(roof-.012,roof+.012,ray.y+.024*obNoise(ray.xz*54.));
    vec2 grid = fract(vec2(across*5.,ray.y*14.));
    float lit = step(.32,grid.x)*step(.39,grid.y);
    vec3 street = mix(vec3(.075,.054,.038)+lit*.08,uSkyCol*vec3(.21,.31,.44),sky);
    float blind = smoothstep(.97-.55*shade,1.-.55*shade,paneUV.y);
    float slat = .8+.2*cos(paneUV.y*206.)*(1.-smoothstep(.004,.02,fwidth(paneUV.y)));
    float occupied=step(.55,shade);
    outgoingLight+=vec3(.41,.245,.115)*uNight*occupied*(.32+.5*paneUV.y);
    vec2 border=min(paneUV,1.-paneUV);
    float reveal=smoothstep(.0,.105,min(border.x,border.y*2.));
    outgoingLight*=.52+.48*reveal;
    outgoingLight += street*(1.-uNight)*.72*reveal
      + vec3(.12,.10,.075)*blind*slat*mix(1.,step(.66,shade),uNight);
    #include <opaque_fragment>`);
};
const paint = new T.MeshStandardMaterial({ roughness: .72 });
// Stable local coordinates keep paint variation continuous along adjacent trim.
paint.onBeforeCompile=shader=>{
  shader.uniforms.uNight=ENV.uNight;
  shader.vertexShader='varying vec3 trimPosition;\n'+shader.vertexShader.replace(
    '#include <begin_vertex>', '#include <begin_vertex>\ntrimPosition=(instanceMatrix*vec4(position,1.)).xyz;');
  shader.fragmentShader='uniform float uNight; varying vec3 trimPosition;\n'+GLSL_COMMON+
    shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 wallCoord=trimPosition.xy+trimPosition.z*vec2(.31,.68);
      float age=obFbm(wallCoord*vec2(3.,.86));
      float tooth=obNoise(wallCoord*vec2(43.,11.));
      float nearDetail=1.-smoothstep(.015,.085,length(fwidth(wallCoord)));
      float splash=1.-smoothstep(.15,1.05,trimPosition.y+.35*age);
      diffuseColor.rgb *= (.79+.33*age+.22*(tooth-.5)*nearDetail)*(1.-.43*splash);
    `).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      // Illustrative warm light washing up from the shop canopy.
      float wash=.08+.48*exp(-.39*abs(trimPosition.y-3.2));
      totalEmissiveRadiance+=uNight*diffuseColor.rgb*vec3(1.,.64,.35)*wash;
    `);
};
const photos = new Map<string,T.MeshStandardMaterial>();

// Image coordinates from the supplied crops, fractions from top left.
// Sample a trapezoid to level the cornice, then centre-crop to the panel
// aspect. Never scale one dimension independently to fill a narrow parcel.
function panel(key: string, w: number, h: number, region: number[], bias = .5, scale = 1) {
  let material = photos.get(key);
  if (!material) {
    const map = new T.TextureLoader().load(import.meta.env.BASE_URL + 'textures/photos/' + key + '.jpg');
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 8;
    material = new T.MeshStandardMaterial({ map, roughness: .86, emissiveMap:map, emissive:0xffffff, emissiveIntensity:.19 });
    photos.set(key, material);
  }
  const [aspect, left, right, topL, topR, bottomL, bottomR] = region;
  const ratio = aspect * (right-left) / ((bottomL+bottomR-topL-topR)/2);
  const sx = scale*Math.min(1,w/h/ratio), sy = scale*Math.min(1,h/w*ratio);
  const geo = new T.PlaneGeometry(w,h,12,1);
  const uv = geo.attributes.uv, mix = T.MathUtils.lerp;
  for (let i=0; i<uv.count; i++) {
    const u = bias*(1-sx)+uv.getX(i)*sx, v = (1-sy)/2+(1-uv.getY(i))*sy;
    uv.setXY(i,mix(left,right,u),1-mix(mix(topL,topR,u),mix(bottomL,bottomR,u),v));
  }
  return new T.Mesh(geo,material);
}

function lettering(text: string, w: number, h: number, bg: string, ink: string, vertical=false, glow=.3, nightGain=2.2) {
  const c = document.createElement('canvas');
  c.height = vertical ? 1536 : 144;
  c.width = Math.round(c.height*w/h);
  const ctx = c.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (vertical) {
    // Blade: letters set in dark recessed troughs, each lit by a warm neon tube.
    paintBoard(ctx,c.width,c.height,bg);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.lineWidth = 11;
    ctx.shadowColor = '#ff5a2c'; ctx.shadowBlur = 26;
    for(const [inset,colour] of [[15,'#ff5a38'],[36,'#ffb45c']] as const) {
      ctx.strokeStyle = colour; ctx.lineWidth = inset===15 ? 9 : 5;
      ctx.strokeRect(inset,inset,c.width-2*inset,c.height-2*inset);
    }
    ctx.font = 'bold 150px Arial';
    [...text].forEach((s,i)=>{
      const y = 108+i*189, x = c.width/2;
      ctx.shadowBlur = 0; ctx.strokeStyle = '#120507'; ctx.lineWidth = 34; ctx.strokeText(s,x,y);
      ctx.shadowColor = '#ff9a3c'; ctx.shadowBlur = 30; ctx.strokeStyle = '#ffb95e'; ctx.lineWidth = 11; ctx.strokeText(s,x,y);
      ctx.shadowBlur = 10; ctx.fillStyle = ink; ctx.fillText(s,x,y);
    });
    return signMaterial(c,.85,.35);
  }
  paintBoard(ctx,c.width,c.height,bg,'#c6a56d');
  ctx.font = 'bold 82px Georgia, serif';
  const available = c.width - 2*Math.max(26,c.width*.085);
  const size = Math.min(82,82*available/ctx.measureText(text).width);
  ctx.font = 'bold '+size+'px Georgia, serif';
  cutLetters(ctx,text,c.width/2,76,ink,size,available);
  return signMaterial(c,glow,nightGain);
}

function theatre(group: T.Group, width: number, box: Box) {
  const w = width-.28, r = w*.8, angle = Math.asin(w/(2*r));
  const glow = new T.MeshBasicMaterial({color:0xffe8ad,toneMapped:false});
  const red = new T.MeshBasicMaterial({color:0xff4426,toneMapped:false});
  // Bowed edge with a solid soffit back to the wall.
  const lift = 1.98;
  const shape = new T.Shape();
  shape.moveTo(-w/2,0);
  for(let i=0;i<=40;i++){
    const a = (i/20-1)*angle;
    shape.lineTo(r*Math.sin(a),2.12+r*(Math.cos(a)-1));
  }
  shape.lineTo(w/2,0);
  const roof = new T.Mesh(new T.ExtrudeGeometry(shape,{depth:1.16,bevelEnabled:false}),new T.MeshStandardMaterial({color:0x562729}));
  roof.rotation.x = Math.PI/2;
  roof.position.y = lift+4.55;
  roof.castShadow=roof.receiveShadow=true;
  group.add(roof);
  function arc(y:number,h:number,mat:T.Material) {
    const mesh = new T.Mesh(new T.CylinderGeometry(r+.025,r+.025,h,48,1,true,-angle,2*angle),mat);
    mesh.position.set(0,lift+y,2.12-r);
    group.add(mesh);
  }
  const reader = lettering('COOLIDGE CORNER THEATRE',2*r*angle,.86,'#fff3cb','#4a1717',false,.45,.35);
  // a backlit reader board, set back between two projecting neon lips
  arc(3.98,.86,reader);
  const lip = new T.MeshStandardMaterial({color:0x7c2a22,roughness:.45,side:T.DoubleSide});
  for(const y of [3.5,4.46]) {
    const ring = new T.Mesh(new T.CylinderGeometry(r+.13,r+.13,.075,48,1,true,-angle,2*angle),lip);
    ring.position.set(0,lift+y,2.12-r);
    const shelf = new T.Mesh(new T.RingGeometry(r,r+.13,48,1,Math.PI/2-angle,2*angle).rotateX(-Math.PI/2),lip);
    shelf.position.set(0,lift+y+(y<4?.037:-.037),2.12-r);
    ring.castShadow = shelf.castShadow = true;
    group.add(ring,shelf);
  }
  arc(3.46,.06,red);
  arc(4.49,.06,red);
  // Warm soffit: a glowing ceiling behind the rows of bulbs, and the light it drops on the sidewalk.
  const soffit = new T.Mesh(new T.ShapeGeometry(shape,40),new T.MeshStandardMaterial({color:0xd9b98a,roughness:.6,emissive:0xffa94d,emissiveIntensity:.5,side:T.DoubleSide}));
  soffit.rotation.x = Math.PI/2;
  soffit.position.y = lift+3.385;
  group.add(soffit);
  const spill = document.createElement('canvas'); spill.width = spill.height = 64;
  const sctx = spill.getContext('2d')!, ramp = sctx.createRadialGradient(32,32,0,32,32,32);
  ramp.addColorStop(0,'rgba(255,190,110,.6)'); ramp.addColorStop(1,'rgba(255,170,80,0)');
  sctx.fillStyle = ramp; sctx.fillRect(0,0,64,64);
  const pool = new T.Mesh(new T.PlaneGeometry(w*1.5,6.4).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({map:new T.CanvasTexture(spill),transparent:true,depthWrite:false,blending:T.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-6,polygonOffsetUnits:-12}));
  pool.position.set(0,.47,1.9);
  pool.onBeforeRender = () => { (pool.material as T.MeshBasicMaterial).opacity = .1+.9*ENV.uNight.value; };
  group.add(pool);
  const edge = new T.InstancedMesh(new T.SphereGeometry(.05,8,6),glow,88);
  for(let i=0;i<88;i++){
    // chaser bulbs up both edges of the blade, both faces
    const side = i%2 ? 1 : -1, end = (i>>1)%2 ? 1 : -1, k = i>>2;
    edge.setMatrixAt(i,new T.Matrix4().makeTranslation(side*.185,7.92+lift-3.3+k*6.6/21,1.43+end*.6));
  }
  group.add(edge);
  const bulbs = new T.InstancedMesh(new T.SphereGeometry(.057,8,6),glow,72);
  for(let i=0;i<72;i++){
    const a = ((i%24)/23-0.5)*angle*1.94;
    bulbs.setMatrixAt(i,new T.Matrix4().makeTranslation(r*Math.sin(a),lift+3.36,2.11+r*(Math.cos(a)-1)-Math.floor(i/24)*.55));
  }
  group.add(bulbs);
  // Keep both edges legible from across Harvard, where the soffit is hidden.
  const border=new T.InstancedMesh(bulbs.geometry,glow,96);
  for(let i=0;i<96;i++){
    const a=((i%48)/47-.5)*angle*1.97;
    border.setMatrixAt(i,new T.Matrix4().makeScale(.71,.71,.71).setPosition(
      (r+.143)*Math.sin(a),lift+(i<48?3.51:4.455),2.12-r+(r+.143)*Math.cos(a)));
  }
  group.add(border);
  box(0,7.92+lift,1,.32,6.8,2,0x421b24);
  const letters = lettering('COOLIDGE',1.08,6.8,'#4a141b','#fff1d2',true);
  for(const side of [-1,1]){
    const blade = new T.Mesh(new T.PlaneGeometry(1.08,6.8),letters);
    blade.rotation.y = side*Math.PI/2;
    blade.position.set(side*.17,7.92+lift,1.43);
    group.add(blade);
    box(side*(w/2-.87),1.67,.23,1.26,2.05,.30,brass);
    // Mount the source photograph as lobby displays, keeping the curved
    // reader board free of the 2024 film listings in the source image.
    const photo = panel('cc_theatre_marquee_cc0',1.17,1.96,[.625,0,1,0,0,1,1]);
    photo.position.set(side*(w/2-.87),1.67,.39);
    group.add(photo);
  }
  // Ribbed transom supports the marquee and masks the procedural upper glass.
  box(0,4.52,.12,w,1.98,.26,0x293d44);
  for(let i=-6;i<=6;i++) box(i*w/13,4.54,.29,.047,1.95,.1,brass);
  box(0,lift+11.51,1.16,.33,.54,1.46,0x2a283a);
  for(const [y,w] of [[11.4,1.5],[11.58,1.94],[11.76,2.34]]) {
    const cap = new T.Mesh(cube,new T.MeshBasicMaterial({color:0xffc06a,toneMapped:false}));
    cap.scale.set(.45,.095,w);
    cap.position.set(0,lift+y,1.16);
    group.add(cap);
  }
}

// Illustrative Pierce tower. Local +Z faces the intersection. Set the drum
// back by its apothem so the front panel rests on the chamfered Town wall.
function pierceTower(width: number, eave: number) {
  const tower = new T.Group();
  tower.name = 'Pierce clock turret';
  const radius = Math.min(2.95,width*.4), face = radius*Math.cos(Math.PI/8);
  tower.position.set(0,eave,-face);
  const wood = new T.MeshStandardMaterial({color:timber});
  const stucco = new T.MeshStandardMaterial({color:cream});
  const slate = new T.MeshStandardMaterial({color:0x293441,flatShading:true});
  // Staggered courses of weathered slate on the eight roof faces.
  slate.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 roofUV;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nroofUV=uv;');
    shader.fragmentShader='varying vec2 roofUV;\n'+GLSL_COMMON+shader.fragmentShader.replace('#include <color_fragment>',
      `#include <color_fragment>
      vec2 tile=roofUV*vec2(72.,27.);
      tile.x+=.5*mod(floor(tile.y),2.);
      float row=smoothstep(.0,.12,fract(tile.y));
      float seam=smoothstep(.0,.065,fract(tile.x));
      float detail=1.-smoothstep(.28,1.,length(fwidth(tile)));
      diffuseColor.rgb*=mix(1.,(.78+.42*obH21(floor(tile)))*(.58+.42*row*seam),detail);
      `);
  };
  const gold = new T.MeshStandardMaterial({color:brass,metalness:.38,roughness:.35});
  function course(y:number,h:number,bottom:number,top:number,mat:T.Material) {
    const mesh = new T.Mesh(new T.CylinderGeometry(top,bottom,h,8,1,false,-Math.PI/8),mat);
    mesh.position.y = y;
    mesh.castShadow = mesh.receiveShadow = true;
    tower.add(mesh);
  }
  course(2.15,4.7,radius,radius,stucco);
  for(const y of [.12,.82,3.87,4.32]) course(y,.18,radius+.09,radius+.09,wood);
  course(4.5,.18,radius+.16,radius+.36,wood);
  course(4.62,.09,radius+.37,radius+.37,gold);
  course(6.89,4.5,radius+.41,.055,slate);
  // Raised hip flashings taper toward the finial.
  for(let i=0;i<8;i++){
    const a=(i+.5)*Math.PI/4;
    const start=new T.Vector3(Math.sin(a)*(radius+.41),4.65,Math.cos(a)*(radius+.41));
    const end=new T.Vector3(0,9.19,0);
    const rib=new T.Mesh(new T.CylinderGeometry(.023,.044,start.distanceTo(end),6),wood);
    rib.position.lerpVectors(start,end,.5);
    rib.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),end.sub(start).normalize());
    tower.add(rib);
  }
  course(9.49,1.04,.125,.018,wood);
  const ball = new T.Mesh(new T.SphereGeometry(.18,16,10),gold);
  ball.position.y = 9.33;
  tower.add(ball);

  const arch = new T.Shape();
  arch.moveTo(-.64,0);
  arch.lineTo(-.64,1.65);
  arch.absarc(0,1.65,.64,Math.PI,0,true);
  arch.lineTo(.64,0);
  const windowGeo = new T.ShapeGeometry(arch);
  const pane = new T.MeshStandardMaterial({color:0x22333b,roughness:.25});
  for(let i=0;i<8;i++){
    const side = new T.Group();
    side.rotation.y = i*Math.PI/4;
    tower.add(side);
    function beam(x:number,y:number,w:number,h:number) {
      const mesh = new T.Mesh(cube,wood);
      mesh.scale.set(w,h,.125);
      mesh.position.set(x,y,face+.04);
      side.add(mesh);
    }
    beam(radius*Math.sin(Math.PI/8),2.25,.2,4.5);
    for(let k=-2;k<=2;k++){
      const bracket = new T.Mesh(cube,wood);
      bracket.scale.set(.1,.22,.3); bracket.position.set(k*.42,4.3,face+.19);
      bracket.castShadow = true; side.add(bracket);
    }
    if(i===0 || i===6) continue;
    const window = new T.Mesh(windowGeo,pane);
    window.position.set(0,1.16,face+.014);
    side.add(window);
    beam(0,1.14,1.54,.13);
    beam(0,2.3,.075,2.3);
    beam(0,2.76,1.3,.09);
  }

  // Illustrative dial: Roman numerals, minute track, raised hands and a stepped bezel. The hands do not keep time.
  const dial = document.createElement('canvas');
  dial.width = dial.height = 1024;
  const ctx = dial.getContext('2d')!;
  ctx.translate(512,512);
  const face0 = ctx.createRadialGradient(0,-60,60,0,0,512);
  face0.addColorStop(0,'#fffaf0'); face0.addColorStop(.8,'#f7ead0'); face0.addColorStop(1,'#d9c69f');
  ctx.fillStyle = face0;
  ctx.fillRect(-512,-512,1024,1024);
  ctx.strokeStyle = ctx.fillStyle = '#1d1715';
  for(const [ring,line] of [[486,8],[438,4],[268,4]]) { ctx.lineWidth = line; ctx.beginPath(); ctx.arc(0,0,ring,0,7); ctx.stroke(); }
  for(let i=0;i<60;i++){
    ctx.fillRect(i%5 ? -3 : -8,-484,i%5 ? 6 : 16,44);
    ctx.rotate(Math.PI/30);
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 132px Georgia, serif';
  ['XII','I','II','III','IIII','V','VI','VII','VIII','IX','X','XI'].forEach((numeral,i)=>{
    ctx.save(); ctx.rotate(i*Math.PI/6); ctx.translate(0,-352); ctx.scale(numeral.length>3?.66:.86,1.12); ctx.fillText(numeral,0,4); ctx.restore();
  });
  const face1 = signMaterial(dial,.3);
  const clock = new T.Group();
  clock.position.set(0,2.39,face+.1);
  const black = new T.MeshStandardMaterial({color:0x14110f,roughness:.4});
  clock.add(new T.Mesh(new T.CircleGeometry(1.02,64),face1));
  const ringOf = (radius:number,tube:number,z:number,mat:T.Material) => {
    const ring = new T.Mesh(new T.TorusGeometry(radius,tube,12,72),mat);
    ring.position.z = z; ring.castShadow = true; clock.add(ring);
  };
  ringOf(1.13,.12,.03,wood); ringOf(1.035,.045,.1,gold);
  for(const [angle,length,width] of [[-Math.PI/3,.52,.085],[Math.PI/3,.8,.058]]) {
    const hand = new T.Shape();
    hand.moveTo(-width*.5,-.17); hand.lineTo(-width*.8,length*.62); hand.lineTo(0,length); hand.lineTo(width*.8,length*.62); hand.lineTo(width*.5,-.17);
    const mesh = new T.Mesh(new T.ExtrudeGeometry(hand,{depth:.018,bevelEnabled:false}),black);
    mesh.rotation.z = -angle; mesh.position.z = width>.07 ? .035 : .06;
    mesh.castShadow = true; clock.add(mesh);
  }
  const hub = new T.Mesh(new T.CylinderGeometry(.075,.075,.09,20).rotateX(Math.PI/2),gold);
  hub.position.z = .06;
  clock.add(hub);
  tower.add(clock);
  // A second dial faces Beacon, away from the Harvard Street frontage.
  const beacon = new T.Group();
  beacon.rotation.y = -Math.PI/2;
  beacon.add(clock.clone());
  tower.add(beacon);
  return tower;
}

type Box = (x:number,y:number,z:number,w:number,h:number,d:number,color:number,tilt?:number)=>void;

export function buildFrontage(wall:StreetWall, front:Front, names:Map<string,string>, id:string) {
  const {dx,dy,g,eave} = wall;
  const cut = front.inset;
  const ax = wall.ax+cut*dx, ay = wall.ay+cut*dy, len = wall.len-cut;
  const group = new T.Group();
  group.name = 'frontage-' + id;
  group.userData.nodes = front.nodes;
  group.position.set(ax+dx*len/2,g,-ay-dy*len/2);
  group.rotation.y = Math.atan2(dy,dx);
  const parts: [T.Matrix4,number][] = [], cloth: [T.Matrix4,number][] = [];
  const box: Box = (x,y,z,w,h,d,color,tilt=0) => {
    parts.push([new T.Matrix4().makeRotationX(tilt).scale(new T.Vector3(w,h,d)).setPosition(x,y,z),color]);
  };
  // Illustrative English Revival joinery, proportioned from the Pierce reference.
  // Local x follows the surveyed edge, positive z points toward the pavement.
  function rake(x1:number,y1:number,x2:number,y2:number,z:number,w:number,d:number,color:number) {
    parts.push([new T.Matrix4().makeRotationZ(Math.atan2(y2-y1,x2-x1))
      .scale(new T.Vector3(Math.hypot(x2-x1,y2-y1),w,d))
      .setPosition((x1+x2)/2,(y1+y2)/2,z),color]);
  }
  /** dark tube frame under each end of an awning */
  function rakeArm(x:number,y1:number,y2:number,depth:number) {
    box(x,(y1+y2)/2-.03,.22+depth/2,.028,.028,Math.hypot(depth,y1-y2),0x1a1b1c,Math.atan2(y1-y2,depth));
    box(x,y2-.02,.2+depth/2,.022,.022,depth,0x1a1b1c);
  }
  function gable(x:number,w:number) {
    const r=w*.49, rise=r*1.13, base=eave-.18;
    const shape=new T.Shape();
    shape.moveTo(-r,0); shape.lineTo(0,rise); shape.lineTo(r,0); shape.closePath();
    const infill=new T.Mesh(new T.ExtrudeGeometry(shape,{depth:2.9,bevelEnabled:false}),
      new T.MeshStandardMaterial({color:0xd3c7ac}));
    infill.position.set(x,base,-2.85);
    infill.castShadow=infill.receiveShadow=true;
    group.add(infill);
    for(const side of [-1,1]){
      const end=x+side*r;
      rake(end,base,x,base+rise,-1.35,.19,3.59,0x373a42);
      rake(end,base,x,base+rise,.45,.25,.21,timber);
      rake(end,base-.13,x,base+rise-.13,.57,.044,.05,0x947357);
      rake(x,base+.19*rise,x+side*r*.44,base+.56*rise,.16,.12,.16,timber);
      box(x+side*r*.44,base+rise*.28,.14,.12,rise*.56,.16,timber);
    }
    box(x,base+rise*.5,.18,.16,rise,.19,timber);
    if(w>5.7) sash(x,base+rise*.29,w*.31,rise*.36,3);
    box(x,base+.08,.26,w,.21,.54,timber);
  }
  const type = front.treatment, pierce = type==='pierce'||type==='tower';
  const frame = pierce ? timber : 0x1b2d2a, fabric = fabrics[front.finish];
  const top = Math.min(3.86,eave-.08);
  if(!pierce && eave>top+.35){
    // Cast-stone coping, projecting drip edge and a recessed shadow course.
    box(0,eave+.05,.045,len,.22,.29,0xa28b72);
    box(0,eave+.18,.075,len,.075,.42,0xcabba1);
    box(0,eave-.104,.08,len,.084,.22,0x594236);
    box(0,eave-.19,.09,len,.092,.295,0xb6a28a);
  }
  const seed = parseInt(id.slice(-8),16);
  const bias = (seed % 251)/250;
  const glassParts: [T.Matrix4,number][] = [];
  function sash(x:number,y:number,w:number,h:number,n:number) {
    const pane=w/n;
    box(x,y,.115,w+.22,h+.2,.12,0x241e1c);
    for(let i=0;i<n;i++){
      const cx=x+(i+.5)*pane-w/2;
      const color=[0x37484c,0x21343a,0x445556,0x28363a][(i+seed)%4];
      glassParts.push([new T.Matrix4().makeScale(pane-.077,h,.04).setPosition(cx,y,.19),color]);
      box(cx,y+h*.22,.265,pane,.086,.15,timber);
      box(cx,y-h*.08,.237,pane,.037,.075,0x503e32);
      box(cx,y+h*.185,.308,pane,.019,.05,0x967c5b);
      box(cx,y+h*.36,.237,.032,h*.28,.062,timber);
      if(i>0) box(cx-pane/2,y,.245,.088,h,.12,timber);
    }
    for(const side of [-1,1]){
      // casings stand well proud of the glass, so each opening reads as a reveal
      box(x+side*w/2,y,.305,.155,h+.25,.41,timber);
      box(x+side*(w/2-.079),y,.356,.032,h,.095,0x896d51);
      box(x+side*(w/2+.055),y,.512,.046,h+.18,.055,0x604634);
      box(x,y+side*h/2,.285,w+.32,.15,.36,timber);
    }
    box(x,y-h/2-.12,.33,w+.41,.09,.57,0xa68a67);
    box(x,y+h/2+.12,.34,w+.45,.084,.63,0x87654a);
    for(const s of [-1,1]) box(x+s*w*.39,y-h/2-.22,.31,.13,.17,.37,timber);
  }
  function pierceBays(h:number) {
    const stone=type==='tower'||front.shop==='entrance';
    box(0,top+h/2,.025,len,h,.085,stone?0xc9bda4:0xddd3bd);
    for(const side of [-1,1]) box(side*(len/2-.09),top+h/2,.15,.18,h,.23,stone?0xad9b81:timber);
    const bays=Math.max(1,Math.round(len/7.6)), w=len/bays;
    const belt=top+h*.455;
    for(const y of [top+.09,belt,eave-.15]){
      box(0,y,.21,len,.25,.39,timber);
      box(0,y+.13,.215,len,.046,.41,0x876d4f);
    }
    // bracketed cornice and a low parapet
    box(0,eave-.02,.33,len+.1,.1,.72,0x8f7757);
    box(0,eave+.12,.27,len+.06,.2,.56,timber);
    box(0,eave+.24,.29,len+.1,.05,.64,0x9b8462);
    for(let i=0,n=Math.max(2,Math.round(len/.62));i<n;i++) box(((i+.5)/n-.5)*len,eave-.17,.47,.11,.2,.34,timber);
    for(let i=0;i<bays;i++){
      const x=((i+.5)/bays-.5)*len;
      if(!stone && id!=='bldg-369ba636' && w>4.3) gable(x,w);
      if(i) box(x-w/2,top+h/2,.16,.24,h,.24,timber);
      for(const [a,b] of [[top,belt],[belt,eave]]){
        const span=b-a;
        if(stone){
          for(const side of [-1,1]) sash(x+side*w*.238,a+span*.51,w*.26,span*.61,2);
          continue;
        }
        const count=Math.max(2,Math.round(w/1.02));
        const cell=(w-.24)/count;
        for(let j=0;j<count;j++){
          const cx=x+(j+.5-count/2)*cell;
          for(const s of [-1,1]) rake(cx-s*cell*.5,a+.17,cx+s*cell*.5,a+.78,.169,.095,.116,timber);
          box(cx-cell/2,a+span/2,.142,.115,span,.155,timber);
        }
        box(x,a+.82,.18,w,.135,.25,timber);
        for(const side of [-1,1]) rake(x+side*(w*.5-.12),b-.88,x+side*(w*.5-.83),b-.1,.17,.145,.155,timber);
        const banks=w>5.5?2:1;
        const bank=w*.79/banks;
        for(let k=0;k<banks;k++) sash(x+(k+.5-banks/2)*bank,a+.83+(span-1.25)/2,bank-.39,span-1.47,Math.max(1,Math.round(bank/.85)));
      }
    }
    if(glassParts.length){
      const windows=new T.InstancedMesh(cube,windowGlass,glassParts.length);
      glassParts.forEach(([m,c],i)=>{windows.setMatrixAt(i,m);windows.setColorAt(i,new T.Color(c));});
      windows.receiveShadow=true;
      group.add(windows);
    }
  }
  if(pierce && eave>top+.2) pierceBays(eave-top);
  if(type==='brick' && eave>top+.2) {
    const h=eave-top-.04;
    const upper=panel('bv_harvard_brick_ccby3',len,h,h<5 ? [4/3,.095,.59,.207,.05,.581,.517] : [4/3,.095,.59,.207,.05,.748,.727],bias,.81+.15*((seed >>> 8)%17)/16);
    upper.position.set(0,top+h/2,.055);
    group.add(upper);
    box(0,eave-.11,.13,len,.2,.34,frame);
    box(0,eave-.32,.09,len,.08,.22,0x8a5946);
  }
  if(type==='tower'){
    const peak=survey['369ba636'];
    const turret=pierceTower(len,eave);
    const east=peak.apex[0]-group.position.x, north=peak.apex[1]+group.position.z;
    turret.position.set(dx*east+dy*north,eave,dy*east-dx*north);
    // Insert a drum under the clock rather than stretching the dial.
    const rise=peak.height-eave-10.01;
    turret.position.y+=rise;
    const drum=new T.Mesh(new T.CylinderGeometry(2.93,2.93,rise+.15,8,1,false,-Math.PI/8),
      new T.MeshStandardMaterial({color:cream,flatShading:true}));
    drum.position.y=-rise/2;
    drum.castShadow=drum.receiveShadow=true;
    turret.add(drum);
    // Glazed openings in the drum below the clock.
    for(let i=0;i<8;i++){
      const angle=i*Math.PI/4;
      const pane=new T.Mesh(new T.BoxGeometry(1.14,1.57,.09),new T.MeshStandardMaterial({roughness:.22}));
      pane.material.color.set(0x26363d);
      pane.position.set(Math.sin(angle)*2.73,-rise*.49,Math.cos(angle)*2.73);
      pane.rotation.y=angle;
      const surround=new T.Group();
      surround.position.copy(pane.position);surround.rotation.y=angle;
      const frameMat=new T.MeshStandardMaterial({color:timber});
      const trim=(x:number,y:number,w:number,h:number)=>{
        const rail=new T.Mesh(new T.BoxGeometry(w,h,.127),frameMat);
        rail.position.set(x,y,.04);surround.add(rail);
      };
      for(const side of [-1,1]){
        trim(side*.59,0,.103,1.73);trim(0,.82*side,1.36,.113);
        trim(side*1.083,0,.14,rise);
      }
      trim(0,0,.055,1.58);trim(0,.285,1.16,.063);
      turret.add(pane,surround);
    }
    group.add(turret);
  }
  // One inset slate ridge per polygon. Retain the previously modeled dormers.
  const profile=survey[id.slice(5) as keyof typeof survey];
  if(profile && id!=='bldg-369ba636' && (len>5.7 || id==='bldg-5d7fcd62')) {
    const height=profile.ridge-eave, depth=6.35;
    const pitch=Math.atan2(height,depth);
    const capGeometry=new T.BufferGeometry();
    capGeometry.setAttribute('position',new T.Float32BufferAttribute([0,eave,0, 0,profile.ridge,-depth, 0,eave,-2*depth],3));
    capGeometry.computeVertexNormals();
    for(const side of [-1,1]){
      const cap=new T.Mesh(capGeometry,new T.MeshStandardMaterial({color:0x4b4140,side:T.DoubleSide}));
      cap.position.x=side*len/2;cap.castShadow=cap.receiveShadow=true;group.add(cap);
    }
    for(const side of [-1,1]) box(0,eave+height/2,-depth+side*depth/2,len,.14,Math.hypot(depth,height)+.05,0x3b3a40,side*pitch);
    box(0,eave+height,-depth,len,.12,.22,0x475959);
  }
  if(front.shop) shopFront(front.shop,len,group,box);
  else {
    const tenants = front.titles ?? front.nodes.map(n => names.get('osm-node-'+n) ?? '');
    const count = Math.max(tenants.length, Math.round(len/7),1), bay = len/count;
    box(0,top-2.45,.03,len,4.84,.09,frame);
    box(0,top-.065,.18,len,.13,.46,frame);
    box(0,top-.18,.16,len,.06,.35,pierce?cream:brass);
    for(let i=0;i<count;i++){
      const x = (i+.5)*bay-len/2;
      const sign = type==='tower' ? 'S.S. PIERCE BUILDING' : tenants[i];
      const close=Math.hypot(group.position.x-1570,group.position.z+1970)<150;
      const display = /shoes/i.test(sign) ? 'shoes' : /cvs/i.test(sign) ? 'pharmacy'
        : /pizza|pizzeria/i.test(sign) ? 'pizzeria' : 'return';
      const glass = close?pane(display,bay-.16,2.42,true,seed+i):shopWindow(bay-.16,(seed+i)%6);
      glass.position.set(x,1.57,.102);
      group.add(glass);
      for(const side of [-1,1]) {
        box(x+side*(bay/2-.09),1.85,.18,.18,3.7,.34,pierce?cream:frame);
        box(x+side*.56,1.41,.27,.115,2.82,.43,frame);
        box(x+side*.49,1.31,.17,.033,2.31,.07,brass);
        box(x+side*(bay/2-.18),1.42,.26,.065,2.79,.29,brass);
        box(x+side*(bay/4+.26),1.39,.19,.046,2.26,.13,frame);
      }
      if (!close) box(x,1.25,.126,1.02,2.5,.034,0x20383d);
      if (!close) box(x,1.25,.148,.86,1.76,.012,0x384f54);
      box(x,.2,.17,1.06,.36,.08,frame);
      box(x,2.29,.27,1.21,.12,.45,frame);
      box(x,.11,.29,1.22,.16,.55,0x968877);
      for(const side of [-1,1]) {
        box(x+side*(bay/4+.25),.36,.243,bay/2-.55,.12,.42,frame);
        box(x+side*(bay/4+.25),2.49,.206,.044,.51,.12,frame);
      }
      box(x+.39,1.12,.18,.035,.58,.08,brass);
      box(x,2.19,.2,bay,.083,.17,frame);
      box(x,.29,.16,bay,.18,.31,frame);
      box(x,top-.61,.2,bay,.84,.31,pierce?cream:frame);
      if(type==='theatre') { theatre(group,len,box); continue; }
      if(pierce && !sign) {
        box(x,top-.62,.36,bay-.12,.64,.04,0x352a23);
        for(const y of [top-.91,top-.33]) box(x,y,.4,bay-.15,.028,.04,brass);
        for(let j=-1;j<=1;j++) rake(x+j*.25-.075,top-.695,x+j*.25+.075,top-.545,.41,.16,.025,brass);
      }
      if(sign) {
        const inset = front.signEndInset ?? 0;
        const w = Math.min(bay-.32-inset,Math.max(3.3,sign.length*.41+.8));
        const board = new T.Mesh(new T.PlaneGeometry(w,.74),lettering(sign,w,.74,pierce?'#35271e':'#142926',pierce?'#ffd26a':'#fff2d6'));
        box(x-inset/2,top-.61,.392,w+.08,.77,.15,frame);
        board.position.set(x-inset/2,top-.61,.47);
        board.name = sign;
        group.add(board);
        for(const y of [top-1,top-.225]) box(x-inset/2,y,.4,w+.1,.045,.1,brass);
        for(let k=0,m=Math.max(2,Math.round(w/1.8));k<m;k++){
          const at=x-inset/2+((k+.5)/m-.5)*w;
          box(at,top-.13,.56,.026,.026,.4,0x1b1a1a);box(at,top-.18,.76,.13,.09,.13,0x1b1a1a);box(at,top-.23,.76,.09,.016,.09,0xffe3a8);
        }
      }
      const depth = front.finish==='slate' ? .72 : 1.04;
      // Both seams meet the fascia and valance, including shallower slate bays.
      const slope = Math.atan2(.38,depth);
      const stripes = 2*Math.max(2,Math.round((bay-.25)/(pierce ? .32 : .8)))+1;
      const stripe = (bay-.25)/stripes;
      for(let j=0;j<stripes;j++) {
        const centre = x+(j-(stripes-1)/2)*stripe;
        const colour = j%2 ? 0xf2dfbb : fabric;
        const sheet = (y:number,z:number,h:number,d:number,tilt:number) => cloth.push([new T.Matrix4().makeRotationX(tilt)
          .scale(new T.Vector3(stripe,h,d)).setPosition(centre,y,z),colour]);
        sheet(top-1.22,.22+depth/2,.03,Math.hypot(depth,.38)+.035,slope);
        sheet(top-1.52,.22+depth,.21,.022,0);
      }
      for(const side of [-1,1]) rakeArm(x+side*(bay/2-.17),top-1.06,top-1.44,depth);
      box(x,top-1.61,.255+depth,bay-.29,.024,.028,pierce?cream:brass);
    }
  }
  const trim = new T.InstancedMesh(cube,paint,parts.length);
  parts.forEach(([matrix,color],i)=>{trim.setMatrixAt(i,matrix);trim.setColorAt(i,new T.Color(color));});
  trim.castShadow = true;
  trim.receiveShadow = true;
  group.add(trim);
  if (cloth.length) {
    const awnings = new T.InstancedMesh(cube,stripedCanvas,cloth.length);
    cloth.forEach(([matrix,color],i)=>{awnings.setMatrixAt(i,matrix);awnings.setColorAt(i,new T.Color(color));});
    awnings.castShadow = awnings.receiveShadow = true;
    group.add(awnings);
  }
  return group;
}
