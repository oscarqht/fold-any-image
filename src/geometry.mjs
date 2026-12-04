import { buildShellParts, validateShell } from './shell.mjs';
import { colorSculpture, validateSculptureMarks } from './sculpture-marks.mjs';
import { validateSculpture } from './sculpture.mjs';
import { buildFigureParts, validateFigure } from './figure.mjs';
import { Matrix4, Quaternion, Vector3 } from 'three';

export const faces = ['bottom', 'top', 'front', 'right', 'back', 'left'];
const rings = [[0,1,2,3], [7,6,5,4], [3,2,6,7], [2,1,5,6], [1,0,4,5], [0,3,7,4]];
/**
 * @typedef {{x:number,y:number}} Point
 * @typedef {{name:string,size:number[],color:string,taper:number[],shift:number[],colors:Record<string,string>,marks:{face:string,shape:string,color:string,at:number[],size:number[]}[],mount:{part:number,face:string,at:number[],turn:number}|null}} Part
 * @typedef {{title:string,parts:Part[]}} Plan
 * @typedef {{label:string,point:Vector3,polygon:Point[],receiver:boolean}} Joint
 * @typedef {{name:string,points:Vector3[],n:Vector3,u:Vector3,up:Vector3,center:Vector3,i:number,color:string,marks:{color:string,points:Vector3[]}[],joints?:Joint[]}} Plane
 */
const v = (x,y,z) => new Vector3(x,y,z);
const mean = points => points.reduce((sum,p) => sum.add(p), v(0,0,0)).divideScalar(points.length);
const normal = points => points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
const num = (n,min,max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
const str = (s,max) => typeof s === 'string' && s.trim().length > 0 && s.length <= max && !/[\u0000-\u001f]/.test(s);
const hex = s => typeof s === 'string' && /^#[a-f0-9]{6}$/i.test(s);
const pair = (p,min,max) => Array.isArray(p) && p.length === 2 && p.every(n => num(n,min,max));

export function validatePlan(input) {
  if (input && Object.hasOwn(input,'sculpture')) {
    if (!str(input.title,52)) throw new Error('The sculpture needs a title.');
    return {title:input.title.trim(),sculpture:{...validateSculpture(input.sculpture),marks:validateSculptureMarks(input.sculpture.marks)}};
  }
  if (input && Object.hasOwn(input,'figure')) {
    if (!str(input.title,52)) throw new Error('The figure needs a title.');
    return {title:input.title.trim(),figure:validateFigure(input.figure)};
  }
  if (input && Object.hasOwn(input,'shell')) {
    if (!str(input.title,52)) throw new Error('The shell needs a title.');
    return {title:input.title.trim(),shell:validateShell(input.shell)};
  }
  return validateParts(input);
}

/** @returns {Plan} */
function validateParts(input) {
  if (!input || !str(input.title,52) || !Array.isArray(input.parts) || !num(input.parts.length,1,20)) {
    throw new Error('The plan needs a title and 1–20 paper parts.');
  }
  const parts = input.parts.map((p,i) => {
    if (!p || !str(p.name,32) || !hex(p.color) || !Array.isArray(p.size) || p.size.length !== 3 || !p.size.every(n => num(n,5,125))) {
      throw new Error(`Part ${i+1} needs a name, a hex color, and width, height and depth from 5 to 125 mm.`);
    }
    const taper = p.taper ?? [1,1];
    const shift = p.shift ?? [0,0];
    const colors = p.colors ?? {};
    const marks = p.marks ?? [];
    // Free polygons carry posterized photo artwork in face coordinates.
    const poly = m => m.shape === 'poly' && Array.isArray(m.points) && m.points.length >= 3 && m.points.length <= 120 &&
      m.points.every(q => pair(q,0,1));
    const shape = m => poly(m) || (['oval','rect','diamond'].includes(m.shape) &&
      pair(m.at,.06,.94) && pair(m.size,.025,.88) && !m.at.some((n,j) => n-m.size[j]/2 < 0 || n+m.size[j]/2 > 1));
    if (!pair(taper,.08,1.6) || !pair(shift,-.65,.65) || !colors || typeof colors !== 'object' ||
      Object.entries(colors).some(([f,c]) => !faces.includes(f) || !hex(c)) || !Array.isArray(marks) || marks.length > 240 ||
      marks.filter(m => m?.shape !== 'poly').length > 12 ||
      marks.some(m => !m || !faces.includes(m.face) || !hex(m.color) || !shape(m))) {
      throw new Error(`Part ${i+1} has invalid taper, shift, face colors or markings.`);
    }
    const mount = p.mount;
    if (i > 0 && (!mount || !Number.isInteger(mount.part) || !num(mount.part,1,i) ||
      !faces.includes(mount.face) || !pair(mount.at,-1,1) || !num(mount.turn ?? 0,-180,180))) {
      throw new Error(`Part ${i+1} must attach to a face of an earlier part.`);
    }
    return {name:p.name.trim(),size:p.size,color:p.color,taper,shift,colors,marks,
      mount:i ? {part:mount.part,face:mount.face,at:mount.at,turn:mount.turn ?? 0} : null};
  });
  return {title:input.title.trim(),parts};
}

function corners(w,d,x,y,z) {
  return [v(x-w/2,y,z-d/2),v(x+w/2,y,z-d/2),v(x+w/2,y,z+d/2),v(x-w/2,y,z+d/2)];
}

const edgeKey = (a,b) => a<b ? `${a}:${b}` : `${b}:${a}`;
const line = (a,b) => [a.x,a.y,b.x,b.y];
const flatten = p => ({x:p.x,y:p.z});
const cross = (a,b,p) => (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);

function overlaps(a,b) {
  return [a,b].every(poly => poly.every((p,i) => {
    const q = poly[(i+1)%poly.length];
    const extent = points => points.map(point => cross(p,q,point));
    const aa = extent(a), bb = extent(b);
    return Math.min(Math.max(...aa),Math.max(...bb))-Math.max(Math.min(...aa),Math.min(...bb)) > .001;
  }));
}

/** @param {Part} part */
function solids(part) {
  const [w,h,d] = part.size;
  const pts = [...corners(w,d,0,0,0), ...corners(w*part.taper[0],d*part.taper[1],w*part.shift[0],h,d*part.shift[1])];
  const edges = new Map();
  /** @type {Plane[]} */
  const planes = rings.map((ids,i) => {
    const points = ids.map(id => pts[id]);
    const center = mean(points);
    const n = normal(points);
    const u = points[1].clone().sub(points[0]).normalize();
    const up = n.clone().cross(u);
    const name = faces[i];
    const plane = {name,points,n,u,up,center,i,color:part.colors[name] ?? part.color,
      marks:part.marks.filter(mark => mark.face===name).map(mark => faceMark(points,mark))};
    ids.forEach((id,j) => {
      const next = (j+1)%4, key = edgeKey(id,ids[next]);
      if (!edges.has(key)) edges.set(key,[]);
      edges.get(key).push({i,j,next});
    });
    return plane;
  });
  // Each side hinges on the bottom. The top hinges to the front side.
  const parent = [-1,2,0,0,0,0];
  const order = [0,2,3,4,5,1];
  const hinges = planes.map((face,i) => {
    if (!i) return null;
    const p = parent[i];
    const pair = [...edges.values()].find(entries => entries.some(e=>e.i===i) && entries.some(e=>e.i===p));
    if (!pair) throw new Error('Missing shared hinge.');
    const e = pair.find(e=>e.i===i);
    const pivot = face.points[e.j];
    const axis = face.points[e.next].clone().sub(pivot).normalize();
    const dest = planes[p].n;
    const angle = Math.atan2(axis.dot(face.n.clone().cross(dest)),face.n.dot(dest));
    return {parent:p,pivot,axis,angle};
  });
  return {planes,edges,order,hinges,part};
}

export function foldMatrices(solid, progress) {
  const matrices = solid.planes.map(() => new Matrix4());
  if (solid.rootFlat && progress !== 1) {
    const {rotation,height} = solid.rootFlat;
    matrices[solid.order[0]].makeRotationFromQuaternion(new Quaternion().slerp(rotation,1-progress))
      .setPosition(0,-height*(1-progress),0);
  }
  for (const i of solid.order.slice(1)) {
    const {parent,pivot,axis,angle} = solid.hinges[i];
    const hinge = new Matrix4().makeRotationAxis(axis,angle*(1-progress));
    hinge.setPosition(pivot.clone().sub(pivot.clone().applyMatrix4(hinge)));
    matrices[i].multiplyMatrices(matrices[parent],hinge);
  }
  return matrices;
}

function faceMark(points,{at,size,shape,color,points:outline}) {
  const place = (u,t) => points[0].clone().lerp(points[1],u).lerp(points[3].clone().lerp(points[2],u),t);
  if (shape==='poly') return {color,points:outline.map(([u,t]) => place(u,t))};
  const points2 = Array.from({length:shape==='oval'?24:4},(_,i) => {
    if (shape==='rect') return [[-1,-1],[1,-1],[1,1],[-1,1]][i];
    const a = 2*Math.PI*i/(shape==='oval'?24:4);
    return [Math.cos(a),Math.sin(a)];
  });
  return {color,points:points2.map(([a,b]) => {
    const u = at[0]+size[0]*a/2, t = at[1]+size[1]*b/2;
    return points[0].clone().lerp(points[1],u).lerp(points[3].clone().lerp(points[2],u),t);
  })};
}

function mountPart(solid,parent) {
  const {at,face,turn} = solid.part.mount;
  const surface = parent.planes[faces.indexOf(face)];
  const local = p => ({x:p.clone().sub(surface.center).dot(surface.u),y:p.clone().sub(surface.center).dot(surface.up)});
  const polygon = surface.points.map(local);
  const angle = turn*Math.PI/180;
  const right = surface.u.clone().applyAxisAngle(surface.n,angle);
  const depth = right.clone().cross(surface.n);
  const footprint = solid.planes[0].points.map(p => right.clone().multiplyScalar(p.x).addScaledVector(depth,p.z).add(surface.center)).map(local);
  const canFit = offset => footprint.every(p => polygon.every((a,j) => cross(a,polygon[(j+1)%4],{x:p.x+offset.x,y:p.y+offset.y}) >= -.02));

  // Find the closest legal placement to the requested offset. For tapered faces
  // a rectangular bound alone is insufficient, so test the actual contact polygon.
  const limits = ['x','y'].map(axis => [
    Math.min(...polygon.map(p=>p[axis]))-Math.min(...footprint.map(p=>p[axis])),
    Math.max(...polygon.map(p=>p[axis]))-Math.max(...footprint.map(p=>p[axis]))
  ]);
  const desired = limits.map(([a,b],i) => a+(b-a)*(at[i]+1)/2);
  const options = [{x:desired[0],y:desired[1]}];
  for (let a=0;a<=12;a++) for (let b=0;b<=12;b++) {
    options.push({x:limits[0][0]+(limits[0][1]-limits[0][0])*a/12,y:limits[1][0]+(limits[1][1]-limits[1][0])*b/12});
  }
  options.sort((a,b) => Math.hypot(a.x-desired[0],a.y-desired[1])-Math.hypot(b.x-desired[0],b.y-desired[1]));
  const used = surface.joints ?? [];
  const fits = offset => canFit(offset) && used.every(joint=>!overlaps(joint.polygon,footprint.map(p=>({x:p.x+offset.x,y:p.y+offset.y}))));
  const offset = options.find(fits);
  if (!offset) throw new Error(`${solid.part.name} does not fit on the ${face} of ${parent.part.name}.`);
  const contact = surface.center.clone().addScaledVector(surface.u,offset.x).addScaledVector(surface.up,offset.y);
  solid.world = new Matrix4().makeBasis(right,surface.n,depth).setPosition(contact).premultiply(parent.world);
  const label = `A${solid.id-1}`;
  surface.joints = [...used,{label,point:contact,polygon:footprint.map(p=>({x:p.x+offset.x,y:p.y+offset.y})),receiver:true}];
  solid.planes[0].joints = [{label,point:v(0,0,0),polygon:solid.planes[0].points.map(flatten),receiver:false}];
}

function placeSeamLabels(seams,occupied,existing) {
  const rectangle=(x,y,label)=>{
    const w=label.length*.57+.35, h=1.25;
    return [{x:x-w,y:y-h},{x:x+w,y:y-h},{x:x+w,y:y+h},{x:x-w,y:y+h}];
  };
  const slots=existing.map(({x,y,label})=>rectangle(x,y,label));
  const free=shape=>slots.every(other=>!overlaps(other,shape));
  const labels=[];
  const overflow=[];
  for (const seam of seams) {
    const {at,container,label}=seam;
    const shape=rectangle(at.x,at.y,label);
    const direction=Math.sign(cross(container[0],container[1],container[2]));
    const fits=shape.every(p=>container.every((a,i)=>direction*cross(a,container[(i+1)%container.length],p)>-.001));
    if (fits && free(shape)) {
      labels.push({label,...at,leader:null});
      slots.push(shape);
    } else overflow.push(seam);
  }
  for (const {anchor,out,label} of overflow) {
    let choice;
    // Prefer blank paper; on dense sculpture nets fall back to a nearby
    // facet, still tied to its seam by a leader line.
    for (const blank of [true,false]) {
      for (const radius of blank?[3,4.5,6,9,13,18,24]:[3,4.5,6,8]) {
        for (const angle of [0,.45,-.45,.88,-.88,1.42,-1.42,2.1,-2.1,Math.PI]) {
          const a=out+angle;
          const point={x:anchor.x+Math.cos(a)*radius,y:anchor.y+Math.sin(a)*radius};
          const shape=rectangle(point.x,point.y,label);
          if (free(shape) && (!blank || occupied.every(poly=>!overlaps(poly,shape)))) {
            choice={point,shape};
            break;
          }
        }
        if (choice) break;
      }
      if (choice) break;
    }
    if (!choice) throw new Error('Could not place all readable seam labels.');
    const {point,shape}=choice;
    const dx=point.x-anchor.x, dy=point.y-anchor.y;
    const pad=Math.min(1,Math.max(Math.abs(dx)/(label.length*.57+.35),Math.abs(dy)/1.25)**-1);
    labels.push({label,...point,leader:line(anchor,{x:point.x-dx*pad,y:point.y-dy*pad})});
    slots.push(shape);
  }
  return {labels,slots};
}

/** @param {ReturnType<typeof createSolid>} solid */
function layoutNet(solid) {
  const flat = foldMatrices(solid,0);
  const netFaces = solid.planes.map((plane,i) => ({
    color:plane.color,name:plane.name,
    points:plane.points.map(p=>flatten(p.clone().applyMatrix4(flat[i]))),
    marks:plane.marks.map(mark=>({color:mark.color,points:mark.points.map(p=>flatten(p.clone().applyMatrix4(flat[i])))})),
    joints:(plane.joints ?? []).filter(j=>j.receiver).map(j=>j.polygon.map(p=>flatten(plane.center.clone()
      .addScaledVector(plane.u,p.x).addScaledVector(plane.up,p.y).applyMatrix4(flat[i])))),
    labels:(plane.joints ?? []).map(j=>({label:j.label,...flatten(j.point.clone().applyMatrix4(flat[i]))}))
  }));
  const occupied = netFaces.map(f=>f.points);
  for (let i=0;i<occupied.length;i++) {
    for (const polygon of occupied.slice(0,i)) {
      if (overlaps(occupied[i],polygon)) throw new Error(`Overlapping pattern for ${solid.part.name}.`);
    }
  }
  /** @type {number[][]} */ const cut = [];
  /** @type {number[][]} */ const fold = [];
  /** @type {Point[][]} */ const tabs = [];
  /** @type {{face:number,points:Vector3[],pivot:Vector3,axis:Vector3,angle:number,receiving?:number,receivingPart?:number}[]} */ const tabHinges = [];
  const seams = [];
  let seam = 0;
  for (const pair of solid.edges.values()) {
    const [a,b] = pair;
    const points = e => [netFaces[e.i].points[e.j],netFaces[e.i].points[e.next]];
    if (solid.hinges[a.i]?.parent===b.i || solid.hinges[b.i]?.parent===a.i) {
      fold.push(line(...points(a)));
      continue;
    }
    const label = `${solid.id}.${++seam}`;
    let tab;
    let tabLabel, tabShape;
    for (const depthFactor of [.22,.14,.09]) {
      for (const e of pair) {
        const [p,q] = points(e);
        const dx=q.x-p.x, dy=q.y-p.y, length=Math.hypot(dx,dy);
        const inside = netFaces[e.i].points[(e.j+2)%4];
        const side = Math.sign(cross(p,q,inside));
        const depth = Math.min(7,length*depthFactor), inset = Math.min(.23,depth/length);
        const x = dy/length*side*depth, y = -dx/length*side*depth;
        const shape = [p,{x:p.x+dx*inset+x,y:p.y+dy*inset+y},{x:q.x-dx*inset+x,y:q.y-dy*inset+y},q];
        if (occupied.some(poly=>overlaps(poly,shape))) continue;
        tab = e;
        tabShape = shape;
        if (depth>=1.8 && length>=7) {
          tabLabel={x:(p.x+q.x+x)/2,y:(p.y+q.y+y)/2};
        }
        occupied.push(shape);
        tabs.push(shape);
        const panel=solid.planes[e.i], other=solid.planes[pair.find(item=>item!==e).i];
        const inverse=flat[e.i].clone().invert();
        const pivot=panel.points[e.j];
        const axis=panel.points[e.next].clone().sub(pivot).normalize();
        const angle=Math.atan2(axis.dot(panel.n.clone().cross(other.n)),panel.n.dot(other.n));
        tabHinges.push({face:e.i,points:shape.map(({x,y})=>v(x,0,y).applyMatrix4(inverse)),pivot,axis,angle});
        for (let j=0;j<3;j++) cut.push(line(shape[j],shape[j+1]));
        fold.push(line(p,q));
        break;
      }
      if (tab) break;
    }
    if (!tab) throw new Error(`Could not place all glue tabs for ${solid.part.name}.`);
    for (const e of pair) {
      const [p,q]=points(e);
      if (e!==tab) cut.push(line(p,q));
      const center=netFaces[e.i].points.reduce((acc,f)=>({x:acc.x+f.x/4,y:acc.y+f.y/4}),{x:0,y:0});
      const x=(p.x+q.x)/2, y=(p.y+q.y)/2;
      const k=Math.min(.46,3/Math.hypot(center.x-x,center.y-y));
      const useTab=e===tab&&tabLabel;
      const out=Math.atan2(y-center.y,x-center.x);
      seams.push({label,at:useTab?tabLabel:{x:x+(center.x-x)*k,y:y+(center.y-y)*k},anchor:{x,y},
        container:useTab?tabShape:netFaces[e.i].points,out});
    }
  }
  /** @type {{labels:{label:string,x:number,y:number,leader:number[]|null}[],slots:Point[][]}} */
  const {labels,slots}=placeSeamLabels(seams,occupied,netFaces.flatMap(face=>face.labels));
  const points = [...occupied,...slots].flat();
  const bounds = {x:Math.min(...points.map(p=>p.x)),y:Math.min(...points.map(p=>p.y)),
    right:Math.max(...points.map(p=>p.x)),bottom:Math.max(...points.map(p=>p.y))};
  return {faces:netFaces,tabs,tabHinges,cut,fold,labels,bounds};
}

/** @param {Part} spec @param {number} id */
function createSolid(spec,id) {
  return {...solids(spec),id,world:new Matrix4()};
}

function assertAssemblyClear(solids) {
  const volumes=solids.map(solid=>({
    solid,
    points:solid.planes.flatMap(plane=>plane.points.map(p=>p.clone().applyMatrix4(solid.world))),
    normals:solid.planes.map(plane=>plane.n.clone().transformDirection(solid.world)),
    edges:[...solid.edges.values()].map(([{i,j,next}])=>solid.planes[i].points[next].clone()
      .sub(solid.planes[i].points[j]).transformDirection(solid.world)),
  }));
  for (const [i,a] of volumes.entries()) for (const b of volumes.slice(0,i)) {
    // For two convex pieces, the face normals and cross products of their
    // edges are all potential separating axes. Permit face and edge contact.
    const axes=[...a.normals,...b.normals,...a.edges.flatMap(e=>b.edges.map(f=>e.clone().cross(f)))];
    const intersect=axes.filter(n=>n.lengthSq()>1e-10).every(n=>{
      n.normalize();
      const x=a.points.map(p=>p.dot(n)), y=b.points.map(p=>p.dot(n));
      return Math.min(Math.max(...x),Math.max(...y))-Math.max(Math.min(...x),Math.min(...y))>.035;
    });
    if (intersect) throw new Error(`${a.solid.part.name} intersects ${b.solid.part.name}.`);
  }
}

export function buildKit(input) {
  const plan = validatePlan(input);
  const parts='figure' in plan ? buildFigureParts(plan,foldMatrices,placeSeamLabels) :
    ('shell' in plan || 'sculpture' in plan) ? buildShellParts(plan,foldMatrices,placeSeamLabels) : buildLegacyParts(plan);
  if ('sculpture' in plan) colorSculpture(parts,plan.sculpture.marks);
  return measureKit(plan,parts);
}

/** @param {Plan} plan */
function buildLegacyParts(plan) {
  const solids=plan.parts.map((spec,i)=>createSolid(spec,i+1));
  for (const solid of solids) {
    const mount=solid.part.mount;
    if (mount) mountPart(solid,solids[mount.part-1]);
  }
  assertAssemblyClear(solids);
  return solids.map(solid=>({...solid,net:layoutNet(solid)}));
}

/** @param {ReturnType<typeof validatePlan>} plan @param {ReturnType<typeof buildLegacyParts>} parts */
function measureKit(plan,parts) {
  const points=parts.flatMap(s=>s.planes.flatMap(f=>f.points.map(p=>p.clone().applyMatrix4(s.world))));
  const min=v(...['x','y','z'].map(k=>Math.min(...points.map(p=>p[k]))));
  const max=v(...['x','y','z'].map(k=>Math.max(...points.map(p=>p[k]))));
  const size=max.clone().sub(min);
  return {plan,parts,min,max,size,center:min.clone().addScaledVector(size,.5)};
}
