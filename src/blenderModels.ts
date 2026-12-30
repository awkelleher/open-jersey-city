import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { nextFrame, type StreetObject } from './data';
import type { ObjectHeights } from './objectGround';

const furniture: Record<string,string> = {
  bike:'bicycle_rider', bench:'sidewalk_bench', lamp:'street_lamp_01', rack:'bike_rack', mailbox:'usps_collection_box'
};
type Part = { mesh:T.InstancedMesh, local:T.Matrix4 };

// Illustrative static meshes. Preserve the GLB node transforms, including the offset of the pram.
export class BlenderModels {
  private parts = new Map<string,Part[]>();
  private transform = new T.Matrix4();
  private tilt = new T.Matrix4();
  private composed = new T.Matrix4();
  constructor(group:T.Group, invalidate:()=>void) {
    const loader = new GLTFLoader();
    // Smaller assets first. Each worker waits for decoding and a paint before taking another.
    const queue = [furniture.rack, furniture.mailbox, furniture.bike, furniture.lamp, furniture.bench];
    const worker = async () => {
      while (queue.length) {
        const name = queue.shift()!;
        try {
          const {scene} = await loader.loadAsync(import.meta.env.BASE_URL+'models/blender/'+name+'.glb');
          scene.updateMatrixWorld(true);
          // The interactive rider has a full pedalling rig. Reuse the bicycle
          // from the posed Blender composition at racks, batched by finish.
          if(name===furniture.bike){
            const byFinish=new Map<T.Material,T.BufferGeometry[]>();
            scene.traverse(node=>{
              if(!(node instanceof T.Mesh) || /^(Rider|Forearm|Hand|Shin|Shoe|Thigh|UpperArm)/.test(node.name)) return;
              const g=node.geometry.index?node.geometry.toNonIndexed():node.geometry.clone();
              g.applyMatrix4(node.matrixWorld).rotateY(Math.PI/2);
              for(const key of Object.keys(g.attributes)) if(key!=='position' && key!=='normal') g.deleteAttribute(key);
              if(!byFinish.has(node.material)) byFinish.set(node.material,[]);
              byFinish.get(node.material)!.push(g);
            });
            scene.clear();
            for(const [mat,parts] of byFinish) scene.add(new T.Mesh(mergeGeometries(parts),mat));
            scene.updateMatrixWorld(true);
          }
          const parts:Part[]=[];
          scene.traverse(node=>{
            if(!(node instanceof T.Mesh)) return;
            const material = node.material as T.MeshStandardMaterial;
            if(/_opacity$/.test(material.name)) {
              material.alphaTest=.36;
              material.transparent=false;
              material.depthWrite=true;
              material.side=T.DoubleSide;
            } else if(material.transparent) material.depthWrite=false;
            // Preserve painted and powder-coated finishes in the outdoor environment.
            material.metalness=Math.min(material.metalness,.36);
            const mesh=new T.InstancedMesh(node.geometry,material,128);
            mesh.name=name;
            mesh.count=0;
            mesh.castShadow=!material.transparent;
            mesh.receiveShadow=true;
            group.add(mesh);
            parts.push({mesh,local:node.matrixWorld.clone()});
          });
          if(parts.length) this.parts.set(name,parts);
          invalidate();
        } catch (error) {
          console.warn('Using procedural fallback for '+name,error);
        }
        await nextFrame();
      }
    };
    void worker();
    void worker();
  }
  reset() {
    for(const parts of this.parts.values()) for(const {mesh} of parts) mesh.count=0;
  }
  place(o:StreetObject,heights:ObjectHeights) {
    const parts=this.parts.get(furniture[o.kind]);
    if(!parts || parts[0].mesh.count>=parts[0].mesh.instanceMatrix.count) return false;
    this.transform.makeRotationY(o.angle);
    const slope=heights.slope.get(o);
    if(slope) this.transform.multiply(this.tilt.makeRotationZ(slope));
    this.transform.setPosition(o.x,heights.get(o)!-(o.kind==='bike'?.012:0),-o.y);
    if(o.kind==='bike' && slope) this.transform.multiply(this.tilt.makeTranslation(.34*Math.tan(slope),0,0));
    for(const {mesh,local} of parts)
      mesh.setMatrixAt(mesh.count++,this.composed.multiplyMatrices(this.transform,local));
    return true;
  }
  finish() {
    for(const parts of this.parts.values()) for(const {mesh} of parts) {
      mesh.visible=mesh.count>0;
      if(!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate=true;
      mesh.computeBoundingSphere();
    }
  }
}
