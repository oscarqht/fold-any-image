import {test} from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { buildKit, foldMatrices } from '../src/geometry.mjs';
import { paginate, paperSizes } from '../src/print.mjs';
import { renderPdf } from '../src/pdf.mjs';
import { samples } from '../src/samples.mjs';

for (const sample of Object.values(samples)) {
  test(sample.plan.title+' shares part geometry across nets, folds, joins and both PDF formats',async()=>{
    const kit=buildKit(sample.plan);
    assert.deepEqual(kit.parts.map(p=>p.part.name),sample.plan.parts.map(p=>p.name));
    for (const part of kit.parts) {
      const flat=foldMatrices(part,0), closed=foldMatrices(part,1);
      for (const [i,face] of part.planes.entries()) for (const [j,point] of face.points.entries()) {
        const unfolded=point.clone().applyMatrix4(flat[i]);
        const expected=part.net.faces[i].points[j];
        assert.ok(Math.abs(unfolded.y)<1e-7);
        assert.ok(Math.hypot(unfolded.x-expected.x,unfolded.z-expected.y)<1e-7);
        assert.ok(point.distanceTo(point.clone().applyMatrix4(closed[i]))<1e-7);
      }
      assert.equal(part.net.tabs.length,7);
      assert.equal(part.net.tabHinges.length,7);
      assert.equal(part.net.labels.length,14);
      assert.equal(part.net.cut.length,28);
      assert.equal(part.net.fold.length,12);
      if (part.part.mount) {
        const label='A'+(part.id-1);
        const mine=part.planes[0].joints[0];
        const parent=kit.parts[part.part.mount.part-1];
        const theirs=parent.planes.find(f=>f.name===part.part.mount.face).joints.find(j=>j.label===label);
        assert.equal(mine.label,label);
        assert.ok(mine.point.clone().applyMatrix4(part.world).distanceTo(theirs.point.clone().applyMatrix4(parent.world))<1e-7);
      }
    }
    for (const format of Object.keys(paperSizes)) {
      const layout=paginate(kit,format);
      assert.deepEqual(layout.sheets.flat().map(item=>item.part.id),kit.parts.map(p=>p.id));
      assert.deepEqual(layout.guide.flat().map(p=>p.id),kit.parts.map(p=>p.id));
      for (const page of layout.sheets) {
        for (const [i,p] of page.entries()) {
          assert.ok(p.x>=12&&p.y>=43&&p.x+p.w<=layout.width-12+.001&&p.y+p.h<=layout.height-20+.001);
          for (const q of page.slice(0,i)) assert.ok(p.x>=q.x+q.w || p.y>=q.y+q.h);
        }
      }
      const pdf=await PDFDocument.load(await renderPdf(kit,format));
      assert.equal(pdf.getPageCount(),layout.sheets.length+layout.guide.length);
      assert.ok(Math.abs(pdf.getPage(0).getWidth()-layout.width*72/25.4)<1e-6);
      assert.ok(Math.abs(pdf.getPage(0).getHeight()-layout.height*72/25.4)<1e-6);
    }
  });
}

test('rejects cycles and attachments larger than their destination faces',()=>{
  const plan=structuredClone(samples.camera.plan);
  plan.parts[1].mount.part=2;
  assert.throws(()=>buildKit(plan),/must attach/);
  plan.parts[1].mount.part=1;
  plan.parts[1].size[0]=100;
  assert.throws(()=>buildKit(plan),/does not fit/);
});

test('rejects collisions that span distinct attachment surfaces',()=>{
  const p=(name,size,mount,shape={})=>({name,size,mount,color:'#abcdef',...shape});
  const mount=(face,at=[0,0])=>({part:1,face,at});
  assert.throws(()=>buildKit({title:'Collision',parts:[
    p('Base',[29,29,29]),p('Top',[22,22,22],mount('top',[1,-1]),{shift:[.5,0]}),
    p('Side',[24,5,24],mount('right',[0,1]),{shift:[0,-.65]})
  ]}),/intersects/);
});
