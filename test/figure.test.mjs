import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildKit} from '../src/geometry.mjs';
import {SHAPES} from '../src/figure.mjs';
import {normalizeFigure} from '../src/figure-plan.mjs';
import {paginate} from '../src/print.mjs';

const area=p=>Math.abs(p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a.x*b.y-b.x*a.y;},0))/2;

test('every shape folds from a net whose faces keep their true size',()=>{
  for (const shape of SHAPES) {
    const kit=buildKit({title:shape,figure:{parts:[{name:'Solid',shape,size:[40,50,30],taper:[.7,.7],segments:8,color:'#88aacc'}]}});
    const faces=kit.parts.flatMap(p=>p.planes.map((plane,i)=>({plane,net:p.net.faces[i]})));
    assert.ok(faces.length>=4,shape);
    for (const {plane,net} of faces) {
      const pts=plane.points, u=pts[1].clone().sub(pts[0]).normalize(), v=plane.n.clone().cross(u);
      const flat=pts.map(p=>({x:p.clone().sub(pts[0]).dot(u),y:p.clone().sub(pts[0]).dot(v)}));
      assert.ok(Math.abs(area(flat)-area(net.points))<1e-6*Math.max(1,area(flat)),`${shape} keeps facet area`);
    }
    for (const format of ['a4','letter']) assert.ok(paginate(kit,format).sheets.length>=1);
  }
});

test('a mirrored pair is an exact reflection and both sides get their pieces',()=>{
  const kit=buildKit({title:'Pair',figure:{parts:[
    {name:'Body',shape:'cylinder',size:[50,60,40],color:'#777777'},
    {name:'Arm',shape:'box',size:[12,30,14],color:'#777777',mirror:true,attach:{parent:0,side:'left',at:[0,.5],mode:'flat',spin:-15}},
    {name:'Hand',shape:'box',size:[13,12,15],color:'#222222',mirror:true,attach:{parent:1,side:'end'}},
  ]}});
  const points=name=>kit.parts.filter(p=>p.part.name.startsWith(name)).flatMap(p=>p.planes.flatMap(f=>f.points));
  for (const [left,right] of [['Left arm','Right arm'],['Left hand','Right hand']]) {
    const a=points(left), b=points(right);
    assert.ok(a.length && b.length,`${left} and ${right} exist`);
    for (const p of a) assert.ok(b.some(q=>Math.hypot(p.x+q.x,p.y-q.y,p.z-q.z)<1e-6),`${right} mirrors ${left}`);
  }
  // Hands continue along the hanging arm, below the shoulder.
  const shoulder=Math.max(...points('Left arm').map(p=>p.y)), hand=Math.max(...points('Left hand').map(p=>p.y));
  assert.ok(hand<shoulder,'the hand hangs at the end of the arm');
});

test('decals print on the faces that look at the viewer only',()=>{
  const kit=buildKit({title:'Face',figure:{parts:[{name:'Head',shape:'ball',segments:8,size:[50,50,50],color:'#eeeeee',
    decals:[{shape:'oval',at:[.35,.6],size:[.12,.12],color:'#111111'},{shape:'oval',at:[.65,.6],size:[.12,.12],color:'#111111'}]}]}});
  const planes=kit.parts.flatMap(p=>p.planes);
  const marked=planes.filter(f=>f.marks.length);
  assert.ok(marked.length>=2);
  assert.ok(marked.every(f=>f.n.z>0));
  assert.ok(kit.parts.some(p=>p.net.faces.some(f=>f.marks.length)),'decals reach the printed net');
});

test('a sloppy design is clamped into a buildable figure',()=>{
  const parts=normalizeFigure({parts:[{name:'Body',shape:'blob',size:[500,-3,'x'],color:'red'},
    {name:'Ear',shape:'cone',size:[10,12,10],color:'#aa5544',attach:{parent:9,side:'sideways',droop:400},mirror:true}]});
  assert.equal(parts[0].shape,'box');
  assert.deepEqual(parts[1].attach.parent,0);
  const kit=buildKit({title:'Clamped',figure:{parts}});
  assert.ok(kit.parts.length>=3);
});

test('every part is glued flat to a face of its parent with a real gluing area',()=>{
  const kit=buildKit({title:'Joints',figure:{parts:[
    {name:'Body',shape:'cylinder',segments:8,size:[60,50,50],taper:[.8,.8],color:'#888888'},
    {name:'Head',shape:'ball',size:[56,46,50],color:'#eeeeee',attach:{parent:0,side:'top'}},
    {name:'Nose',shape:'ball',size:[22,14,18],color:'#dd8855',attach:{parent:1,side:'front',at:[0,-.2]}},
    {name:'Arm',shape:'box',size:[14,34,16],color:'#888888',mirror:true,attach:{parent:0,side:'left',at:[0,.5],mode:'flat'}},
  ]}});
  const solids=new Map();
  for (const p of kit.parts) {
    const name=p.part.name.replace(/ \d+$/,'');
    solids.set(name,[...(solids.get(name)??[]),...p.planes]);
  }
  // Each child has a face lying in a face of its parent, overlapping by a gluable area.
  for (const [child,parent] of [['Head','Body'],['Nose','Head'],['Left arm','Body'],['Right arm','Body']]) {
    const touching=solids.get(child).some(a=>solids.get(parent).some(b=>a.n.dot(b.n)<-.999 &&
      Math.abs(a.n.dot(a.points[0])+b.n.dot(b.points[0]))<1e-6));
    assert.ok(touching,`${child} lies flush on ${parent}`);
  }
});

test('a part that would only touch at a point is refused',()=>{
  assert.throws(()=>buildKit({title:'Point',figure:{parts:[
    {name:'Base',shape:'cone',size:[40,40,40],color:'#888888'},
    {name:'Block',shape:'box',size:[40,20,40],color:'#444444',attach:{parent:0,side:'top'}},
  ]}}),/gluing surface/);
});
