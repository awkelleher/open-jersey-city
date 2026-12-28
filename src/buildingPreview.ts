import * as T from 'three';
import type { BuildingLayer } from './buildings';
export type Proposal={height:number;sign:string;colour:string};
export type Preview={height:number;draw:(canvas:HTMLCanvasElement,angle:number,change?:Proposal)=>void;dispose:()=>void};

// Extract one non-indexed span. Own the copied attributes, never modify the town mesh.
export function buildingPreview(renderer:T.WebGLRenderer,layer:BuildingLayer,shops:T.Group|undefined,id:string):Preview|undefined{
  const i=layer.buildings.findIndex(b=>b.id===id),span=layer.spans[i];
  if(!span)return;
  const building=layer.buildings[i],source=layer.chunks[span.chunk].mesh.geometry;
  const geo=new T.BufferGeometry();
  for(const [key,a] of Object.entries(source.attributes)){
    geo.setAttribute(key,new T.BufferAttribute(a.array.slice(span.start*a.itemSize,(span.start+span.count)*a.itemSize),a.itemSize));
  }
  geo.computeBoundingBox();

  const scene=new T.Scene(),group=new T.Group();
  group.add(new T.Mesh(geo,layer.realMaterial));
  const copied:T.InstancedMesh[]=[];
  for(const item of shops?.children??[])if(item.name==='frontage-'+id||item.userData.building===id){
    const copy=item.clone();copy.visible=true;group.add(copy);
    copy.traverse(o=>{if(o instanceof T.InstancedMesh)copied.push(o)});
  }
  const signs:T.Mesh[]=[];
  group.traverse(o=>{
    if(o instanceof T.Mesh&&o.geometry instanceof T.PlaneGeometry&&o.name&&o.name!=='S.S. PIERCE BUILDING')signs.push(o);
  });
  const board=signs.length===1?signs[0]:undefined,original=board?.material;
  const sample=document.createElement('canvas');sample.width=768;sample.height=128;
  const ink=sample.getContext('2d')!,map=new T.CanvasTexture(sample);
  map.colorSpace=T.SRGBColorSpace;
  const proposed=new T.MeshBasicMaterial({map,toneMapped:false});
  const bounds=new T.Box3().setFromObject(group),center=bounds.getCenter(new T.Vector3());
  const side=bounds.getSize(new T.Vector3()).length();
  scene.add(group,new T.HemisphereLight(0xfffaff,0xdbc9b4,1.6));
  const light=new T.DirectionalLight(0xfff0d7,2);light.position.set(3,7,5);scene.add(light);
  scene.background=new T.Color(0xe4eae7);
  const target=new T.WebGLRenderTarget(720,460);
  target.texture.colorSpace=T.SRGBColorSpace;
  const camera=new T.OrthographicCamera(-side*.8,side*.8,side*.51,-side*.51,.1,side*8);
  camera.layers.enable(2);
  return {height:+building.h.toFixed(1),
    draw(canvas,angle,change){
      if(board){
        if(change?.sign){
          ink.fillStyle=change.colour;ink.fillRect(0,0,768,128);
          ink.fillStyle='white';ink.font='600 80px system-ui';ink.textAlign='center';
          ink.fillText(change.sign,384,94,728);map.needsUpdate=true;
          board.material=proposed;
        }else if(original)board.material=original;
      }
      const ratio=change?change.height/Math.max(.1,building.h):1;
      group.scale.y=ratio;group.position.y=building.base*(1-ratio);
      const radius=side*2;
      camera.position.set(center.x+radius*Math.sin(angle),center.y+radius*.29,center.z+radius*Math.cos(angle));
      camera.lookAt(center);
      camera.zoom=1/Math.max(1,ratio*1.6-0.6);camera.updateProjectionMatrix();
      const old=renderer.getRenderTarget();
      const bytes=new Uint8Array(720*460*4);
      try{
        renderer.setRenderTarget(target);renderer.render(scene,camera);
        renderer.readRenderTargetPixels(target,0,0,720,460,bytes);
      }finally{renderer.setRenderTarget(old)}
      const ctx=canvas.getContext('2d')!,image=ctx.createImageData(720,460);
      for(let y=0;y<460;y++)image.data.set(bytes.subarray(y*2880,(y+1)*2880),(459-y)*2880);
      ctx.putImageData(image,0,0);
      if(change?.sign){
        ctx.fillStyle=change.colour;ctx.fillRect(110,388,500,60);
        ctx.fillStyle='white';ctx.font='bold 30px system-ui';ctx.textAlign='center';ctx.fillText(change.sign,360,428,470);
      }
    },
    dispose(){proposed.dispose();map.dispose();geo.dispose();target.dispose();copied.forEach(o=>o.dispose())}
  };
}
