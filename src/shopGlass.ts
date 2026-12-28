import * as T from 'three';
import { ENV } from './env';
import type { Shop } from './cornerShops';

const street={value:null as T.CubeTexture|null}, ready={value:false};
const rooms=new Map<string,T.CanvasTexture[]>();
// Illustrative interiors. Three depth planes share one coordinate system across both door leaves.
function texture(c:HTMLCanvasElement){
  const t=new T.CanvasTexture(c);
  t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;t.wrapS=T.RepeatWrapping;
  return t;
}
type Display=Shop|'shoes'|'pharmacy'|'pizzeria';
function room(kind:Display,door:boolean,variant:number){
  const bank=kind==='entrance'||kind.startsWith('bank');
  const books=kind==='book'||kind==='top', sweets=kind==='burdick'||kind==='paris';
  const key=[bank?'bank':books?'books':sweets?'cafe':kind==='pharmacy'||kind==='shoes'||kind==='pizzeria'?kind:'retail',door,variant].join('/');
  if(rooms.has(key))return rooms.get(key)!;
  let seed=7321+variant*21;
  const rnd=()=> (seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  const layers=[0,1,2].map(layer=>{
    const c=document.createElement('canvas');c.width=768;c.height=512;
    const g=c.getContext('2d')!;
    function rect(x:number,y:number,w:number,h:number,color:string){
      g.fillStyle=color;g.fillRect(x,y,w,h);
    }
    function lamp(x:number,y:number){
      rect(x-1,0,2,y,'#291b15');
      g.shadowBlur=24;g.shadowColor='#ffb855';
      rect(x-17,y,34,11,'#f3ae52');rect(x-15,y+9,30,5,'#ffffe7');g.shadowBlur=0;
      const glow=g.createRadialGradient(x,y,0,x,y,104);
      glow.addColorStop(0,'#ffca7199');glow.addColorStop(1,'#ffb45800');
      g.fillStyle=glow;g.fillRect(x-104,y-104,208,208);
    }
    function display(x:number,y:number,w:number){
      rect(x,y,w,246,'#2d1911');
      for(let j=0;j<4;j++){
        const top=y+j*60;
        rect(x+3,top,w-6,3,'#faca88');
        for(let k=x+7;k<x+w-24;k+=books?10:25){
          const h=books?23+27*rnd():14+14*rnd();
          rect(k,top+56-h,books?9:22,h,['#b88448','#501f14','#eacad0','#795933','#cfad7c','#844421'][Math.floor(rnd()*6)]);
          rect(k+2,top+48,books?5:18,2,'#fbd99d');
        }
        rect(x,top+56,w,4,'#906446');
      }
    }
    if(layer===0){
      rect(0,0,768,512,bank?'#c4a782':'#7f4d32');
      rect(0,0,768,56,'#523c2a');rect(0,53,768,4,'#ffda84');
      for(let i=0;i<768;i+=64)rect(i,58,2,338,'#40291e55');
      rect(0,391,768,121,'#493525');
      for(let i=0;i<3;i++){
        const x=i*256+24;
        if(bank){
          if((i+variant)%3===0){rect(x,85,204,312,'#34281d');rect(x+11,96,182,300,'#253444');continue}
          rect(x,100,204,139,'#352620');rect(x+5,105,194,129,'#eee0be');
          rect(x+14,114,176,111,'#244461');rect(x+14,189,176,36,'#718888');
          for(let a=0;a<172;a+=7)rect(x+14+a,189,6,-6-rnd()*43,'#162739');
        }else display(x,123,206);
        lamp(x+91,77);
      }
    }else if(layer===1){
      for(let x=84;x<768;x+=210)lamp(x,153+variant*12);
      g.translate(bank && variant===1 ? 310 : 0,variant*12);
      if(bank && variant===2){
        // A low lobby seat and small table leave a clear sightline to the wall.
        for(const x of [92,502]){
          rect(x,372,145,68,'#392e28');rect(x,355,145,48,'#815739');
          rect(x+6,361,133,35,'#aa815b');rect(x,405,145,7,'#d1ad7d');
        }
        rect(359,385,10,68,'#281c16');rect(300,377,128,9,'#b59968');
        return texture(c);
      }
      if(kind==='pharmacy'||kind==='shoes'){
        // Separate backlit shelf bays with end panels and staggered shelves.
        const pharmacy=kind==='pharmacy';
        for(let x=24;x<745;x+=246){
          rect(x,176,211,290,pharmacy?'#aca898':'#523d2b');
          for(let j=0;j<4;j++){
            const y=242+68*j;
            rect(x+3,y-63,205,4,'#fff3c8');
            rect(x-3,y,217,8,pharmacy?'#e7d9c0':'#c4a272');
            if(pharmacy){
              for(let k=0;k<10;k++){
                const h=21+22*rnd(),left=x+5+20*k;
                rect(left,y-h,17,h,'#f0eadb');
                rect(left,y-h+5,17,h*.36,['#3e7f85','#9f4148','#51658b'][j%3]);
              }
            }else for(const left of [x+21,x+124]){
              g.fillStyle=['#a85a32','#24232b','#bfa677','#59282a'][j];
              g.beginPath();g.moveTo(left,y-4);g.lineTo(left,y-32);
              g.bezierCurveTo(left+30,y-13,left+18,y-48,left+44,y-24);
              g.bezierCurveTo(left+56,y-15,left+79,y-16,left+75,y-4);g.fill();
              rect(left,y-5,75,5,'#ecd8b9');
            }
          }
        }
        return texture(c);
      }
      if(kind==='pizzeria'||(!bank && !books && !sweets && variant===2)){
        for(let x=100;x<768;x+=270){
          rect(x-4,350,9,97,'#292223');rect(x-42,445,84,7,'#1a1714');
          rect(x-85,337,170,13,'#dbab76');
          for(const sign of [-1,1]){
            const left=x+sign*87;
            rect(left-28,382,56,11,'#75382a');
            rect(left+sign*25,302,5,146,'#362820');
            rect(left-sign*21,393,5,55,'#362820');
            rect(left-19+sign*23,301,39,43,'#a85530');
          }
          rect(x-9,307,18,30,'#f4d5b1');
        }
        return texture(c);
      }
      rect(12,305,744,143,bank?'#684838':'#42271e');
      for(let x=12;x<756;x+=9)rect(x,311,3,135,'#cda16a66');
      rect(7,295,754,12,'#edc397');rect(7,307,754,4,'#281b18');
      for(let x=60;x<740;x+=201){
        if(bank && x===261) continue;
        if(bank){rect(x,246,86,43,'#191619');rect(x+37,287,12,9,'#201e1a')}
        else {rect(x,253,107,42,'#becfc655');rect(x,251,107,3,'#ffe9be');
          for(let k=0;k<6;k++)rect(x+5+16*k,279-rnd()*6,13,14,'#d49855')}
      }
    }else if(!door){
      if(books)display(212,265,345);
      else if(sweets){
        g.translate(0,-59);rect(178,409,418,103,'#41231b');rect(175,402,424,8,'#be8d52');
        for(let i=0;i<5;i++)for(let k=0;k<1+(i+variant)%3;k++){
          const x=199+i*76,y=379-k*24;
          rect(x,y,64,22,k%2?'#f4d6ab':'#672820');rect(x+26,y,7,22,'#dfae56');rect(x,y,64,3,'#ffe9bb');
        }
      }else if(variant!==1){
        const x=variant%2?477:294;
        for(let j=0;j<75;j++){
          g.fillStyle=['#24331b','#525725','#354a21'][j%3];
          g.beginPath();g.ellipse(x+rnd()*80-40,399-rnd()*160,9,39,rnd()*2-1,0,7);g.fill();
        }
        rect(x-38,397,76,105,'#a97f5a');rect(x-41,393,82,9,'#edc595');
      }
    }
    return texture(c);
  });
  rooms.set(key,layers);return layers;
}
export function pane(kind:Display,w:number,h:number,door:boolean,j:number){
  const [back,mid,nearby]=room(kind,door,j%3);
  const mat=new T.ShaderMaterial({
    uniforms:{street,ready,night:ENV.uNight,sky:ENV.uSkyCol,back:{value:back},mid:{value:mid},nearby:{value:nearby},phase:{value:((j*0.61803399)%1)},size:{value:new T.Vector2(w,h)}},
    vertexShader:`
      varying vec2 st; varying vec3 ray,normalW;
      void main(){
        vec4 world=modelMatrix*vec4(position,1.);
        vec3 eye=cameraPosition-world.xyz;
        normalW=modelMatrix[2].xyz;
        ray=eye*mat3(modelMatrix);
        st=uv;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader:`
      uniform samplerCube street;
      uniform bool ready;
      uniform sampler2D back,mid,nearby;
      uniform vec2 size;
      uniform float night,phase;
      uniform vec3 sky;
      varying vec2 st; varying vec3 ray,normalW;
      void main(){
        vec2 stepUV=ray.xy/max(.25,ray.z)/vec2(4.1,3.);
        stepUV.y=clamp(stepUV.y,-.073,.073);
        vec2 base=(st-.5)*size/vec2(4.1,3.)+vec2(.5+phase,.47);
        vec2 farUV=base-3.6*stepUV;
        // Stop at the floor/ceiling before the rear wall. This prevents
        // clamp-to-edge smears when looking down from Atlas.
        float depth=abs(stepUV.y)<.0001 ? 3.6 : clamp((base.y-step(0.,-stepUV.y))/stepUV.y,0.,3.6);
        vec3 inside=texture2D(back,farUV).rgb*.87;
        vec2 tile=vec2(4.1*(base.x-stepUV.x*depth),depth);
        vec2 joint=abs(fract(tile/.61)-.5);
        float seam=smoothstep(.465,.5,max(joint.x,joint.y));
        vec3 floorCol=mix(vec3(.14,.092,.061),vec3(.048,.033,.022),depth/3.6)*(1.-.32*seam);
        float downlight=length(fract(tile/1.35)-.5);
        vec3 ceiling=vec3(.082,.06,.041)+vec3(1.,.65,.3)*exp(-downlight*17.)*4.;
        if(farUV.y<0.) inside=floorCol;
        if(farUV.y>1.) inside=ceiling;
        vec4 m=texture2D(mid,base-1.65*stepUV);
        vec4 f=texture2D(nearby,base-.36*stepUV);
        m.a*=smoothstep(1.60,1.67,depth);
        f.a*=smoothstep(.33,.37,depth);
        inside=mix(mix(inside,m.rgb*.91,m.a),f.rgb*.98,f.a);
        vec3 dir=reflect(-normalize(ray),vec3(0.,0.,1.));
        vec3 outRay=vec3(dir.x*normalW.z+dir.z*normalW.x,dir.y,-dir.x*normalW.x+dir.z*normalW.z);
        // Until all probe faces are ready (and on low quality), reflect
        // a continuous street elevation instead of a uniform strip of sky.
        float az=atan(outRay.z,outRay.x)*5.;
        float cornice=.18+.12*fract(sin(floor(az)*43.2)*318.3);
        vec2 bay=fract(vec2(az*4.,outRay.y*13.));
        float windowLight=step(.28,bay.x)*step(.33,bay.y);
        vec3 opposite=mix(vec3(.21,.12,.078),vec3(.04,.082,.12),windowLight);
        opposite=mix(vec3(.085,.09,.105),opposite,smoothstep(-.06,.02,outRay.y));
        vec3 reflected=ready?textureCube(street,outRay).rgb:mix(opposite,sky,smoothstep(cornice-.004,cornice+.004,outRay.y));
        float edge=min(min(st.x,1.-st.x),min(st.y,1.-st.y));
        // Layered glass, about 25% head on, rising to a mirror at a glancing angle
        float fr=.245+.63*pow(1.-clamp(dir.z,0.,1.),4.2);
        // lamps warm the room from above; the floor falls away
        inside*=(.62+.5*smoothstep(0.,.42,st.y))*(1.+.3*smoothstep(.62,1.,st.y));
        // The canopy occludes the top of the shopfront. Keep glass cool,
        // with a little extra sky at the top of each pane.
        reflected*=vec3(.93,1.06,1.22)*(1.+.48*st.y);
        inside*=1.-.67*smoothstep(.65,1.,st.y);
        inside*=.75+.25*smoothstep(.0,.17,min(st.x,1.-st.x));
        reflected+=sky*.14*smoothstep(.32,.84,st.y)*(1.-night);
        vec3 col=inside*mix(vec3(.98,.83,.66),vec3(1.5,1.18,.8),night)*(1.-fr)+reflected*fr+vec3(.004,.009,.011)*(1.-night);
        gl_FragColor=vec4(col*(.41+.59*smoothstep(0.,.067,edge)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Mesh(new T.PlaneGeometry(w,h),mat);mesh.layers.set(2);return mesh;
}

// Amortize the street capture over six frames. Never sample the target being written.
export function streetProbe(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.Camera){
  camera.layers.enable(2);
  let face=0,stamp='',index=0;
  const targets=[0,1].map(()=>new T.WebGLCubeRenderTarget(384));
  const cube=new T.CubeCamera(.35,165,targets[0]);
  cube.coordinateSystem=T.WebGLCoordinateSystem;cube.updateCoordinateSystem();
  return (active:boolean,light:string)=>{
    if(!active){face=0;ready.value=false;return}
    if(!face){
      if(ready.value&&stamp===light&&cube.position.distanceToSquared(camera.position)<100)return;
      stamp=light;cube.position.copy(camera.position);cube.updateMatrixWorld();
    }
    const old=renderer.getRenderTarget(),shadow=renderer.shadowMap.autoUpdate,bg=scene.background;
    try{
      renderer.shadowMap.autoUpdate=false;scene.background=ENV.uSkyCol.value;
      renderer.setRenderTarget(targets[index],face);
      renderer.render(scene,cube.children[face] as T.Camera);
    }finally{renderer.setRenderTarget(old);renderer.shadowMap.autoUpdate=shadow;scene.background=bg}
    if(++face===6){street.value=targets[index].texture;ready.value=true;index=1-index;face=0}
  };
}
