/** @typedef {ReturnType<typeof import('./geometry.mjs').buildKit>} Kit */
import { Vector3 } from 'three';

export const paperSizes = {a4:[210,297],letter:[215.9,279.4]};

// Only inline JPEGs from validated plans may reach an image loader or SVG href.
/** @param {Kit} kit */
export function shellArtwork(kit) {
  const uri='shell' in kit.plan ? kit.plan.shell.artwork : null;
  return typeof uri==='string' && uri.length<=340000 &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(uri) ? uri : null;
}

/** Normalized image coordinates (top-left origin) at each model vertex.
 * @param {{x:number,y:number}[]} points */
export function photoCoords(points) {
  const xs=points.map(p=>p.x), ys=points.map(p=>p.y);
  const left=Math.min(...xs), top=Math.max(...ys);
  const width=Math.max(...xs)-left, height=top-Math.min(...ys);
  return points.map(p=>({x:(p.x-left)/width,y:(top-p.y)/height}));
}

/** Affine matrix from the unit image square to the unfolded polygon (net mm).
 * @param {Kit['parts'][number]} part @param {number} i */
export function photoMatrix(part,i) {
  const uv=photoCoords(part.planes[i].points), net=part.net.faces[i].points;
  // Together with vertex zero, pick the widest-area triangle for a stable basis.
  let det=0,j=0,k=0;
  const rel=uv.map(p=>({x:p.x-uv[0].x,y:p.y-uv[0].y}));
  for (let m=1;m<uv.length;m++) for (let n=m+1;n<uv.length;n++) {
    const area=rel[m].x*rel[n].y-rel[m].y*rel[n].x;
    if (Math.abs(area)>Math.abs(det)) {det=area;j=m;k=n;}
  }
  if (!det) throw new Error('Cannot map artwork to a degenerate front face.');
  const axis=key=>{
    const u=net[j][key]-net[0][key], v=net[k][key]-net[0][key];
    const a=(u*rel[k].y-v*rel[j].y)/det, c=(v*rel[j].x-u*rel[k].x)/det;
    return [a,c,net[0][key]-a*uv[0].x-c*uv[0].y];
  };
  const [a,c,e]=axis('x'), [b,d,f]=axis('y');
  return [a,b,c,d,e,f];
}

/** @param {Kit} kit @param {keyof typeof paperSizes} format */
export function paginate(kit, format) {
  if (!Object.hasOwn(paperSizes,format)) throw new Error('Choose A4 or US Letter.');
  const [width,height]=paperSizes[format];
  const margin=12, top=43, bottom=height-20, gap=6, caption=8;
  const scale=Math.min(1,...kit.parts.flatMap(({net:{bounds:b}})=>[
    (width-2*margin)/(b.right-b.x),(bottom-top-caption)/(b.bottom-b.y)
  ]));
  /** @type {{part:Kit["parts"][number],x:number,y:number,w:number,h:number,tx:number,ty:number}[][]} */
  const sheets=[[]];
  let x=margin,y=top,row=0;
  for (const part of kit.parts) {
    const b=part.net.bounds;
    const w=(b.right-b.x)*scale, h=(b.bottom-b.y)*scale+caption;
    if (x+w>width-margin+.001) { x=margin; y+=row+gap; row=0; }
    if (y+h>bottom+.001) { sheets.push([]); x=margin; y=top; row=0; }
    sheets.at(-1).push({part,x,y,w,h,tx:x-b.x*scale,ty:y+caption-b.y*scale});
    x+=w+gap;
    row=Math.max(row,h);
  }
  /** @type {Kit["parts"][]} */
  const guide = [];
  for (let i=0;i<kit.parts.length;i+=6) guide.push(kit.parts.slice(i,i+6));
  return {width,height,scale,sheets,guide};
}

const defaultEye=new Vector3(.95,.65,1.4).normalize();

/** @param {Kit} kit @param {Kit["parts"][number]} part */
export function illustration(kit,part) {
  const eye=defaultEye.clone();
  const photo=shellArtwork(kit);
  if (part.part.mount) {
    const support=kit.parts[part.part.mount.part-1];
    const normal=support.planes.find(plane=>plane.name===part.part.mount.face).n.clone().transformDirection(support.world);
    const relative=new Vector3().setFromMatrixPosition(part.world).sub(new Vector3().setFromMatrixPosition(support.world));
    const emphasis=new Vector3().crossVectors(new Vector3(0,1,0),normal);
    eye.addScaledVector(relative.normalize(),.46).addScaledVector(normal,1.32);
    if (eye.clone().cross(new Vector3(0,1,0)).lengthSq()<.015) eye.addScaledVector(emphasis.lengthSq()>.01?emphasis:new Vector3(.7,0,1),.45);
    eye.normalize();
  }
  const across=new Vector3(0,1,0).cross(eye).normalize();
  const upwards=eye.clone().cross(across);
  const raw=kit.parts.slice(0,part.id).flatMap(s=>s.planes.map(face=>{
    const points=face.points.map(p=>p.clone().applyMatrix4(s.world));
    const depth=points.reduce((sum,p)=>sum+p.dot(eye)/points.length,0);
    return {points:points.map(p=>({x:p.dot(across),y:-p.dot(upwards)})),depth,
      marks:part.id===s.id && meshKit(kit.plan) && !(photo && face.name==='front') ? face.marks.map(mark=>({color:mark.color,
        points:mark.points.map(p=>p.clone().applyMatrix4(s.world)).map(p=>({x:p.dot(across),y:-p.dot(upwards)}))
      })) : [],
      color:part.id===s.id?face.color:'#e4e0eb',
      visible:face.n.clone().transformDirection(s.world).dot(eye)>0};
  })).filter(p=>p.visible).sort((a,b)=>a.depth-b.depth);
  const coords=raw.flatMap(f=>f.points);
  const minX=Math.min(...coords.map(p=>p.x)), minY=Math.min(...coords.map(p=>p.y));
  const w=Math.max(...coords.map(p=>p.x))-minX, h=Math.max(...coords.map(p=>p.y))-minY;
  const scale=Math.min(41/w,24/h);
  const transform=({x,y})=>({x:(x-minX-w/2)*scale+22,y:(y-minY-h/2)*scale+13});
  return raw.flatMap(face=>[
    {color:face.color,points:face.points.map(transform),mark:false},
    ...face.marks.map(mark=>({color:mark.color,points:mark.points.map(transform),mark:true}))
  ]);
}

/** @param {Kit["parts"][number]} part */
/** Kits whose pieces are unfolded meshes with numbered seams rather than legacy boxes. */
export const meshKit = plan => 'shell' in plan || 'sculpture' in plan || 'figure' in plan;

export function instruction(part, shell=false) {
  if (part.part.attach) return `Glue the numbered tabs, then glue it onto the ${part.part.attach.toLowerCase()}.`;
  if (shell) return 'Glue tabs to matching seam numbers.';
  if (!part.part.mount) return 'Fold and close this part first.';
  const {part:parent,face}=part.part.mount;
  return `Join A${part.id-1} to part ${parent} (${face}).`;
}
