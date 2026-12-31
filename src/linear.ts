import type { RoadNet } from './roadnet';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import type { Road, World } from './data';
import { nextFrame, pairs } from './data';
import { ENV, GLSL_COMMON, LAMP_GLSL, lampUniforms, surfaceWear } from './env';
import { bikeLanes } from './bikelane';
import { riderSurface } from './rider/surface';
import { buildPlatforms, buildRouteLines, MODE_COLOUR } from './transit';

type Ground = (x: number, y: number) => number;

function densify(pts: [number, number][], maxSeg: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / maxSeg));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Accumulates draped ribbons into one geometry, remembering which feature owns each triangle. */
export class RibbonBuilder {
  pos: number[] = [];
  col: number[] = [];
  real: number[] = [];
  ruv: number[] = [];
  rinfo: number[] = [];
  faceOwner: number[] = [];
  constructor(private ground: Ground) {}

  /**
   * real: colour in the realistic look; info: [surface code, half width, flags, lanes]
   * surface codes: 0 road, 1 sidewalk, 2 crossing, 3 path, 4 cycleway, 5 on-street bike lane, 6 steps, 7 rail,
   * 8 curb face, 9 gutter, 11 concrete to the houses, 12 cobblestones
   * for rail, flags are what lies between the rails: 0 ties, 1 cobblestones, 2 concrete, 3 asphalt
   * span: distance of the left and right edge from the line, in place of width and offset
   * flags: 1 two-way arterial (centre line), 2 one-way multi-lane (lane dashes), 4 edge lines
   */
  add(flat: number[], width: number, lift: number, color: THREE.Color, owner: number, offset = 0, fixedY?: (x: number, y: number) => number, real?: THREE.Color, info?: number[], step = 8, span?: (x: number, y: number, nx: number, ny: number) => [number, number]) {
    let pts = pairs(flat);
    if (pts.length < 2) return;
    pts = densify(pts, step);
    const n = pts.length;
    const half = width / 2;
    const L: [number, number, number][] = [], R: [number, number, number][] = [], V: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      let nx = -dy, ny = dx; // left normal
      // miter correction (limited)
      if (i > 0 && i < n - 1) {
        const d1x = p[0] - a[0], d1y = p[1] - a[1], l1 = Math.hypot(d1x, d1y) || 1;
        const n1x = -d1y / l1, n1y = d1x / l1;
        const dot = nx * n1x + ny * n1y;
        const scale = 1 / Math.max(0.5, dot);
        nx *= scale; ny *= scale;
      }
      const [l, r] = span?.(p[0], p[1], nx, ny) ?? [half, -half];
      V.push([l, r]);
      const cx = p[0] + nx * offset, cy = p[1] + ny * offset;
      const lx = cx + nx * l, ly = cy + ny * l, rx = cx + nx * r, ry = cy + ny * r;
      const gy = (x: number, y: number) => (fixedY ? fixedY(x, y) : this.ground(x, y)) + lift;
      L.push([lx, gy(lx, ly), -ly]);
      R.push([rx, gy(rx, ry), -ry]);
    }
    const rc = real || color;
    const inf = info || [0, half, 0, 0];
    let along = 0;
    for (let i = 0; i < n - 1; i++) {
      const seg = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      const quad = [L[i], R[i], R[i + 1], L[i], R[i + 1], L[i + 1]];
      const [[l, r], [m, q]] = [V[i], V[i + 1]], uvq = [[along, l], [along, r], [along + seg, q], [along, l], [along + seg, q], [along + seg, m]];
      quad.forEach((v, q) => {
        this.pos.push(v[0], v[1], v[2]); this.col.push(color.r, color.g, color.b); this.real.push(rc.r, rc.g, rc.b);
        this.ruv.push(uvq[q][0], uvq[q][1]); this.rinfo.push(inf[0], inf[1], inf[2], inf[3]);
      });
      // Close the exposed 10 cm edge of raised sidewalks. Retain picking ownership.
      if(inf[0]===1) for(const side of [L,R]){
        const sign=side===L?1:-1;
        for(const j of side===L?[0,1,2,0,2,3]:[0,2,1,0,3,2]){
          const end=j===1||j===2, v=side[i+Number(end)];
          this.pos.push(v[0],v[1]-(j>=2 ? .10 : 0),v[2]);
          this.col.push(color.r,color.g,color.b); this.real.push(rc.r*.54,rc.g*.54,rc.b*.54);
          this.ruv.push(along+(end?seg:0),sign*(half-(j>=2 ? .10 : 0)));
          this.rinfo.push(8,half,0,0);
        }
        this.faceOwner.push(owner,owner);
      }
      along += seg;
      this.faceOwner.push(owner, owner);
    }
  }

  build(material: THREE.Material, name: string): THREE.Mesh {
    // On a tight bend the inner edge folds back on itself. Turn those triangles face up, or they draw dark.
    const { pos: p, ruv } = this, swap = (list: number[], i: number, j: number, size: number) => { for (let k = 0; k < size; k++) [list[i * size + k], list[j * size + k]] = [list[j * size + k], list[i * size + k]]; };
    for (let v = 0; v < p.length / 3; v += 3) {
      if (this.rinfo[v * 4] === 8) continue; // curb faces stand upright
      const i = v * 3, up = (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]);
      if (up < 0) { swap(p, v + 1, v + 2, 3); swap(ruv, v + 1, v + 2, 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    const thematic = new THREE.Float32BufferAttribute(this.col, 3);
    const real = new THREE.Float32BufferAttribute(this.real, 3);
    g.setAttribute('color', thematic);
    g.setAttribute('aRUv', new THREE.Float32BufferAttribute(this.ruv, 2));
    g.setAttribute('aRInfo', new THREE.Float32BufferAttribute(this.rinfo, 4));
    g.userData.colours = { thematic, real };
    g.computeVertexNormals();
    // ribbons are nearly flat: force up-normals for even lighting
    const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.name = name;
    m.receiveShadow = true;
    m.userData.faceOwner = Uint32Array.from(this.faceOwner);
    return m;
  }
}

const ROAD_COLOURS: Record<string, string> = {
  major: '#b5aea2',
  minor: '#c9c3b7',
  service: '#d2ccc1',
  sidewalk: '#e8e3d8',
  crossing: '#faf8f2',
  path: '#d6c9a8',
  steps: '#c9b993',
  pedestrian: '#e4ddcf',
  cycleway: '#4f9e68',
  bikelane: '#3f9a5d',
};
// realistic-look surface colours (illustrative finishes, not measured)
const REAL_COLOURS: Record<string, string> = {
  major: '#4b4c4e', minor: '#535456', service: '#5c5c5c', sidewalk: '#9d998f', crossing: '#4b4c4e', path: '#8c8474', steps: '#9a958c',
  pedestrian: '#938e85', cycleway: '#4f6656', bikelane: '#55585a',
};
const SURFACE: Record<string, number> = { major: 0, minor: 0, service: 0, sidewalk: 1, crossing: 2, path: 3, steps: 6, pedestrian: 1, cycleway: 4, bikelane: 5 };

export const STREET_LEGEND = [
  ['Arterial street', ROAD_COLOURS.major],
  ['Local street', ROAD_COLOURS.minor],
  ['Sidewalk', ROAD_COLOURS.sidewalk],
  ['Crosswalk', ROAD_COLOURS.crossing],
  ['Path / steps', ROAD_COLOURS.path],
  ['Bike lane / cycleway', ROAD_COLOURS.bikelane],
];

/**
 * Paint lies on the road surface, about a centimetre up. Far away that is finer than the depth buffer, so
 * paint vertices are also drawn a fraction of a percent nearer the eye. Scaling the view-space position
 * towards the camera changes depth only: the outline on screen does not move.
 */
function paintDepth(sh: { vertexShader: string }, all: boolean) {
  sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
float obPull = ${all ? '.0013' : 'aRInfo.x == 10. ? .002 : aRInfo.x > 1.5 && aRInfo.x < 2.5 ? .0016 : 0.'};
gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1. - obPull), 1.);`);
}

export function ribbonMaterial(offsetUnits: number, paint?: 'crossings' | 'all') {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: offsetUnits });
  if (paint) {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRInfo;');
      paintDepth(sh, paint === 'all');
    };
    m.customProgramCacheKey = () => 'ob-ribbon-' + paint;
  }
  return m;
}

/** Realistic road surface: asphalt and concrete texture, lane markings, zebra crossings, wet sheen, snow. */
let scan:THREE.Texture|undefined;
export function roadMaterial(offsetUnits: number, bike = false) {
  if(!scan) {
    scan=new THREE.TextureLoader().load(import.meta.env.BASE_URL+'textures/asphalt_02.jpg');
    scan.wrapS=scan.wrapT=THREE.RepeatWrapping;
    scan.anisotropy=8;
  }
  const m = new THREE.MeshStandardMaterial({ side:THREE.DoubleSide, vertexColors: true, roughness: 0.92, metalness: 0, envMapIntensity: 0.45, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: offsetUnits });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uAsphalt:{value:scan},uWear:{value:surfaceWear()}, uWet: ENV.uWet, uSnow: ENV.uSnow, uNight: ENV.uNight }, lampUniforms());
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aRUv; attribute vec4 aRInfo; varying vec2 vRUv; varying vec4 vRInfo; varying vec3 vRW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRUv = aRUv; vRInfo = aRInfo; vRW = (modelMatrix * vec4(position, 1.0)).xyz;');
    paintDepth(sh, bike);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uAsphalt; uniform sampler2D uWear; uniform float uWet; uniform float uSnow; uniform float uNight; varying vec2 vRUv; varying vec4 vRInfo; varying vec3 vRW;
${GLSL_COMMON}${LAMP_GLSL}
float obLine(float x, float c, float w, float pix) { return 1.0 - smoothstep(w * 0.5, w * 0.5 + min(pix,.16), abs(x - c)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float code = floor(vRInfo.x+.5); float hw = vRInfo.y; float flg = floor(vRInfo.z+.5); float lanes = vRInfo.w;
vec2 ruv = vRUv; float pix = max(fwidth(ruv.x), fwidth(ruv.y));
float kd = 1.-smoothstep(.04,.65,pix);
float pixelWidth = max(length(dFdx(vRW)),length(dFdy(vRW)));
// Shared lanes have no separate paved surface. Their thematic overlay
// otherwise cuts a second pair of dark gutters through the intersection.
${bike ? 'if(code<.5) discard;' : ''}
vec3 sc = diffuseColor.rgb;
float grain = obNoise(vRW.xz * 1.3) * 0.6 + obNoise(vRW.xz * 0.21) * 0.4;
vec3 wear = texture2D(uWear,vRW.xz/8.0).rgb;
// A second, rotated scale breaks up the repeating eight-metre surface.
vec2 axis = mat2(.8,.6,-.6,.8)*vRW.xz;
vec3 coarse = texture2D(uWear,axis/19.3).rgb;
float grit = wear.r-.5+.32*(coarse.r-.5);
float damage = max(wear.g,.78*wear.b);
float edge = hw-abs(ruv.y);
float heightField = grit*.46 - damage;
sc *= (.78 + .39*grain + .74*grit)*(1.-damage*.64);
float iron=0., sheen=0.;
float paint = 0.0; vec3 paintCol = vec3(0.92);
if (code < 0.5) {
  float aggregate=texture2D(uAsphalt,vRW.xz/3.).r;
  float breakup=texture2D(uAsphalt,axis/6.9).g;
  float relief=(aggregate-.35)*.76+(breakup-.35)*.24;
  sc*=clamp(1.+1.68*relief,.52,1.58);
  heightField+=relief*.85;
  float patchWear = obFbm(axis*.49);
  // Tar-edged utility trenches run with the lane. Feather distant cuts.
  vec2 repair = vec2(mod(ruv.x+5.,33.)-12.,ruv.y+.32*hw);
  float cut=max(abs(repair.x)-3.1,abs(repair.y)-.51)+.055*(breakup-.5);
  float aa=clamp(pixelWidth,.008,.22);
  sc*=1.-.19*(1.-smoothstep(-aa,aa,cut))-.23*(1.-smoothstep(.014,.014+aa,abs(cut)))*kd;
  float seal = smoothstep(.08,.35,coarse.b);
  float chips = obNoise(axis*23.)-.5;
  float detail = 1.-smoothstep(.012,.053,pixelWidth);
  sc *= (1. + .61*chips*detail + .27*(patchWear-.5))*(1.-.5*seal);
  sc += vec3(.013,.009,.004)*smoothstep(.42,.7,patchWear);
  heightField += chips*.33*detail+seal*.24;
  float tyre = abs(abs(abs(ruv.y)-.5*hw)-.79);
  sheen=.24*(1.-smoothstep(.04,.35,tyre));
  sc *= .76+.24*smoothstep(.05,.46,tyre);
  sc *= .61+.39*smoothstep(0.,.46,edge);
  vec2 cover=vec2(mod(ruv.x,47.)-16.,ruv.y-.68);
  float radius=length(cover);
  vec2 drain=vec2(mod(ruv.x,31.)-8.,edge-.29);
  if(hw>1.8 && (radius<.36 || (abs(drain.x)<.34 && abs(drain.y)<.22))) {
    iron=1.;
    float ribs=radius<.36 ? step(.54,fract(radius*17.)) : step(.43,fract(drain.x*15.));
    sc=vec3(.031,.028,.025)*(.4+1.7*ribs+grit);
    heightField+=ribs*.45;
  }
  if (mod(flg, 2.0) >= 1.0) { paint = max(obLine(ruv.y, 0.14, 0.1, pix), obLine(ruv.y, -0.14, 0.1, pix)); paintCol = vec3(0.85, 0.68, 0.2); }
  if (mod(floor(flg / 4.0), 2.0) >= 1.0) paint = max(paint, max(obLine(ruv.y, hw - 0.35, 0.12, pix), obLine(ruv.y, -hw + 0.35, 0.12, pix)));
  if (mod(floor(flg / 2.0), 2.0) >= 1.0 && lanes > 1.5) {
    for (float i = 1.0; i < 6.0; i++) { if (i >= lanes) break; float c = -hw + i * 2.0 * hw / lanes; paint = max(paint, obLine(ruv.y, c, 0.12, pix) * step(fract(ruv.x / 12.0), 0.3)); }
  }
} else if (code < 1.5) {
  // concrete sidewalk slabs
  float slab = floor(ruv.x/1.52);
  float joint = obLine(abs(mod(ruv.x+.76,1.52)-.76),0.,.015,pix);
  if(hw>1.25) joint=max(joint,obLine(ruv.y,0.,.014,pix));
  float curb=1.-smoothstep(.16,.16+pix,edge);
  joint=max(joint,obLine(edge,.16,.022,pix));
  sc*=.82+.26*obH21(vec2(slab,step(0.,ruv.y)));
  // exposed aggregate in broom-finished concrete; trowelled margin along each slab joint
  float agg=obNoise(vRW.xz*41.);
  sc*=mix(1.,.83+.34*agg,kd);
  heightField+=.3*agg*kd;
  // granite curb: speckled grey stone, grimy where it meets the gutter
  float speck=obNoise(vRW.xz*63.)*.6+obNoise(vRW.xz*17.)*.4;
  vec3 granite=vec3(.46,.455,.44)*(.57+.83*speck+.57*grit)*(.72+.28*smoothstep(0.,.07,edge));
  sc=mix(sc,granite,curb);
  sc*=(1.-.66*joint*kd)*(.62+.38*smoothstep(0.,.05,edge));
  heightField-=joint;
} else if (code < 2.5) {
  float course=floor(ruv.x/.113);
  vec2 bond=vec2(ruv.x/.113,ruv.y/.235+mod(course,2.)*.5);
  vec2 joints = min(fract(bond),1.-fract(bond));
  vec2 fw = max(fwidth(ruv)/vec2(.113,.235),vec2(.0001));
  vec2 lines = 1.-smoothstep(vec2(.025,.012),vec2(.025,.012)+min(.17*fw,vec2(.12)),joints);
  float mortar=max(lines.x,lines.y)*(1.-smoothstep(.32,1.15,max(fw.x,fw.y)));
  sc=mix(vec3(.185,.076,.045)*(.66+.43*mix(.5,obH21(floor(bond)),kd)+.54*grit+.24*grain),vec3(.115,.065,.049),mortar);
  heightField-=mortar*.16;
  paint=obLine(edge,.14,.16,pix);
} else if (code > 4.5 && code < 5.5) {
  paint = max(obLine(ruv.y, hw - 0.08, 0.12, pix), obLine(ruv.y, -hw + 0.08, 0.12, pix));
  // Paired chevrons point along the lane.
  float v=mod(ruv.x,25.)-4.+abs(ruv.y)*.83;
  paint=max(paint,step(abs(ruv.y),.38)*obLine(abs(v),.22,.09,pix));
}
if(code==12. || (code==7. && flg==1.)) {
  // Belgian blocks in rows across the street: worn, no two alike, dirt in the joints
  float bow=.035*(obNoise(vRW.xz*.9)-.5), row=(ruv.x+bow)/.15, course=floor(row), shift=obH21(vec2(course,3.));
  float across=(ruv.y+.03*(obNoise(vRW.zx*1.1)-.5))/.235+shift, stone=floor(across);
  vec2 f=vec2(fract(row),fract(across)), id=vec2(course,stone);
  vec2 away=min(f,1.-f)*vec2(.15,.235);
  float fade=1.-smoothstep(.05,.22,pixelWidth), wob=.006*(obNoise(vRW.xz*31.)-.3);
  float gap=min(away.x,away.y)-.004-wob, joint=1.-smoothstep(0.,.008+.7*pixelWidth,gap);
  float tone=mix(.5,obH21(id),fade), hue=obH21(id+17.);
  vec3 sett=mix(vec3(.225,.215,.195),vec3(.19,.198,.205),hue);
  sett=mix(sett,vec3(.27,.225,.175),step(.94,hue)*fade);
  sett*=(.72+.56*tone)*(.8+.42*obNoise(vRW.xz*27.)*kd+.55*grit)*(.86+.28*obFbm(vRW.xz*.35));
  // the crown of each stone is polished, its shoulders are not
  float crown=smoothstep(0.,.045,gap);
  sett*=mix(1.,.8+.28*crown,fade);
  sc=mix(sett,vec3(.062,.058,.046)*(.7+.6*obNoise(vRW.xz*5.)),joint*mix(.25,.8,fade));
  heightField=(crown*1.1+.5*tone-joint*.8+.25*grit)*fade;
  sheen=.13*crown*fade;
}
if(code==7. && flg==2.) {
  float joint=obLine(abs(mod(ruv.x,4.6)-2.3),0.,.02,pix);
  sc=vec3(.33,.32,.295)*(.74+.4*obFbm(vRW.xz*.5)+.6*grit)*(1.-.5*joint*kd);
  heightField=.4*grit-joint;
}
if(code==7. && flg==3.) {
  float aggregate=texture2D(uAsphalt,vRW.xz/3.).r;
  sc*=clamp(.72+1.3*(aggregate-.35),.45,1.4);
  heightField=aggregate*.8;
}
if(code==7. && flg>.5) {
  // a grooved rail set flush: dressed edge, bright worn head, dark slot for the wheel flange on the inner side
  float r=abs(ruv.y), bed=obLine(r,.735,.30,pix), head=obLine(r,.752,.062,pix), slot=obLine(r,.698,.044,pix);
  float chipped=obNoise(vec2(ruv.x*2.3,sign(ruv.y)*7.));
  if(flg==1.) sc=mix(sc,vec3(.205,.2,.185)*(.7+.35*chipped+.6*grit),bed*.8*step(.25,chipped));
  sc=mix(sc,vec3(.024,.022,.02),max(slot,obLine(r,.80,.025,pix)*.75));
  sc=mix(sc,vec3(.37,.385,.4)*(.86+.2*obNoise(vec2(ruv.x*.7,1.))),head);
  iron=head;
  heightField=mix(heightField,.6,max(head,bed*.5))-slot;
}
if(code==7. && flg<.5) {
  float rail=obLine(abs(ruv.y),.718,.074,pix);
  float tie=obLine(mod(ruv.x,.62),.31,.206,pix)*step(abs(ruv.y),1.18);
  sc=mix(vec3(.16,.145,.132)*(.8+1.1*grit),vec3(.089,.066,.05),tie);
  sc*=1.-.66*obLine(abs(ruv.y),.708,.145,pix);
  sc=mix(sc,vec3(.39,.39,.38),rail);
  iron=rail;
  heightField+=rail+tie*.32;
}
if(code==9.) {
  float gutter=hw+ruv.y*vRInfo.z-.09;
  float dirt=obFbm(vRW.xz*3.);
  sc*=(.36+.64*smoothstep(0.,.42,gutter))*(.68+.61*dirt);
  sc*=1.-.38*obLine(gutter,.36,.018,pix);
  vec2 grate=abs(vec2(mod(ruv.x+8.,18.)-10.,gutter-.25));
  if(grate.x<.39 && grate.y<.21){
    iron=1.;
    float slot=step(.42,fract(grate.x*14.))*step(grate.x,.35)*step(grate.y,.17)*step(.018,grate.y);
    sc=vec3(.061,.05,.043)*(1.-.94*slot+.48*grit);
    heightField-=slot;
  }
}
if(code==8.) {
  float speckle=obNoise(vec2(ruv.x,ruv.y)*86.);
  sc=vec3(.165,.157,.143)*(.58+.82*speckle)*(.6+.4*smoothstep(.0,.06,.45-edge));
  sc*=mix(1.,.58,smoothstep(.11,.135,edge));
  sc*=.62+.38*smoothstep(.0,.018,abs(mod(ruv.x+.76,1.52)-.76));
  heightField=speckle;
}
if(code==11.) {
  // concrete flags from the sidewalk to the houses; vRInfo.z is where the fronts stand
  vec2 cell=vec2(ruv.x/1.52,(ruv.y-vRInfo.z)/1.58), id=floor(cell), f=fract(cell);
  float tone=obH21(id+vRInfo.w*17.), near=1.-smoothstep(.02,.3,pixelWidth);
  vec2 away=min(f,1.-f)*vec2(1.52,1.58);
  float gap=min(away.x,away.y), joint=1.-smoothstep(.006,.006+max(.012,pixelWidth),gap);
  // a slab here and there was relaid later, or is bluestone
  vec3 slab=tone>.93?vec3(.215,.235,.255):tone<.09?sc*1.2:sc;
  float agg=obNoise(vRW.xz*41.), blot=obFbm(vRW.xz*.55+id*.03);
  sc=slab*(.80+.30*tone)*(.80+.42*blot);
  sc*=mix(1.,.84+.32*agg,kd);
  // broomed one way, with a smooth margin round each slab
  sc*=1.+.07*near*(obNoise(vec2(ruv.x*3.,ruv.y*160.))-.5)*smoothstep(.05,.09,gap);
  // gum, leaks and the dirt that gathers in the joints and against the wall
  float gum=smoothstep(.87,.9,obNoise(vRW.xz*7.3))*near;
  sc*=1.-.3*gum;
  sc=mix(sc,vec3(.085,.088,.06),joint*(.55+.35*obNoise(vRW.xz*3.1))*mix(.5,1.,kd));
  sc*=.66+.34*smoothstep(-.25,.65,vRInfo.z-ruv.y);
  heightField=.3*agg*kd-joint*1.2+.12*tone;
}
if(code==13. || code==14.) {
  // the boardwalk: stone slabs, and brick in a herringbone. ruv is metres from the middle of the panel; hw and vRInfo.z are half its size
  float fade=1.-smoothstep(.03,.16,pixelWidth), gap, tone; vec2 id;
  float side=code==14. ? hw+ruv.y : 1.;                       // from the edge towards the river
  vec2 e=vec2(vRInfo.z,hw)-abs(ruv);
  if(code==13.) {
    float course=floor(ruv.y/.3), along=vRInfo.w>.5 ? ruv.x+.475 : ruv.x+.95*obH21(vec2(course,5.)), v=fract(ruv.y/.3);
    id=vec2(floor(along/.95),course+vRInfo.w*31.); float u=fract(along/.95);
    gap=min(min(u,1.-u)*.95,min(v,1.-v)*.3);
  } else if(side<.3) {
    vec2 q=vec2(ruv.x/.2,side/.15), f=fract(q); id=floor(q)+91.; f=min(f,1.-f)*vec2(.2,.15); gap=min(f.x,f.y);
  } else if(min(e.x,e.y)<.15) {
    // one course laid lengthwise round the panel
    bool end=e.x<e.y; float a=(end?ruv.y:ruv.x)/.3, f=fract(a), w=end?e.x:e.y;
    id=vec2(floor(a),end?sign(ruv.x)*7.:23.); gap=min(min(f,1.-f)*.3,min(w,.15-w));
  } else {
    vec2 q=vec2(ruv.y+ruv.x,ruv.y-ruv.x)*.70711/.15, c=floor(q), f=q-c; float k=mod(c.x-c.y,4.);
    if(k<1.5) { f.x+=k; c.x-=k; gap=min(min(f.x,2.-f.x),min(f.y,1.-f.y))*.15; }
    else { f.y+=3.-k; c.y-=3.-k; gap=min(min(f.y,2.-f.y),min(f.x,1.-f.x))*.15; }
    id=c+vRInfo.w*57.;
  }
  tone=mix(.5,obH21(id),fade);
  float hue=mix(.5,obH21(id+19.),fade), joint=1.-smoothstep(.0035,.0035+max(.005,.8*pixelWidth),gap), agg=obNoise(vRW.xz*57.);
  // worn along the middle of the walk, dirt and moss where nobody treads
  float blot=obFbm(vRW.xz*.4);
  vec3 block=diffuseColor.rgb*(code==14. ? mix(vec3(.96,.98,1.05),vec3(1.06,1.,.95),hue) : mix(vec3(1.03,1.,.95),vec3(.97,1.,.98),hue));
  sc=block*(code==14. ? .82+.34*tone : .9+.2*tone)*(.8+.38*blot)*mix(1.,.8+.4*agg,kd)*(1.+.5*grit);
  if(side<.3) sc*=1.13;
  float gum=smoothstep(.9,.93,obNoise(vRW.xz*6.1))*fade;
  sc*=1.-.22*gum;
  sc=mix(sc,code==14. ? vec3(.045,.045,.043) : vec3(.1,.098,.085),joint*(code==14. ? mix(.24,.86,fade) : mix(.08,.7,fade)));
  heightField=(.35*agg*kd+.3*tone-joint*1.1)*fade;
}
float flake = smoothstep(.47,.74,obNoise(axis*9.)+.25*grit);
paint *= (1.-.64*flake*kd)*(1.-smoothstep(.75,4.,pixelWidth));
sc = mix(sc,paintCol,clamp(paint*(.46+.32*kd)*(1.-.72*damage)*(.82+.34*grit),0.,1.));
// wet: darker, with puddles
float puddle = smoothstep(0.55, 0.7, obFbm(vRW.xz * 0.12));
sc *= 1.0 - uWet * (0.35 + 0.25 * puddle);
// snow: sidewalks white, roads slushy with wheel tracks
float tracks = code < 0.5 ? 1.0 - 0.6 * max(obLine(abs(ruv.y), hw * 0.5 - 0.9, 0.5, pix), obLine(abs(ruv.y), hw * 0.5 + 0.9, 0.5, pix)) : 1.0;
float sn = uSnow * (code < 0.5 || code > 4.5 ? 0.55 * tracks : 0.92) * (0.75 + 0.25 * obNoise(vRW.xz * 0.5));
sc = mix(sc, vec3(0.9, 0.92, 0.95), sn);
diffuseColor.rgb = sc;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(clamp(.83-sheen+grit*.24-.28*wear.b-.39*iron-.14*paint,.24,1.), mix(0.32, 0.06, puddle), uWet);
roughnessFactor = mix(roughnessFactor, 0.75, sn);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal=normalize(normal+.28*(1.-smoothstep(.035,.16,pixelWidth))*(dFdx(heightField)*normalize(dFdx(vViewPosition))+dFdy(heightField)*normalize(dFdy(vViewPosition))));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
// a little light everywhere at night, and pools under the illustrative street lamps
if (uNight > 0.01) totalEmissiveRadiance += diffuseColor.rgb * (vec3(1.0, 0.82, 0.6) * uNight * .06 + obLamp(vRW.xz, 0.)) * (1.0 + 0.6 * uWet);
`);
    // by day the boardwalk stays as grey as in the photograph, in the yellow of the sun and the blue of the shade
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `if (code > 12.5 && code < 14.5) outgoingLight = mix(outgoingLight, dot(outgoingLight, vec3(.2126, .7152, .0722)) * (code > 13.5 ? vec3(1.) : vec3(1.03, 1., .93)), .72 * (1. - uNight));
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'ob-road-v9' + (bike ? 'b' : '');
  return m;
}

type Top = (x: number, y: number) => number;
/** Highest point of a set of ribbon triangles at (x, y), or -Infinity where there are none. */
function topOf(pos: number[], from: number, to: number): Top {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos.slice(from, to), 3));
  return riderSurface([new THREE.Mesh(g)], () => -Infinity);
}

type Rail = World['transit']['rails'][number];
/** Is (x, y) within d metres of the middle of a Light Rail track? */
function nearTrack(rails: Rail[]) {
  const segs = rails.filter((r) => r.kind === 'light_rail' && !r.tunnel).flatMap((r) => Array.from({ length: r.c.length / 2 - 1 }, (_, i) => r.c.slice(i * 2, i * 2 + 4)));
  return (x: number, y: number, d: number) => segs.some(([ax, ay, bx, by]) => {
    if (x < Math.min(ax, bx) - d || x > Math.max(ax, bx) + d || y < Math.min(ay, by) - d || y > Math.max(ay, by) + d) return false;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1e-9)));
    return Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) < d;
  });
}
const TRACK = 2.65, BED = { ties: 0, sett: 1, slab: 2, street: 3 };
/** The part of a track between two distances along it. */
function cut(c: number[], from: number, to: number) {
  const out: number[] = [];
  let s = 0;
  for (let i = 0; i + 3 < c.length; i += 2) {
    const [ax, ay, bx, by] = c.slice(i, i + 4), len = Math.hypot(bx - ax, by - ay);
    const a = Math.max(0, from - s), b = Math.min(len, to - s);
    if (b > a + 1e-6) { if (!out.length) out.push(ax + (bx - ax) * a / len, ay + (by - ay) * a / len); out.push(ax + (bx - ax) * b / len, ay + (by - ay) * b / len); }
    s += len;
  }
  return out;
}
/**
 * The Light Rail's track: `track` gets a ribbon under each pair of rails, and `sides` the paving
 * beside them, out to the middle between two tracks or a little past the rail.
 */
function layTrack(rails: Rail[], track: RibbonBuilder, sides: RibbonBuilder, ground: Ground, road: Top, over?: Top) {
  // never under the street it runs in, whose surface is flat between coarser points
  const on = (raise: number): Ground => (x, y) => Math.max(ground(x, y) + .33 + raise, road(x, y) + .025);

  const lines = rails.filter((r) => r.kind === 'light_rail' && !r.tunnel), c = new THREE.Color('#3f3e3a'), real = new THREE.Color(REAL_COLOURS.minor), half = TRACK / 2;
  const segs = rails.flatMap((r, o) => (lines.includes(r) ? Array.from({ length: r.c.length / 2 - 1 }, (_, k) => [...r.c.slice(k * 2, k * 2 + 4), o]) : []));
  rails.forEach((r, i) => {
    if (!lines.includes(r)) return;
    const total = r.c.reduce((n, _, k) => (k % 2 || k < 2 ? n : n + Math.hypot(r.c[k] - r.c[k - 2], r.c[k + 1] - r.c[k - 1])), 0), top = on(r.bridge ? .6 : 0);
    // how far the paving goes on the side that (nx, ny) points to
    const reach = (x: number, y: number, nx: number, ny: number) => {
      let far = 2.25;
      for (const [ax, ay, bx, by, o] of segs) {
        if (o === i || x < Math.min(ax, bx) - 6.5 || x > Math.max(ax, bx) + 6.5 || y < Math.min(ay, by) - 6.5 || y > Math.max(ay, by) + 6.5) continue;
        const l = (bx - ax) ** 2 + (by - ay) ** 2 || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l));
        const dx = ax + (bx - ax) * t - x, dy = ay + (by - ay) * t - y, d = Math.hypot(dx, dy);
        if (d < 6.5 && dx * nx + dy * ny > d * .9) far = d / 2;
      }
      return Math.max(half, far);
    };
    const parts: [number, number, keyof typeof BED][] = [];
    let at = 0;
    for (const [a, b, bed] of [...(r.beds ?? []), [total, total, 'ties'] as [number, number, 'ties']]) {
      if (a - at > .05) parts.push([at, a, 'ties']);
      if (b - a > .05) parts.push([a, b, bed]);
      at = b;
    }
    for (const [a, b, bed] of parts) {
      const line = cut(r.c, a, b), info = [7, half, BED[bed], 0];
      track.add(line, TRACK, 0, c, i, 0, top, real, info, 2);
      if (bed === 'ties') continue;
      sides.add(line, TRACK, 0, c, i, 0, top, real, info, 2, (x, y, nx, ny) => [reach(x, y, nx, ny), half]);
      sides.add(line, TRACK, 0, c, i, 0, top, real, info, 2, (x, y, nx, ny) => [-half, -reach(x, y, -nx, -ny)]);
      // the rails carry on through the crosswalks laid over them
      if (over) for (const [l, q] of [[.83, .66], [-.66, -.83]]) sides.add(line, TRACK, 0, c, i, 0, (x, y) => Math.max(top(x, y), over(x, y)) + .006, real, info, 1, () => [l, q]);
    }
  });
}

export interface StreetLayers { streets: THREE.Mesh; bike: THREE.Mesh; roadTop: Top; setRealistic: (on: boolean) => void }

/** The stretches of a line that are not under boards (a pier's floor is its path). */
function outside(c: number[], under: (x: number, y: number) => boolean): number[][] {
  if (!c.some((_, i) => i % 2 === 0 && under(c[i], c[i + 1]))) return [c];
  const runs: number[][] = [];
  let run: number[] = [];
  for (let i = 0; i + 3 < c.length; i += 2) {
    const [ax, ay, bx, by] = c.slice(i, i + 4), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / .5));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n;
      if (!under(x, y)) run.push(x, y); else if (run.length) { runs.push(run); run = []; }
    }
  }
  runs.push(run);
  return runs.filter((q) => q.length > 3);
}
export async function buildStreets(roads: Road[], ground: Ground, net: RoadNet, rails: World['transit']['rails'], boarded?: (x: number, y: number) => boolean): Promise<StreetLayers> {
  const sb = new RibbonBuilder(ground);
  const bb = new RibbonBuilder(ground);
  const c = new THREE.Color(), rc = new THREE.Color();
  // draw order: roads, then sidewalks/paths, then crossings
  const order = (r: Road) => (r.kind === 'road' ? 0 : r.kind === 'crossing' ? 2 : 1);
  const idx = roads.map((_, i) => i).sort((a, b) => order(roads[a]) - order(roads[b]));
  let start = performance.now();
  const onTrack = nearTrack(rails);
  // Crossings and lane paint follow the asphalt they lie on (and the track bed where they cross it).
  let trackTop: Top = () => -Infinity, roadTop: Top = () => -Infinity;
  let laidRoads = false;
  const laid = (lift: number, over: number): Ground => (x, y) => Math.max(roadTop(x, y), trackTop(x, y), ground(x, y) + lift) + over;
  for (const i of idx) {
    if (!laidRoads && roads[i].kind !== 'road') {
      laidRoads = true;
      roadTop = topOf(sb.pos, 0, sb.pos.length);
      const tracks = new RibbonBuilder(ground);
      layTrack(rails, tracks, tracks, ground, roadTop);
      trackTop = topOf(tracks.pos, 0, tracks.pos.length);
    }
    if (performance.now() - start > 12) {
      await nextFrame();
      start = performance.now();
    }
    const r = roads[i];
    if (r.tunnel) continue;
    const bridgeLift = r.bridge ? 0.6 : 0;
    if (r.kind === 'cycleway') {
      bb.add(r.c, r.w, 0, c.set(ROAD_COLOURS.cycleway), i, 0, laid(.405 + bridgeLift, .012), rc.set(REAL_COLOURS.cycleway), [4, r.w / 2, 0, 0], 3);
      continue;
    }
    if (r.kind === 'crossing') {
      sb.add(r.c, r.w, 0, c.set(ROAD_COLOURS.crossing), i, 0, laid(.3 + bridgeLift, .012), rc.set(REAL_COLOURS.crossing), [2, r.w / 2, 0, 0], 1);
      continue;
    }
    let key: string;
    if (r.kind === 'road') key = ['motorway', 'trunk', 'primary', 'secondary', 'trunk_link', 'primary_link', 'secondary_link'].includes(r.hw) ? 'major' : r.hw === 'service' || r.hw === 'track' ? 'service' : 'minor';
    else key = r.kind;
    const lift = r.kind === 'road' ? 0.3 : 0.4;
    const major = ['trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link'].includes(r.hw);
    const flags = r.kind === 'road' ? (!r.oneway && (major || (r.lanes ?? 0) >= 2 && r.hw !== 'residential') ? 1 : 0) | (r.oneway && (r.lanes ?? 1) >= 2 ? 2 : 0) | (major ? 4 : 0) : 0;
    const runs = (r.kind === 'path' || r.kind === 'pedestrian' || r.kind === 'sidewalk') && boarded ? outside(r.c, boarded) : [r.c];
    for (const run of runs) sb.add(run, r.w, lift + bridgeLift, c.set(ROAD_COLOURS[key] || ROAD_COLOURS.minor), i, 0, undefined, rc.set(REAL_COLOURS[key] || REAL_COLOURS.minor), [r.sett ? 12 : SURFACE[key] ?? 0, r.w / 2, flags, r.lanes ?? (r.oneway ? 1 : 2)]);
    // Bridge the orthophoto gap only on the road-facing side of parallel
    // sidewalks. Recess the infill below lane paint and the sidewalk lip.
    if(r.kind==='sidewalk') for(const run of runs) {
      for(let j=0;j+3<run.length;j+=2){
        const [x,y,bx,by]=run.slice(j,j+4), dx=bx-x,dy=by-y;
        const len=Math.hypot(dx,dy);
        const near=net.nearest((x+bx)/2,(y+by)/2,18,s=>s.drive && Math.abs(s.hx*dx+s.hy*dy)>=.79*len);
        if(!near || len<.05) continue;
        const gap=near.dist-near.seg.halfW-r.w/2;
        if(gap<-.2 || gap>4.8) continue;
        const side=dx*(near.py-y)-dy*(near.px-x)>0?1:-1;
        const width=Math.max(.55,gap+.72);
        // tracks between the street and the sidewalk bring their own paving
        const off=side*(r.w/2+width/2-.09), px=(x+bx)/2-dy/len*off, py=(y+by)/2+dx/len*off;
        if(onTrack(px,py,width/2+1)) continue;
        sb.add([x,y,bx,by],width,.245,c,i,side*(r.w/2+width/2-.09),undefined,
          rc.set('#505052'),[9,width/2,side,0]);
      }
    }
  }
  // on-street facilities: one ribbon per side that has one, placed by the shared lane rule (bikelane.ts)
  for (const i of idx) {
    const r = roads[i];
    if (r.tunnel || r.kind !== 'road') continue;
    const on = laid(.3 + (r.bridge ? .6 : 0), .008);
    for (const l of bikeLanes(r)) {
      if (performance.now() - start > 12) { await nextFrame(); start = performance.now(); }
      if (l.kind === 'shared') bb.add(r.c, l.half * 2, 0, c.set(ROAD_COLOURS.bikelane), i, l.centre, on, rc.set(REAL_COLOURS.minor), [0, l.half, 0, 0], 2);
      // In the realistic look an on-street bike lane is asphalt with white edge lines (green paint only marks separated cycleways)
      else bb.add(r.c, l.half * 2, 0, c.set(ROAD_COLOURS.bikelane), i, l.centre, on, rc.set(l.kind === 'track' ? REAL_COLOURS.cycleway : REAL_COLOURS.bikelane), [5, l.half, 0, 0], 2);
    }
  }
  await nextFrame();
  const streets = sb.build(ribbonMaterial(-2, 'crossings'), 'streets');
  const bike = bb.build(ribbonMaterial(-4, 'all'), 'bike');
  streets.userData.layer = 'roads';
  bike.userData.layer = 'roads';
  const mats = { s: [streets.material as THREE.Material, roadMaterial(-2)], b: [bike.material as THREE.Material, roadMaterial(-4, true)] };
  const setRealistic = (on: boolean) => {
    for (const [mesh, pair] of [[streets, mats.s], [bike, mats.b]] as [THREE.Mesh, THREE.Material[]][]) {
      mesh.material = pair[on ? 1 : 0];
      const cols = mesh.geometry.userData.colours;
      mesh.geometry.setAttribute('color', on ? cols.real : cols.thematic);
    }
  };
  return { streets, bike, roadTop, setRealistic };
}

export function buildParcelLines(world: World, ground: Ground): THREE.LineSegments {
  const pts: number[] = [];
  for (const p of world.parcels)
    for (const poly of p.rings)
      for (const ring of poly) {
        const r = pairs(ring);
        for (let i = 0; i < r.length; i++) {
          const seg = densify([r[i], r[(i + 1) % r.length]], 10);
          for (let k = 0; k < seg.length - 1; k++) {
            const [ax, ay] = seg[k], [bx, by] = seg[k + 1];
            pts.push(ax, ground(ax, ay) + 0.7, -ay, bx, ground(bx, by) + 0.7, -by);
          }
        }
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#8c6a48', transparent: true, opacity: 0.55, depthWrite: false }));
  m.name = 'parcels';
  m.renderOrder = 2;
  return m;
}

export const RAIL_COLOUR = '#2f6fa8';

export function buildTransitLines(world: World, ground: Ground, streets: StreetLayers): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'transit';
  const rb = new RibbonBuilder(ground), sides = new RibbonBuilder(ground);
  layTrack(world.transit.rails, rb, sides, ground, streets.roadTop, riderSurface([streets.streets], () => -Infinity));
  const rails = rb.build(ribbonMaterial(-8), 'rails');
  const thematicRails=rails.material, track=roadMaterial(-8), paved=sides.build(track,'track-paving');
  paved.visible=false;
  grp.add(rails,paved);
  const routes = buildRouteLines(world, ground);
  grp.add(routes, buildPlatforms(world, ground));
  // bus routes as thin draped lines
  const bus: number[] = [];
  for (const br of world.transit.busRoutes)
    for (const seg of br.segs) {
      const s = densify(pairs(seg), 15);
      for (let k = 0; k < s.length - 1; k++) {
        const [ax, ay] = s[k], [bx, by] = s[k + 1];
        bus.push(ax, ground(ax, ay) + 1.2, -ay, bx, ground(bx, by) + 1.2, -by);
      }
    }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(bus, 3));
  const busLines = new THREE.LineSegments(bg, new THREE.LineBasicMaterial({ color: '#c0782a', transparent: true, opacity: 0.8 }));
  busLines.name = 'busroutes';
  grp.add(busLines);
  grp.userData.streetView=(on:boolean)=>{
    routes.visible=busLines.visible=!on;
    rails.material=on?track:thematicRails;
    rails.geometry.setAttribute('color',on?rails.geometry.userData.colours.real:rails.geometry.userData.colours.thematic);
    paved.geometry.setAttribute('color',paved.geometry.userData.colours.real);
    paved.visible=on;
  };
  return grp;
}

/** Bus stop points often fall in the carriageway. Stand the (illustrative) post at the curb beside it. */
function curbside(net: RoadNet, x: number, y: number): [number, number] {
  const n = net.nearest(x, y, 14, s => s.drive && net.roads[s.ri].hw !== 'service');
  if (!n || n.dist > n.seg.halfW + .3) return [x, y];
  const side = n.side >= 0 ? 1 : -1, off = side * (n.seg.halfW + .45);
  return [n.px - n.seg.hy * off, n.py + n.seg.hx * off];
}

export function buildStops(world: World, heights: Map<object, number>, net: RoadNet, surface: Ground): { group: THREE.Group; markers: THREE.Group; pickables: THREE.Object3D[] } {
  const group = new THREE.Group();
  group.name = 'stops';
  const pickables: THREE.Object3D[] = [];
  /** oversized map symbols: they belong to the Atlas, not to the street */
  const markers = new THREE.Group();
  group.add(markers);
  const mats = Object.fromEntries(Object.entries(MODE_COLOUR).map(([k, color]) => [k, new THREE.MeshLambertMaterial({ color })]));
  const capMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const poleGeo = new THREE.CylinderGeometry(0.35, 0.35, 9, 8);
  const discGeo = new THREE.CylinderGeometry(2.4, 2.4, 0.7, 24);
  const capGeo = new THREE.CylinderGeometry(1.6, 1.6, 0.75, 24);
  world.transit.stations.forEach((s, i) => {
    const g = new THREE.Group();
    const stMat = mats[s.mode ?? 'light_rail'];
    const pole = new THREE.Mesh(poleGeo, stMat);
    pole.position.y = 4.5;
    const disc = new THREE.Mesh(discGeo, stMat);
    disc.rotation.x = Math.PI / 2;
    disc.position.y = 10.5;
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(0, 10.5, 0.05);
    g.add(pole, disc, cap);
    g.position.set(s.x, s.g, -s.y);
    g.userData = { layer: 'station', index: i };
    for (const m of [pole, disc, cap]) { m.userData = g.userData; m.castShadow = true; pickables.push(m); }
    markers.add(g);
  });
  // bus stops: instanced posts
  const n = world.transit.busStops.length;
  // Preserve the stop index used for picking.
  const panel = (w:number,h:number,d:number,y:number,hex:number) => {
    const g = new THREE.BoxGeometry(w,h,d).translate(0,y,0);
    const c = new THREE.Color(hex);
    const rgb = new Float32Array(g.getAttribute('position').count*3);
    for(let i=0;i<rgb.length;i+=3) c.toArray(rgb,i);
    g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    return g;
  };
  const busGeo = mergeGeometries([
    panel(.067,2.78,.067,1.32,0x657377), panel(.474,.617,.09,2.461,0xf4ecdc),
    panel(.474,.164,.101,2.69,0xf6b822), panel(.308,.132,.102,2.459,0x24323c),
    panel(.35,.04,.102,2.259,0x365886),
  ]);
  const inst = new THREE.InstancedMesh(busGeo, new THREE.MeshLambertMaterial({vertexColors:true}), n);
  const m4 = new THREE.Matrix4();
  world.transit.busStops.forEach((s, i) => { const [x, y] = curbside(net, s.x, s.y); m4.makeTranslation(x, (x === s.x && y === s.y ? heights.get(s)! : surface(x, y)) - .02, -y); inst.setMatrixAt(i, m4); });
  inst.userData = { layer: 'busstop' };
  inst.castShadow = true;
  inst.computeBoundingSphere();
  group.add(inst);
  // Enamel stop flags share one canvas and the same pole transforms.
  const flag=document.createElement('canvas');
  flag.width=256;flag.height=336;
  const ink=flag.getContext('2d')!;
  ink.fillStyle='#f5f1e6';ink.fillRect(0,0,256,336);
  ink.fillStyle='#f8ba24';ink.fillRect(0,0,256,93);
  ink.fillStyle='#17222b';ink.textAlign='center';ink.font='bold 65px Arial';ink.fillText('BUS',128,71);
  ink.beginPath();ink.arc(128,194,76,0,Math.PI*2);ink.lineWidth=10;ink.strokeStyle='#17222b';ink.stroke();
  ink.fillRect(76,150,104,25);ink.fillRect(115,166,26,82);
  ink.fillStyle='#224872';ink.fillRect(0,288,256,48);
  ink.fillStyle='#ffffff';ink.font='bold 32px Arial';ink.fillText('BUS STOP',128,324);
  const map=new THREE.CanvasTexture(flag);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
  const faces=new THREE.InstancedMesh(new THREE.PlaneGeometry(.474,.617).translate(0,2.461,.054),
    new THREE.MeshStandardMaterial({map,roughness:.52}),n*2);
  const reverse=new THREE.Matrix4().makeRotationY(Math.PI);
  for(let i=0;i<n;i++){
    inst.getMatrixAt(i,m4);
    faces.setMatrixAt(2*i,m4);
    faces.setMatrixAt(2*i+1,m4.multiply(reverse));
  }
  faces.receiveShadow=true;
  group.add(faces);
  pickables.push(inst);
  return { group, markers, pickables };
}

// Footprints arrive one refinement stage after roads. Keep inferred walks
// separate so the mapped network can already be displayed during download.
export async function buildMissingWalks(net: RoadNet, ground: Ground, fp: import('./footprints').Footprints, rails: Rail[]) {
  const onTrack = nearTrack(rails);
  const rb = new RibbonBuilder(ground), walks: import('./paving').Walk[] = [];
  const thematic = new THREE.Color(ROAD_COLOURS.sidewalk), real = new THREE.Color(REAL_COLOURS.sidewalk);
  let start = performance.now();
  for (const s of net.segs) {
    const r = net.roads[s.ri];
    if (!s.drive || r.bridge || r.tunnel || !['primary','secondary','tertiary','residential','unclassified','living_street'].includes(r.hw)) continue;
    if (performance.now() - start > 14) { await nextFrame(); start = performance.now(); }
    const width = ['primary','secondary','tertiary'].includes(r.hw) ? 2 : 1.6;
    const count = Math.ceil(s.len / 3), step = s.len / count;
    for (const side of [-1, 1]) {
      const off = side * (s.halfW + width / 2 - .08);
      let run = -1;
      for (let i = 0; i <= count; i++) {
        const d = (i + .5) * step;
        const x = s.ax + d*s.hx, y = s.ay + d*s.hy;
        const cx = x - off*s.hy, cy = y + off*s.hx;
        const clear = i < count &&
          !net.nearest(x, y, s.halfW + 4.5, t => net.roads[t.ri].kind === 'sidewalk' &&
            Math.abs(s.hx*t.hx + s.hy*t.hy) > .78,
            (t, lateral) => lateral * side * (s.hx*t.hx + s.hy*t.hy) < 0) &&
          !net.nearest(cx, cy, 23, t => t.drive && t.ri !== s.ri && !net.roads[t.ri].bridge && !net.roads[t.ri].tunnel,
            (t, _, dist) => dist < t.halfW + Math.abs(s.hx*t.hy - s.hy*t.hx)*step/2 + width/2) &&
          !fp.overlaps(cx, cy, s.hx, s.hy, step/2, width/2) && !onTrack(cx, cy, width/2 + 1.4);
        if (clear && run < 0) run = i;
        if (!clear && run >= 0) {
          const point = (k: number) => [s.ax + s.hx*k*step, s.ay + s.hy*k*step];
          rb.add([...point(run), ...point(i)], width, .40, thematic, s.ri, off, undefined, real, [1,width/2,0,0]);
          const [ax, ay] = point(run), [bx, by] = point(i);
          walks.push({ ax: ax - off*s.hy, ay: ay + off*s.hx, bx: bx - off*s.hy, by: by + off*s.hx, halfW: width/2, side });
          run = -1;
        }
      }
    }
  }
  const flat = ribbonMaterial(-2), concrete = roadMaterial(-2);
  const mesh = rb.build(flat, 'Estimated sidewalks');
  return { mesh, walks, setRealistic(on: boolean) {
    mesh.material = on ? concrete : flat;
    const colours = mesh.geometry.userData.colours;
    mesh.geometry.setAttribute('color', on ? colours.real : colours.thematic);
  } };
}
