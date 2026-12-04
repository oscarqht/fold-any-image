import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ShapeUtils, Vector2, Vector3} from 'three';
import {buildKit,foldMatrices} from '../src/geometry.mjs';
import {illustration,paginate} from '../src/print.mjs';
import {sculptureTopology} from '../src/sculpture.mjs';
import {shellFixtures} from './shell-fixtures.mjs';

const triangulate=polygon=>ShapeUtils.triangulateShape(polygon.map(({x,y})=>new Vector2(x,y)),[])
  .map(indices=>indices.map(i=>polygon[i]));
const interiorsOverlap=(a,b)=>[a,b].every(t=>t.every((p,i)=>{
  const q=t[(i+1)%3], len=Math.hypot(q.x-p.x,q.y-p.y);
  const projection=({x,y})=>((q.x-p.x)*(y-p.y)-(q.y-p.y)*(x-p.x))/len;
  const u=a.map(projection), v=b.map(projection);
  return Math.min(Math.max(...u),Math.max(...v))-Math.max(Math.min(...u),Math.min(...v))>1e-6;
}));

const sculpture={title:'Faceted toy',sculpture:{color:'#786e65',depth:53,
  outline:[[0,0],[32,2],[41,22],[33,38],[36,58],[22,73],[2,72],[-18,57],[-12,34],[-25,10]],
  features:[[5,56,23,-21,'#d59152'],[17,48,31,-12,'#d1774b'],[7,27,19,-22,'#f6e3c5'],[18,14,22,-11]],
  marks:[[-6,55,4,6,'#211b20']]}};
for (const [key,plan] of Object.entries({...shellFixtures,sculpture})) {
  test(`${key} keeps shared folds, paired seams and non-overlapping paper`,()=>{
    const kit=buildKit(plan);
    assert.deepEqual(buildKit(kit.plan).parts.map(p=>p.net.faces),kit.parts.map(p=>p.net.faces));
    if (key==='monkey') assert.equal(kit.parts.length,2);
    if ('sculpture' in plan) {
      const mesh=sculptureTopology(kit.plan.sculpture);
      assert.equal(kit.parts.flatMap(p=>p.planes).length,mesh.planes.length);
      assert.ok(mesh.planes.every(p=>p.points.length===3));
      assert.ok(mesh.planes.some(p=>p.center.z>15)&&mesh.planes.some(p=>p.center.z<-9));
      assert.ok([...mesh.edges.values()].every(pair=>pair.length===2));
      const volume=mesh.planes.reduce((v,{points:[a,b,c]})=>v+a.dot(b.clone().cross(c))/6,0);
      assert.ok(volume>30000);
      assert.ok(kit.parts.some(p=>p.net.faces.some(f=>f.marks.length)));
    }
    const labels=new Map();
    for (const part of kit.parts) {
      assert.equal(part.order.length,part.planes.length);
      const placed=new Set();
      for (const i of part.order) {
        if (placed.size) assert.ok(placed.has(part.hinges[i].parent));
        placed.add(i);
      }
      assert.equal(placed.size,part.planes.length);
      const flat=foldMatrices(part,0), closed=foldMatrices(part,1);
      for (const [i,face] of part.planes.entries()) {
        assert.ok(face.n.clone().transformDirection(flat[i]).y>1-1e-7);
        for (const [j,p] of face.points.entries()) {
          const folded=p.clone().applyMatrix4(flat[i]);
          const expected=part.net.faces[i].points[j];
          assert.ok(Math.hypot(folded.x-expected.x,folded.y,folded.z-expected.y)<1e-7);
          assert.ok(p.distanceTo(p.clone().applyMatrix4(closed[i]))<1e-7);
        }
      }
      const paper=[...part.net.faces.map(face=>face.points),...part.net.tabs].map(triangulate);
      for (const [i,a] of paper.entries()) for (const b of paper.slice(0,i)) {
        assert.ok(!a.some(x=>b.some(y=>interiorsOverlap(x,y))),`${key}: paper polygons overlap`);
      }
      for (const {label} of part.net.labels) labels.set(label,(labels.get(label)??0)+1);
      for (const tab of part.net.tabHinges) {
        const receiver=tab.points.map(p=>p.clone().sub(tab.pivot).applyAxisAngle(tab.axis,tab.angle)
          .add(tab.pivot).applyMatrix4(part.world));
        const receiverPart=kit.parts[tab.receivingPart-1];
        const target=receiverPart.planes[tab.receiving];
        const fits=({points,n})=>{
          const origin=points[0], right=points[1].clone().sub(origin).normalize(), up=new Vector3().crossVectors(n,right);
          const project=point=>({x:point.clone().sub(origin).dot(right),y:point.clone().sub(origin).dot(up)});
          const triangles=triangulate(points.map(project));
          return receiver.every(point=>{
            if (Math.abs(point.clone().sub(origin).dot(n))>1e-6) return false;
            const p=project(point);
            return triangles.some(t=>{
              const sides=t.map((a,i)=>{const b=t[(i+1)%3];return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);});
              return sides.every(x=>x>=-1e-6)||sides.every(x=>x<=1e-6);
            });
          });
        };
        assert.ok(fits({points:target.points.map(point=>point.clone().applyMatrix4(receiverPart.world)),
          n:target.n.clone().transformDirection(receiverPart.world)}),`${key}: folded tab must fit its receiving face`);
      }
    }
    assert.ok(labels.size>0);
    assert.ok([...labels.values()].every(n=>n===2));
    assert.equal(labels.size,kit.parts.reduce((n,p)=>n+p.net.tabs.length,0));
    assert.ok(kit.parts.flatMap(p=>illustration(kit,p)).some(f=>f.mark));
    for (const format of ['a4','letter']) {
      const {sheets,width,height,scale}=paginate(kit,format);
      assert.ok(scale>0);
      assert.equal(sheets.flat().length,kit.parts.length);
      for (const sheet of sheets) for (const [i,p] of sheet.entries()) {
        assert.ok(p.x>=12&&p.y>=43&&p.x+p.w<=width-12+.001&&p.y+p.h<=height-20+.001);
        for (const q of sheet.slice(0,i)) assert.ok(p.x>=q.x+q.w||p.y>=q.y+q.h);
      }
    }
  });
}

test('rejects crossing or degenerate profiles before building cutouts',()=>{
  for (const outline of [[[0,0],[30,30],[0,30],[30,0]],[[0,0],[10,0],[20,0]]]) {
    assert.throws(()=>buildKit({title:'Invalid profile',shell:{color:'#825636',depth:10,outline}}));
  }
});
