import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {PDFDocument} from 'pdf-lib';
import {mockVision} from './mock-vision.mjs';
import {samples} from '../src/samples.mjs';
import {buildKit} from '../src/geometry.mjs';
import {paginate} from '../src/print.mjs';
import {monkeyImage,shellFixtures} from './shell-fixtures.mjs';
import sharp from 'sharp';

test('uploaded animal, camera, landmark and plush monkey produce standardized, symmetric paper figures through the vision API',async(t)=>{
  const provider=await mockVision();
  const child=spawn(process.execPath,['server.mjs'],{
    env:{...process.env,NODE_ENV:'production',HOST:'127.0.0.1',PORT:'0',VISION_BASE_URL:provider.url,VISION_MODEL:'fixture-vision',VISION_API_KEY:'fixture-key'}
  });
  t.after(()=>{child.kill();provider.close();});
  const [log]=await once(child.stdout,'data');
  const url=String(log).match(/http:\/\/127.0.0.1:\d+/)?.[0];
  assert.ok(url);
  assert.deepEqual(await (await fetch(url+'/api/config')).json(),{configured:true});
  for (const [key,expected] of Object.entries(shellFixtures)) {
    const monkey=key==='monkey';
    const bytes=monkey?await sharp(monkeyImage).png().toBuffer():await readFile(new URL('../public/'+samples[key].image,import.meta.url));
    const blob=new Blob([bytes],{type:monkey?'image/png':'image/jpeg'});
    const photo=()=>{const form=new FormData();form.append('photo',blob,key+(monkey?'.png':'.jpg'));return form;};
    const subjects=await fetch(url+'/api/subjects',{method:'POST',body:photo()});
    assert.equal(subjects.status,200);
    const parsed=(await subjects.json()).subjects;
    assert.equal(parsed.length,key==='fox'?2:1);
    const body=photo();
    body.append('subject',JSON.stringify(parsed.at(-1)));
    const result=await fetch(url+'/api/generate',{method:'POST',body});
    const output=await result.json();
    assert.equal(result.status,200,`${key}: ${JSON.stringify(output)}`);
    const {plan}=output;
    assert.equal(plan.title,expected.title);
    assert.equal(plan.shell,undefined);
    assert.equal(plan.sculpture,undefined);
    assert.equal(plan.figure.parts.length,5);
    const kit=buildKit(plan);
    assert.ok(Math.abs(kit.size.y-110)<4,`${key} is scaled to a standard height`);
    const names=kit.parts.map(p=>p.part.name);
    // Paired limbs are generated symmetrically from one description.
    assert.ok(names.includes('Left arm') && names.includes('Right arm') && names.includes('Left paw') && names.includes('Right paw'),names.join());
    assert.ok(kit.parts.some(p=>p.planes.some(f=>f.marks.length)),`${key} prints its decals`);
    for (const format of ['a4','letter']) {
      const response=await fetch(url+'/api/pdf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan,format})});
      assert.equal(response.status,200);
      assert.equal(response.headers.get('content-type'),'application/pdf');
      const layout=paginate(kit,format);
      const pdf=await PDFDocument.load(await response.arrayBuffer());
      assert.equal(pdf.getPageCount(),layout.sheets.length+layout.guide.length);
    }
  }
  assert.equal(provider.calls.length,9);
  assert.ok(provider.calls.some(call=>call.key==='camera'&&call.supplied.includes('initial result did not pass validation')));
});

test('sample plans export with the vision provider unconfigured',async(t)=>{
  const child=spawn(process.execPath,['server.mjs'],{
    env:{...process.env,NODE_ENV:'production',HOST:'127.0.0.1',PORT:'0',VISION_BASE_URL:'',VISION_MODEL:'',VISION_API_KEY:''}
  });
  t.after(()=>child.kill());
  const [log]=await once(child.stdout,'data');
  const url=String(log).match(/http:\/\/127.0.0.1:\d+/)?.[0];
  assert.ok(url);
  assert.deepEqual(await (await fetch(url+'/api/config')).json(),{configured:false});
  assert.equal((await fetch(url+'/api/subjects',{method:'POST'})).status,503);
  const response=await fetch(url+'/api/pdf',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({plan:samples.camera.plan,format:'a4'})});
  assert.equal(response.status,200);
});
