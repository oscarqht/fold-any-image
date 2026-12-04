import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildKit, foldMatrices } from './geometry.mjs';
import { photoCoords, shellArtwork } from './print.mjs';

export type Kit = ReturnType<typeof buildKit>;
export type Mode = 'model' | 'fold' | 'print';
type Solid = Kit['parts'][number];
const identity = new T.Quaternion();
const ease = (n:number) => n*n*(3-2*n);

export class PaperScene {
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.OrthographicCamera();
  private controls: OrbitControls;
  private group = new T.Group();
  private pieces: {group:T.Group; faces:T.Group[]; tabs:T.Mesh[]; solid:Solid; position:T.Vector3; rotation:T.Quaternion}[] = [];
  private kit?: Kit;
  private light = new T.DirectionalLight('#fff8ef',2.75);
  private floor: T.Mesh;
  private shadowSize=150;
  private observer: ResizeObserver;
  private mode:Mode = 'model';
  private step=0;
  private progress=1;
  private targetMode:Mode='print';
  private needsDraw=true;
  private needsPose=true;

  constructor(private host:HTMLElement) {
    this.renderer=new T.WebGLRenderer({alpha:true,antialias:true});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
    this.renderer.shadowMap.enabled=true;
    this.renderer.shadowMap.autoUpdate=false;
    this.renderer.outputColorSpace=T.SRGBColorSpace;
    this.renderer.domElement.setAttribute('aria-label','Rotatable 3D paper model. Use arrow keys to rotate, plus and minus to zoom.');
    this.renderer.domElement.tabIndex=0;
    host.append(this.renderer.domElement);
    this.controls=new OrbitControls(this.camera,this.renderer.domElement);
    this.controls.enablePan=false;
    this.controls.minZoom=.55;
    this.controls.maxZoom=2.4;
    this.controls.maxPolarAngle=Math.PI*.49;
    this.controls.minPolarAngle=.075;
    this.controls.enableDamping=true;
    this.controls.addEventListener('change',()=>{this.needsDraw=true;});
    this.renderer.domElement.addEventListener('keydown',event=>{
      if (event.key==='+' || event.key==='=' || event.key==='-') {
        this.camera.zoom=T.MathUtils.clamp(this.camera.zoom*(event.key==='-'?1/1.12:1.12),this.controls.minZoom,this.controls.maxZoom);
        this.camera.updateProjectionMatrix();
      } else if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) {
        const offset=this.camera.position.clone().sub(this.controls.target);
        const spherical=new T.Spherical().setFromVector3(offset);
        if (event.key==='ArrowLeft') spherical.theta-=.13;
        if (event.key==='ArrowRight') spherical.theta+=.13;
        if (event.key==='ArrowUp') spherical.phi-=.10;
        if (event.key==='ArrowDown') spherical.phi+=.10;
        spherical.phi=T.MathUtils.clamp(spherical.phi,this.controls.minPolarAngle,this.controls.maxPolarAngle);
        this.camera.position.copy(this.controls.target).add(offset.setFromSpherical(spherical));
        this.controls.update();
      } else return;
      this.needsDraw=true;
      event.preventDefault();
    });
    this.scene.add(this.group, new T.HemisphereLight('#fffbff','#b5a6cd',2.02),this.light,this.light.target);
    this.light.castShadow=true;
    this.light.shadow.mapSize.set(1024,1024);
    this.light.shadow.bias=-.0003;
    this.light.shadow.normalBias=.28;
    this.floor=new T.Mesh(new T.PlaneGeometry(2500,2500),new T.ShadowMaterial({color:'#524572',opacity:.24}));
    this.floor.rotation.x=-Math.PI/2;
    this.floor.receiveShadow=true;
    this.scene.add(this.floor);
    this.observer=new ResizeObserver(()=>this.resize());
    this.observer.observe(host);
    this.renderer.setAnimationLoop(this.draw);
  }

  private resize() {
    const {clientWidth:w,clientHeight:h}=this.host;
    if (!w || !h) return;
    this.renderer.setSize(w,h,false);
    this.needsDraw=true;
    const radius=this.shadowSize/2;
    const aspect=w/h;
    this.camera.left=-radius*aspect;
    this.camera.right=radius*aspect;
    this.camera.top=radius;
    this.camera.bottom=-radius;
    this.camera.near=1;
    this.camera.far=2000;
    this.camera.updateProjectionMatrix();
  }

  load(kit:Kit) {
    this.kit=kit;
    const photo=shellArtwork(kit);
    this.group.traverse(object=>{
      if (object instanceof T.Mesh || object instanceof T.LineLoop) {
        object.geometry.dispose();
        object.material.map?.dispose();
        object.material.dispose();
      }
    });
    this.group.clear();
    this.pieces=kit.parts.map(solid=>{
      const group=new T.Group();
      group.userData.partId=solid.id;
      const position=new T.Vector3().setFromMatrixPosition(solid.world);
      const rotation=new T.Quaternion().setFromRotationMatrix(solid.world);
      const faces=solid.planes.map(plane=>{
        const face=new T.Group();
        face.matrixAutoUpdate=false;
        const artwork=plane.name==='front'?photo:null;
        const panel=this.polygon(plane.points,plane.color,plane.n,artwork);
        panel.castShadow=true;
        panel.receiveShadow=true;
        face.add(panel);
        // Creases read as the bright edge of folded card, as on a real model.
        const outline=new T.LineLoop(new T.BufferGeometry().setFromPoints(plane.points),
          new T.LineBasicMaterial({color:'#fffaf0',transparent:true,opacity:.6}));
        face.add(outline);
        if (!artwork) for (const [index,mark] of plane.marks.entries()) {
          face.add(this.polygon(mark.points.map(p=>p.clone().addScaledVector(plane.n,.025+index*.004)),mark.color,plane.n));
        }
        group.add(face);
        return face;
      });
      const tabs=solid.net.tabHinges.map(hinge=>{
        const panel=this.polygon(hinge.points,'#d9c3eb');
        panel.matrixAutoUpdate=false;
        faces[hinge.face].add(panel);
        return panel;
      });
      this.group.add(group);
      return {group,faces,tabs,solid,position,rotation};
    });
    this.reset();
  }

  private polygon(points:T.Vector3[],color:string,normal?:T.Vector3,artwork?:string|null) {
    const geometry=new T.BufferGeometry().setFromPoints(points);
    if (normal) {
      // Project to the face's own plane so concave silhouettes do not fill in
      // the spaces between ears, legs, or other profile features.
      const u=points[1].clone().sub(points[0]).normalize();
      const v=normal.clone().cross(u);
      const contour=points.map(point=>new T.Vector2(point.dot(u),point.dot(v)));
      const triangles=T.ShapeUtils.triangulateShape(contour,[]);
      geometry.setIndex(triangles.flatMap(([a,b,c])=>{
        const edge=contour[b].clone().sub(contour[a]);
        return edge.cross(contour[c].clone().sub(contour[a]))>0?[a,b,c]:[a,c,b];
      }));
    } else {
      geometry.setIndex(points.slice(2).flatMap((_,i)=>[0,i+1,i+2]));
    }
    geometry.computeVertexNormals();
    if (artwork) {
      const uv=photoCoords(points).flatMap(p=>[p.x,1-p.y]); // TextureLoader flips image rows for GL.
      geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      const map=new T.TextureLoader().load(artwork,()=>{this.needsDraw=true;});
      map.colorSpace=T.SRGBColorSpace;
      return new T.Mesh(geometry,new T.MeshBasicMaterial({map,side:T.DoubleSide}));
    }
    // Matte card stock: flat-shaded panels, no sheen.
    return new T.Mesh(geometry,new T.MeshStandardMaterial({
      color,roughness:1,metalness:0,flatShading:true,side:T.DoubleSide,
      polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1,
    }));
  }

  view(mode:Mode,step:number,progress:number) {
    if (this.mode!==mode || this.step!==step || this.progress!==progress) this.needsPose=true;
    this.mode=mode; this.step=step; this.progress=progress;
    if (mode==='print') return;
    if (mode!==this.targetMode) this.reset();
  }

  reset() {
    const kit=this.kit;
    if (!kit) return;
    const folded=this.mode==='fold';
    const size=Math.max(kit.size.x,kit.size.z,kit.size.y);
    const maxNet=Math.max(...kit.parts.map(({net:{bounds:b}})=>Math.max(b.right-b.x,b.bottom-b.y)));
    const aspect=Math.max(.55,this.host.clientWidth/(this.host.clientHeight||1));
    this.shadowSize=folded?Math.max(size*1.55,maxNet*1.37)/Math.min(aspect,1):size*1.23/Math.min(aspect,1);
    const r=size*2;
    const target=kit.center.clone();
    if (folded) target.x+=size*.18;
    this.controls.target.copy(target);
    this.camera.zoom=1;
    // The photograph already contains its own perspective; only hint at shell depth.
    const photoView=!folded && shellArtwork(kit);
    const viewOffset=photoView ? new T.Vector3(.18,.12,1.25) : new T.Vector3(.96,folded?1.15:.68,1.25);
    this.camera.position.copy(target).addScaledVector(viewOffset,r);
    this.controls.update();
    this.floor.position.y=kit.min.y-.35;
    this.light.position.copy(kit.center).add(new T.Vector3(-r*.65,r*.92,r*.42));
    this.light.target.position.copy(kit.center);
    Object.assign(this.light.shadow.camera,{left:-size*1.5,right:size*1.5,top:size*1.5,bottom:-size*1.5,near:1,far:r*5});
    this.light.shadow.camera.updateProjectionMatrix();
    this.targetMode=this.mode;
    this.resize();
    this.needsPose=true;
  }

  private applyPose() {
    if (!this.kit) return;
    for (const [i,piece] of this.pieces.entries()) {
      const active=this.mode==='fold' && i===this.step;
      piece.group.visible=this.mode!=='fold' || i<=this.step;
      const stage=ease(T.MathUtils.clamp((this.progress-.56)/.44,0,1));
      const fold=active?ease(T.MathUtils.clamp(this.progress/.62,0,1)):1;
      piece.group.position.copy(piece.position);
      piece.group.quaternion.copy(piece.rotation);
      if (active) {
        const {bounds}=piece.solid.net;
        const from=this.step===0?this.kit.center.clone():new T.Vector3(this.kit.max.x+(bounds.right-bounds.x)*.52+5,this.kit.min.y,this.kit.center.z);
        from.x-=(bounds.x+bounds.right)/2;
        from.z-=(bounds.y+bounds.bottom)/2;
        from.y=this.kit.min.y+.7;
        piece.group.position.lerpVectors(from,piece.position,stage);
        piece.group.position.y+=Math.sin(stage*Math.PI)*Math.max(10,this.kit.size.y*.14);
        piece.group.quaternion.copy(identity).slerp(piece.rotation,stage);
      }
      piece.tabs.forEach((tab,j)=>{
        const {pivot,axis,angle}=piece.solid.net.tabHinges[j];
        tab.visible=active && this.progress<.69;
        const tabFold=ease(T.MathUtils.clamp((this.progress-.24)/.38,0,1));
        tab.matrix.makeRotationAxis(axis,angle*tabFold);
        tab.matrix.setPosition(pivot.clone().sub(pivot.clone().applyMatrix4(tab.matrix)));
        tab.matrixWorldNeedsUpdate=true;
      });
      const matrices=foldMatrices(piece.solid,fold);
      piece.faces.forEach((face,j)=>{
        (face.children[0] as T.Mesh).receiveShadow=!active;
        face.matrix.copy(matrices[j]);
        face.matrixWorldNeedsUpdate=true;
      });
    }
  }

  private draw=()=>{
    if (this.mode==='print' || !this.host.clientWidth) return;
    this.controls.update();
    if (this.needsPose) {
      this.applyPose();
      this.renderer.shadowMap.needsUpdate=true;
      this.needsPose=false;
      this.needsDraw=true;
    }
    if (!this.needsDraw) return;
    this.renderer.render(this.scene,this.camera);
    this.needsDraw=false;
  };
}
