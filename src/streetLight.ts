import * as T from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { ENV } from './env';

// Use the scene colour buffer's depth, avoiding a second geometry pass.
// View-space samples are limited to a metre to avoid halos across the skyline.
export class StreetLight {
  private material = new T.ShaderMaterial({
    depthTest:false, depthWrite:false,
    uniforms:{ wet:ENV.uWet, up:{value:new T.Vector3()}, image:{value:null}, zMap:{value:null}, clip:{value:new T.Vector2()},
      invFocal:{value:new T.Vector2()}, pixel:{value:new T.Vector2()} },
    vertexShader:`varying vec2 v;
      void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader:`
      varying vec2 v;
      uniform sampler2D image,zMap;
      uniform vec3 up; uniform float wet;
      uniform vec2 clip,invFocal,pixel;
      vec3 pointAt(vec2 uv){
        float d=texture2D(zMap,uv).r;
        float z=clip.x/(1.-d*(1.-clip.x/clip.y));
        return vec3((2.*uv-1.)*invFocal,-1.)*z;
      }
      vec3 shorter(vec3 a,vec3 b){return dot(a,a)<dot(b,b)?a:b;}
      float hash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
        q+=dot(q,q.yzx+19.19);
        return fract((q.x+q.y)*q.z);
      }
      void main(){
        vec3 c=texture2D(image,v).rgb;
        vec3 p=pointAt(v);
        float n=hash(gl_FragCoord.xy);
        if(p.z > -95.){
          vec2 dx=vec2(pixel.x,0.),dy=vec2(0.,pixel.y);
          vec3 x=shorter(pointAt(v+dx)-p,p-pointAt(v-dx));
          vec3 y=shorter(pointAt(v+dy)-p,p-pointAt(v-dy));
          vec3 normal=normalize(cross(x,y)+vec3(0.,0.,1e-10));
          float angle=6.283185*n;
          vec2 dir=vec2(cos(angle),sin(angle));
          vec2 radius=min(0.54/(-p.z*invFocal),pixel*64.);
          float occ=0.;
          for(int i=0;i<16;i++){
            float t=(float(i)+.65)/16.;
            vec3 delta=pointAt(v+dir*radius*(.035+.965*t*t))-p;
            float d=max(length(delta),.001);
            occ+=max(0.,(dot(normal,delta)-.009)/d-.075)*(1.-smoothstep(.1,1.2,d));
            dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
          }
          // Approximate reflections only on nearby wet, upward-facing surfaces.
          // March in view space and reject misses, offscreen samples and sky.
          float height=-dot(p,up);
          if(wet>.1 && height>.45 && height<4. && dot(normal,up)>.91 && p.z>-48.){
            vec3 ray=reflect(normalize(p),up);
            float ripple=hash(floor(gl_FragCoord.xy*vec2(.18,.65)))-.5;
            ray.y+=.048*ripple;
            float travel=.32;
            for(int j=0;j<22;j++){
              vec3 q=p+travel*ray;
              if(q.z>-.1) break;
              vec2 st=.5-.5*q.xy/(q.z*invFocal);
              if(any(lessThan(st,vec2(.01)))||any(greaterThan(st,vec2(.99)))) break;
              float gap=pointAt(st).z-q.z;
              if(gap>=0. && gap<travel*.24+.22 && travel>.75){
                vec2 blur=vec2(pixel.x,3.*pixel.y);
                vec3 reflected=(texture2D(image,st).rgb*2.+texture2D(image,st+blur).rgb+
                  texture2D(image,st-blur).rgb)*.25;
                float fade=(1.-smoothstep(25.,48.,-p.z))*smoothstep(.01,.1,min(st.x,1.-st.x));
                c=mix(c,reflected,wet*fade*(.24+.12*n));
                break;
              }
              travel=travel*1.19+.16;
            }
          }
          c*=exp(-.235*occ*(1.-smoothstep(55.,95.,-p.z)));
        }
        gl_FragColor=vec4(c,1.);

      }`
  });
  readonly pass = new ShaderPass(this.material,'image');

  prepare(camera:T.PerspectiveCamera, buffer:T.WebGLRenderTarget){
    const u=this.material.uniforms;
    u.zMap.value=buffer.depthTexture;
    u.pixel.value.set(1/buffer.width,1/buffer.height);
    u.clip.value.set(camera.near,camera.far);
    camera.updateMatrixWorld();
    u.up.value.set(0,1,0).transformDirection(camera.matrixWorldInverse);
    const proj=camera.projectionMatrix.elements;
    u.invFocal.value.set(1/proj[0],1/proj[5]);
  }
}
