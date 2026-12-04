import { Matrix4, Quaternion, ShapeUtils, Vector2, Vector3 } from 'three';
import { sculptureTopology } from './sculpture.mjs';

const eps=1e-7;
const cross=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
const twiceArea=p=>p.reduce((s,a,i)=>s+cross(p[0],a,p[(i+1)%p.length]),0);
const area=p=>Math.abs(twiceArea(p))/2;
const line=(a,b)=>[a.x,a.y,b.x,b.y];
const hex=s=>typeof s==='string' && /^#[0-9a-f]{6}$/i.test(s);
const pair=p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite);
const vector=([x,y])=>new Vector2(x,y);
const on=(a,b,p)=>Math.abs(cross(a,b,p))<=eps && (p.x-a.x)*(p.x-b.x)+(p.y-a.y)*(p.y-b.y)<=eps;
function intersects(a,b,c,d) {
  return on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b)||
    (cross(a,b,c)*cross(a,b,d)<0 && cross(c,d,a)*cross(c,d,b)<0);
}
export function validateShell(s) {
  if (!s || !hex(s.color) || !Number.isFinite(s.depth) || s.depth<=0 || !Array.isArray(s.outline) ||
      s.outline.length<3 || s.outline.length>64 || !s.outline.every(pair)) {
    throw new Error('A shell needs 3–64 outline vertices, positive depth and a hex color.');
  }
  const p=s.outline.map(vector), n=p.length;
  for (let i=0;i<n;i++) {
    const a=p[i], b=p[(i+1)%n], c=p[(i+2)%n];
    if (a.distanceTo(b)<eps || on(a,b,c)||on(b,c,a)) throw new Error('Degenerate or retraced shell edge.');
    for (let j=i+2;j<n;j++) {
      if (i===0 && j===n-1) continue;
      if (intersects(a,b,p[j],p[(j+1)%n])) throw new Error('Self-intersecting shell outline.');
    }
  }
  if (area(p)<eps) throw new Error('Degenerate shell outline.');
  const marks=s.marks??[];
  if (!Array.isArray(marks)||marks.length>64||marks.some(m=>!m||!hex(m.color)||!['oval','rect','diamond'].includes(m.shape)||
    !pair(m.at)||!pair(m.size)||m.at.some(t=>t<0||t>1)||m.size.some(t=>t<=0||t>1))) throw new Error('Invalid shell marks.');
  const artwork=s.artwork;
  if (artwork!==undefined && (typeof artwork!=='string' || artwork.length>340000 ||
      !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(artwork))) throw new Error('Invalid shell photo artwork.');
  return {outline:p.map(v=>v.toArray()),depth:s.depth,color:s.color,marks,...(artwork?{artwork}:{})};
}

// Convex clipping lets us test containment against the whole concave receiver,
// not just the corners of a tab. Reuse it to clip artwork to the silhouette.
function clip(subject,tile) {
  let poly=subject;
  const sign=Math.sign(twiceArea(tile));
  tile.forEach((a,i)=>{
    const b=tile[(i+1)%tile.length], result=[];
    poly.forEach((p,j)=>{
      const q=poly[(j+1)%poly.length], x=sign*cross(a,b,p), y=sign*cross(a,b,q);
      if (x>=0) result.push(p);
      if ((x<0)!==(y<0)) result.push(p.clone().lerp(q,x/(x-y)));
    });
    poly=result;
  });
  return poly;
}
function piecesInside(poly,tiles) { return tiles.map(t=>clip(poly,t)).filter(p=>area(p)>eps); }
function covers(poly,pieces) {
  return Math.abs(area(poly)-pieces.reduce((a,p)=>a+area(p),0))<=1e-8*Math.max(1,area(poly));
}
function topology(shell) {
  let xy=shell.outline.map(vector);
  xy=xy.filter((p,i)=>Math.abs(cross(xy[(i+xy.length-1)%xy.length],p,xy[(i+1)%xy.length]))>eps);
  if (twiceArea(xy)<0) xy.reverse();
  const n=xy.length, xs=xy.map(p=>p.x), ys=xy.map(p=>p.y);
  const loX=Math.min(...xs), loY=Math.min(...ys), w=Math.max(...xs)-loX, h=Math.max(...ys)-loY;
  xy.forEach(p=>p.sub(new Vector2(loX+w/2,loY)));
  const triangles=ShapeUtils.triangulateShape(xy,[]);
  if (triangles.length!==n-2) throw new Error('Cannot triangulate shell outline.');
  const points=xy.map(({x,y})=>new Vector3(x,y,shell.depth/2));
  points.push(...xy.map(({x,y})=>new Vector3(x,y,-shell.depth/2)));
  const front=xy.map((_,i)=>i), back=front.map(i=>i+n).reverse();
  const rings=[front,back,...front.map(i=>[(i+1)%n,i,i+n,(i+1)%n+n])];
  const edges=new Map();
  const planes=rings.map((ring,i)=>{
    const pts=ring.map(k=>points[k]), u=pts[1].clone().sub(pts[0]).normalize();
    const normal=i<2?new Vector3(0,0,1-2*i):u.clone().cross(pts[2].clone().sub(pts[0])).normalize();
    ring.forEach((a,j)=>{
      const next=(j+1)%ring.length,b=ring[next],key=`${Math.min(a,b)}:${Math.max(a,b)}`;
      if (!edges.has(key)) edges.set(key,[]);
      edges.get(key).push({i,j,next});
    });
    return {i,name:i===0?'front':i===1?'back':`rim ${i-1}`,n:normal,u,up:normal.clone().cross(u),
      points:pts,center:pts.reduce((s,p)=>s.add(p),new Vector3()).divideScalar(pts.length),color:shell.color,marks:[]};
  });
  const tiles=triangles.map(t=>t.map(j=>xy[j]));
  for (const mark of shell.marks) {
    const count=mark.shape==='oval'?24:4;
    const poly=Array.from({length:count},(_,i)=>{
      const [a,b]=mark.shape==='rect'?[[-1,-1],[1,-1],[1,1],[-1,1]][i]:[Math.cos(2*Math.PI*i/count),Math.sin(2*Math.PI*i/count)];
      return new Vector2((mark.at[0]-.5+a*mark.size[0]/2)*w,(mark.at[1]+b*mark.size[1]/2)*h);
    });
    const pieces=piecesInside(poly,tiles);
    for (const piece of covers(poly,pieces)?[poly]:pieces) planes[0].marks.push({color:mark.color,points:piece.map(p=>new Vector3(p.x,p.y,shell.depth/2))});
  }
  const tileIds=[triangles,triangles.map(t=>t.map(j=>n-1-j)),...front.map(()=>[[0,1,2,3]])];
  return {planes,edges,tileIds,n,size:[w,h,shell.depth]};
}
function hinge(panel,e,other) {
  const pivot=panel.points[e.j], axis=panel.points[e.next].clone().sub(pivot).normalize();
  return {pivot,axis,angle:Math.atan2(axis.dot(panel.n.clone().cross(other.n)),panel.n.dot(other.n))};
}
function box(p) {
  const x=p.map(q=>q.x),y=p.map(q=>q.y);
  return {x:Math.min(...x),y:Math.min(...y),right:Math.max(...x),bottom:Math.max(...y)};
}
function tile(points) { return {points,b:box(points)}; }
// slack is a penetration depth in mm that still counts as touching.
function overlap({points:a,b:u},{points:b,b:v},slack=0) {
  const m=eps+slack;
  if (u.right<=v.x+m||v.right<=u.x+m||u.bottom<=v.y+m||v.bottom<=u.y+m) return false;
  return [[a,b],[b,a]].every(([p,q])=>{
    const sign=Math.sign(twiceArea(p));
    return p.every((a,i)=>{
      const b=p[(i+1)%p.length], length=Math.hypot(b.x-a.x,b.y-a.y);
      return q.some(x=>sign*cross(a,b,x)>eps+slack*length);
    });
  });
}

// Each forest is a parent-first list per piece. All candidates share exactly
// the same closed prism; only the kept hinges change.
function* forests(model,foldMatrices) {
  const {n,planes}=model;
  const ids=Array.from({length:n},(_,i)=>i);
  const byLength=ids.slice().sort((a,b)=>length(b)-length(a));
  function length(i) { return planes[i+2].points[0].distanceTo(planes[i+2].points[1]); }
  const wall=i=>2+(i+n)%n;
  for (const run of new Set([1,2,3,n])) for (const start of byLength.slice(0,12)) {
    const group=[[0,-1]];
    for (let j=0;j<n;j++) group.push([wall(start+j),j%run===0?0:wall(start+j-1)]);
    group.push([1,wall(start)]);
    yield [group];
  }
  // Bridge the two caps first. At each re-entrant corner try the opposite
  // cap, or extend an adjacent strip when neither cap has room for a petal.
  for (const start of byLength.slice(0,5)) for (const dir of [1,-1]) {
    const group=[[0,-1],[wall(start),0],[1,wall(start)]];
    if (!prepareGroup(model,group,1,'',[],foldMatrices)) continue;
    for (let j=1;j<n;j++) {
      const i=start+j*dir, cap=j%2;
      const parent=[cap,1-cap,wall(i-dir)].find(p=>
        prepareGroup(model,[...group,[wall(i),p]],1,'',[],foldMatrices));
      if (parent===undefined) break;
      group.push([wall(i),parent]);
    }
    if (group.length===n+2) yield [group];
  }
  // Balanced rim strips attached to opposing caps, or independent caps if
  // neither silhouette has a suitable supporting edge.
  for (const start of byLength.slice(0,8)) {
    const groups=[[[0,-1]],[[1,-1]]], half=Math.ceil(n/2);
    for (let j=0;j<n;j++) {
      const g=Number(j>=half);
      groups[g].push([wall(start+j),j===0||j===half?g:wall(start+j-1)]);
    }
    yield groups;
  }
  for (const count of [1,2]) {
    const groups=[[[0,-1]],[[1,-1]]];
    const step=Math.ceil(n/count);
    for (let j=0;j<n;j+=step) groups.push(ids.slice(j,j+step).map(i=>[wall(i),i===j?-1:wall(i-1)]));
    yield groups;
  }
}

// Grow only through real shared edges. Each frontier edge is tried at most
// once per group: adding more paper cannot clear an existing intersection.
function* meshForests(model,foldMatrices) {
  const {planes,edges}=model, n=planes.length, adjacent=planes.map(()=>[]);
  for (const pair of edges.values()) {
    if (pair.length!==2) throw new Error('Sculpture needs a closed mesh.');
    const [a,b]=pair, length=edgeLength(model,pair);
    for (const [from,to] of [[a.i,b.i],[b.i,a.i]]) adjacent[from].push({from,to,length});
  }
  const connected=new Set([0]);
  for (const i of connected) for (const {to} of adjacent[i]) connected.add(to);
  if (connected.size!==n) throw new Error('Sculpture needs one connected mesh.');

  // A sculpture is two height-field skins joined at the silhouette. Each skin
  // unfolds best from its centre outward, so try per-skin pieces first.
  const grow=(order,allowed,limit,sortFrontier,probe)=>{
    const remaining=new Set(order.filter(i=>allowed(i))), forest=[];
    for (const root of order) {
      if (!remaining.delete(root)) continue;
      const group=[[root,-1]], frontier=[];
      const expand=i=>{ for (const edge of adjacent[i]) if (remaining.has(edge.to)) frontier.push(edge); };
      expand(root);
      while (frontier.length && group.length<limit) {
        sortFrontier(frontier);
        const {from,to}=frontier.shift();
        if (!remaining.has(to)) continue;
        group.push([to,from]);
        const locations=[];
        const okay=prepareGroup(model,group,1,'',locations,foldMatrices);
        const slit=okay && probe && !reserveInternalSeams(model,locations);
        if (!okay || slit) { group.pop(); continue; }
        remaining.delete(to);
        expand(to);
      }
      forest.push(group);
    }
    return forest;
  };
  // Spanning-tree unfolding: choose every hinge of a skin first, then lay the
  // tree out. A branch that collides leaves as its own petal, carrying its
  // sub-branches with it, so no facet is stranded inside a closed hole.
  const tree=(order,allowed,sortFrontier,probe)=>{
    const inside=new Set(order.filter(i=>allowed(i))), children=new Map(), roots=[];
    const seen=new Set();
    for (const root of order) {
      if (!inside.has(root) || seen.has(root)) continue;
      seen.add(root); roots.push(root);
      const frontier=adjacent[root].filter(e=>inside.has(e.to));
      while (frontier.length) {
        sortFrontier(frontier);
        const {from,to}=frontier.shift();
        if (seen.has(to)) continue;
        seen.add(to);
        if (!children.has(from)) children.set(from,[]);
        children.get(from).push(to);
        for (const e of adjacent[to]) if (inside.has(e.to) && !seen.has(e.to)) frontier.push(e);
      }
    }
    const forest=[], pending=roots.slice();
    while (pending.length) {
      const root=pending.shift(), group=[[root,-1]], queue=[root];
      while (queue.length) {
        const face=queue.shift();
        for (const child of children.get(face)??[]) {
          group.push([child,face]);
          const locations=[];
          if (prepareGroup(model,group,1,'',locations,foldMatrices) && (!probe || reserveInternalSeams(model,locations))) queue.push(child);
          else { group.pop(); pending.push(child); }
        }
      }
      forest.push(group);
    }
    return forest;
  };
  // Re-home scraps: a facet that could not join its own skin often fits on a
  // neighbouring piece, including across the silhouette fold.
  const absorb=(forest,probe)=>{
    const big=forest.filter(g=>g.length>=8), small=forest.filter(g=>g.length<8);
    let pending=small.flatMap(g=>g.map(([f])=>f));
    for (let changed=true;changed&&pending.length;) {
      changed=false;
      for (const face of pending.slice()) {
        attach: for (const group of big.slice().sort((a,b)=>a.length-b.length)) {
          const members=new Set(group.map(([f])=>f));
          for (const edge of adjacent[face].filter(e=>members.has(e.to))) {
            group.push([face,edge.to]);
            const locations=[];
            if (prepareGroup(model,group,1,'',locations,foldMatrices) && (!probe || reserveInternalSeams(model,locations))) {
              pending=pending.filter(f=>f!==face); changed=true; break attach;
            }
            group.pop();
          }
        }
      }
    }
    if (!pending.length) return big;
    const rest=new Set(pending);
    return [...big,...grow(pending,i=>rest.has(i),n,f=>f.sort((a,b)=>b.length-a.length),probe)];
  };
  const skins=planes.some(p=>p.name?.startsWith('back'));
  if (skins) {
    const front=i=>planes[i].name.startsWith('front');
    const center=planes.reduce((c,p)=>c.add(p.center),new Vector3()).divideScalar(n);
    // Roots nearest the middle of each skin, flattest first.
    const order=planes.map(p=>p.i).sort((a,b)=>
      Math.hypot(planes[a].center.x-center.x,planes[a].center.y-center.y)-Math.abs(planes[a].n.z)*25-
      (Math.hypot(planes[b].center.x-center.x,planes[b].center.y-center.y)-Math.abs(planes[b].n.z)*25));
    const near=(f)=>f.sort((a,b)=>Math.hypot(planes[a.to].center.x-center.x,planes[a.to].center.y-center.y)-
      Math.hypot(planes[b.to].center.x-center.x,planes[b.to].center.y-center.y));
    const longest=f=>f.sort((a,b)=>b.length-a.length);
    // Fold across the flattest hinges first and leave creases (the base of a
    // nose or paw) as seams, the way a paper designer would cut them.
    const bend=e=>1-planes[e.from].n.dot(planes[e.to].n);
    const flattest=f=>f.sort((a,b)=>bend(a)-bend(b)||b.length-a.length);
    const strategies=[flattest,near,longest];
    // Also start from the top and bottom of each skin: which saddles end up
    // as scraps depends on where the unfolding begins.
    const height=planes.map(p=>p.center.y);
    const orders=[order,order.slice().sort((a,b)=>height[b]-height[a]),order.slice().sort((a,b)=>height[a]-height[b])];
    const cost=f=>f.filter(g=>g.length>2).length+f.length*.25;
    const best=(allowed,probe)=>orders.flatMap(o=>strategies.flatMap(sort=>[
      absorb(grow(o,allowed,n,sort,probe),probe),absorb(tree(o,allowed,sort,probe),probe)]))
      .sort((a,b)=>cost(a)-cost(b))[0];
    for (const probe of [true,false]) yield absorb([...best(front,probe),...best(i=>!front(i),probe)],probe);
    for (const sortFrontier of strategies) for (const probe of [true,false]) {
      const forest=[...grow(order,front,n,sortFrontier,probe),...grow(order,i=>!front(i),n,sortFrontier,probe)];
      yield absorb(forest,probe);
    }
  }
  const limits=[n,n,n,n,Math.ceil(n/2),24,16,12,8,6,4];
  for (const [attempt,limit] of limits.entries()) {
    const remaining=new Set(planes.map(p=>p.i)), forest=[];
    const start=Math.floor(n*(attempt%4)/4);
    for (let k=0;k<n;k++) {
      const root=(start+k)%n;
      if (!remaining.delete(root)) continue;
      const group=[[root,-1]], frontier=[];
      function expand(i) {
        for (const edge of adjacent[i]) if (remaining.has(edge.to)) frontier.push(edge);
      }
      expand(root);
      while (frontier.length && group.length<limit) {
        // Alternate shortest-edge (avoid tiny tabs) and breadth-first growth.
        if (attempt%2===0) frontier.sort((a,b)=>a.length-b.length);
        const {from,to}=frontier.shift();
        if (!remaining.has(to)) continue;
        group.push([to,from]);
        const locations=[];
        if (!prepareGroup(model,group,1,'',locations,foldMatrices) ||
            (attempt>0 && !reserveInternalSeams(model,locations))) { group.pop(); continue; }
        remaining.delete(to);
        expand(to);
      }
      forest.push(group);
    }
    yield forest;
  }
}

// Cut one existing hinge near a blocked seam (or crowded label cluster).
// The two resulting trees retain their exact folded positions in the mesh.
function splitTree(forest,groupIndex,target) {
  const group=forest[groupIndex];
  const sizes=new Map();
  for (let i=group.length-1;i>=0;i--) {
    const [face,parent]=group[i];
    sizes.set(face,(sizes.get(face)??0)+1);
    sizes.set(parent,(sizes.get(parent)??0)+sizes.get(face));
  }
  const candidates=group.slice(1), balance=([f])=>Math.min(sizes.get(f),group.length-sizes.get(f));
  const near=candidates.filter(([f,p])=>f===target||p===target);
  // Next to a blocked seam, free the smallest branch (a petal); elsewhere,
  // split the tree evenly.
  const [cut]=near.length ? near.sort((a,b)=>balance(a)-balance(b))[0] : candidates.sort((a,b)=>balance(b)-balance(a))[0];
  const branch=new Set(), left=[], right=[];
  for (const [face,parent] of group) {
    if (face===cut||branch.has(parent)) {
      branch.add(face); right.push([face,face===cut?-1:parent]);
    } else left.push([face,parent]);
  }
  return [...forest.slice(0,groupIndex),left,right,...forest.slice(groupIndex+1)];
}

const project=p=>new Vector2(p.x,p.z);
function prepareGroup(model,group,id,name,locations,foldMatrices) {
  const local=new Map(group.map(([g],i)=>[g,i]));
  const planes=group.map(([g],i)=>({...model.planes[g],i}));
  const edges=new Map();
  const hinges=planes.map(()=>null);
  for (const [key,pair] of model.edges) {
    const entries=pair.filter(e=>local.has(e.i)).map(e=>({...e,i:local.get(e.i)}));
    if (entries.length) edges.set(key,entries);
    if (entries.length===2) for (const [i,e] of entries.entries()) {
      const other=entries[1-i];
      if (group[e.i][1]===group[other.i][0]) hinges[e.i]={parent:other.i,...hinge(planes[e.i],e,planes[other.i])};
    }
  }
  const rotation=new Quaternion().setFromUnitVectors(planes[0].n,new Vector3(0,1,0));
  const rootFlat={rotation,height:planes[0].points[0].clone().applyQuaternion(rotation).y};
  const part={name,size:model.size,color:planes[0].color,mount:null,marks:[],colors:{},taper:[1,1],shift:[0,0]};
  const solid={id,planes,edges,hinges,order:planes.map(p=>p.i),rootFlat,world:new Matrix4(),part};
  const flat=foldMatrices(solid,0), occupied=[], seams=[];
  const net={faces:[],cut:[],fold:[],tabs:[],tabHinges:[],labels:[],bounds:null};
  for (const [i,[g,parent]] of group.entries()) {
    const plane=planes[i], flatten=p=>project(p.clone().applyMatrix4(flat[i]));
    const points=plane.points.map(flatten),tiles=model.tileIds[g].map(ids=>ids.map(j=>points[j]));
    const cells=tiles.map(tile);
    if (cells.some(t=>occupied.some(q=>overlap(t,q,model.slack??0)))) return null;
    occupied.push(...cells);
    net.faces.push({name:plane.name,color:plane.color,points,marks:plane.marks.map(m=>({color:m.color,points:m.points.map(flatten)})),labels:[],joints:[]});
    locations[g]={id,i,parent,plane,flat:flat[i],inverse:flat[i].clone().invert(),points,tiles,occupied,glued:[],net,seams};
  }
  return {solid:{...solid,net},occupied,seams};
}
function side(e,locations) {
  const f=locations[e.i],p=f.points[e.j],q=f.points[e.next],delta=q.clone().sub(p),length=delta.length();
  // All root normals face +Y on the XZ pattern; winding is clockwise there.
  const outward=new Vector2(-delta.y,delta.x).divideScalar(length);
  return {...f,e,p,q,outward,length,anchor:p.clone().lerp(q,.5)};
}
function placeTab(a,b,factor,trim,label) {
  const depth=Math.min(6,a.length*.23)*factor;
  if (depth<.65 || a.length*(1-2*trim)<1.4) return false;
  const inset=Math.min(.18,depth/a.length);
  const at=t=>a.p.clone().lerp(a.q,t);
  const shape=[at(trim),at(trim+inset).addScaledVector(a.outward,depth),at(1-trim-inset).addScaledVector(a.outward,depth),at(1-trim)];
  const cell=tile(shape);
  if (a.occupied.some(t=>overlap(cell,t))) return false;
  const joint=hinge(a.plane,a.e,b.plane), {pivot,axis,angle}=joint;
  const points=shape.map(({x,y})=>new Vector3(x,0,y).applyMatrix4(a.inverse));
  const glued=points.map(p=>project(p.clone().sub(pivot).applyAxisAngle(axis,angle).add(pivot).applyMatrix4(b.flat)));
  const footprint=tile(glued);
  if (!covers(glued,piecesInside(glued,b.tiles))||b.glued.some(t=>overlap(t,footprint))) return false;
  b.glued.push(footprint);
  a.occupied.push(cell);
  a.net.tabs.push(shape);
  a.net.tabHinges.push({face:a.i,receiving:b.i,receivingPart:b.id,points,...joint});
  a.net.fold.push(line(shape[0],shape[3]));
  for (let j=0;j<3;j++) a.net.cut.push(line(shape[j],shape[j+1]));
  if (trim) a.net.cut.push(line(a.p,shape[0]),line(shape[3],a.q));
  b.net.cut.push(line(b.p,b.q));
  for (const s of [a,b]) {
    const owner=s===a;
    const container=owner?shape:s.tiles.find(t=>t.includes(s.p)&&t.includes(s.q));
    const at=s.anchor.clone().addScaledVector(s.outward,owner?depth/2:-2);
    s.seams.push({label,container,at,anchor:s.anchor,out:Math.atan2(s.outward.y,s.outward.x)});
  }
  return true;
}
function edgeLength(model,[{i,j,next}]) {
  return model.planes[i].points[j].distanceTo(model.planes[i].points[next]);
}
function fitTab(a,b,label,clearance) {
  const factors=clearance?[.65,.35,.18,1]:[1,.65,.35,.18];
  const trims=clearance?[.2,.3,0]:[0,.12,.25];
  return factors.some(f=>trims.some(t=>placeTab(a,b,f,t,label)||placeTab(b,a,f,t,label)));
}
// Where the skin is nearly flat, both copies of an internal cut land on the
// same line of the pattern: the paper is simply continuous there, so leave it
// uncut and fold it like a hinge instead of cutting a slit with no tab room.
const SEAM_TOLERANCE=.5;
function continuous(a,b) {
  return a.id===b.id && a.p.distanceTo(b.q)<=SEAM_TOLERANCE && a.q.distanceTo(b.p)<=SEAM_TOLERANCE;
}
function reserveInternalSeams(model,locations) {
  // A non-overlapping cluster can still have a slit too tight to glue. Probe
  // its internal cuts on the scratch layout, before committing this hinge.
  for (const pair of model.seamOrder) {
    const [p,q]=pair;
    if (!locations[p.i]||!locations[q.i]||locations[p.i].parent===q.i||locations[q.i].parent===p.i) continue;
    const a=side(p,locations), b=side(q,locations);
    if (!continuous(a,b) && !fitTab(a,b,'',true)) return false;
  }
  return true;
}
function layout(plan,model,forest,foldMatrices,placeLabels,cornerClearance,failure) {
  const locations=[],groups=[];
  for (const [i,group] of forest.entries()) {
    const name=forest.length===1?plan.title:plan.pieceName?`${plan.pieceName} ${i+1}`:`${plan.sculpture?'Piece':'Shell'} ${i+1}`;
    const result=prepareGroup(model,group,i+1,name,locations,foldMatrices);
    if (!result) return null;
    groups.push(result);
  }
  let serial=0;
  // Reserve the scarce end-of-strip closure first. Prefer rim-owned cap
  // tabs: their uncut bases are straight, even around a concave silhouette.
  const pairs=model.seamOrder ?? [...model.edges.values()]
    .sort((p,q)=>Number(q.every(e=>e.i>=2))-Number(p.every(e=>e.i>=2)))
    .map(pair=>pair.slice().sort((a,b)=>b.i-a.i));
  for (const pair of pairs) {
    const [a,b]=pair.map(e=>side(e,locations));
    if ((a.parent===b.e.i||b.parent===a.e.i) && a.id===b.id || continuous(a,b)) {
      a.net.fold.push(line(a.p,a.q));
      continue;
    }
    const label=(plan.labelPrefix??'')+String(++serial);
    // On detached caps, leave clearance for the next seam on both sides of
    // a pointed tip. A greedy full-width tab can starve the final rim edge.
    if (!fitTab(a,b,label,cornerClearance)) {
      if (failure) failure.push([a.id-1,a.e.i],[b.id-1,b.e.i]);
      return null;
    }
  }
  for (const {solid,occupied,seams} of groups) {
    const polygons=occupied.map(t=>t.points);
    let result;
    try { result=placeLabels(seams,polygons,[]); }
    catch (e) {
      if (e.message!=='Could not place all readable seam labels.') throw e;
      if (failure) failure.push([solid.id-1,-1]);
      return null;
    }
    solid.net.labels=result.labels;
    solid.net.bounds=box([...polygons,...result.slots].flat());
  }
  return groups.map(g=>g.solid);
}
const printScale=parts=>Math.min(1,...parts.flatMap(({net:{bounds:b}})=>[186/(b.right-b.x),208/(b.bottom-b.y)]));

function buildMeshParts(plan,foldMatrices,placeLabels) {
  return unfoldMesh(sculptureTopology(plan.sculpture),plan,foldMatrices,placeLabels);
}

/** Unfold any closed mesh of convex facets into as few fitting pieces as possible.
 * plan.title names a single piece; plan.pieceName and plan.labelPrefix are optional. */
export function unfoldMesh(model,plan,foldMatrices,placeLabels) {
  // Mesh facets are convex; unlike a legacy concave cap, each is one tile.
  model.tileIds=model.planes.map(p=>[p.points.map((_,i)=>i)]);
  // Nearly flat saddles overlap by a hair once unfolded; paper absorbs that.
  model.slack=SEAM_TOLERANCE;
  model.seamOrder=[...model.edges.values()].map(pair=>pair.slice().sort((a,b)=>b.i-a.i))
    .sort((a,b)=>edgeLength(model,a)-edgeLength(model,b));
  let best=null, quality=0;
  for (let forest of meshForests(model,foldMatrices)) {
    for (let repair=0;repair<=14;repair++) {
      // A split can improve scale but can never reduce the piece count.
      if (.82**(forest.length-1)<=quality) break;
      const failure=[];
      const parts=layout(plan,model,forest,foldMatrices,placeLabels,true,failure);
      if (parts) {
        const scale=printScale(parts);
        const score=scale*.82**(parts.length-1);
        if (score>quality) { best=parts; quality=score; }
        if (parts.length===1 && scale>=.85) return best;
        break;
      }
      failure.sort(([a],[b])=>forest[b].length-forest[a].length);
      const blocked=failure.find(([i])=>forest[i].length>1);
      if (!blocked) break;
      forest=splitTree(forest,...blocked);
    }
  }
  if (!best) throw new Error(`Cannot unfold ${plan.title} with fitting tabs and readable seams. Simplify short edges or narrow facets.`);
  return best;
}

export function buildShellParts(plan,foldMatrices,placeLabels) {
  if (plan.sculpture) return buildMeshParts(plan,foldMatrices,placeLabels);
  const model=topology(plan.shell);
  let best=null,quality=-Infinity;
  for (const forest of forests(model,foldMatrices)) {
    const detached=forest.length>=3;
    const parts=layout(plan,model,forest,foldMatrices,placeLabels,detached) ??
      (detached ? layout(plan,model,forest,foldMatrices,placeLabels,false) : null);
    if (!parts) continue;
    const scale=printScale(parts);
    const score=scale*.82**(parts.length-1);
    if (score>quality) { best=parts; quality=score; }
    if (scale>=.85 && parts.length===1) break;
  }
  if (!best) throw new Error('Cannot lay out readable shell seams and fitting tabs. Simplify very short or narrow outline features.');
  return best;
}
