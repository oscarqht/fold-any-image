import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {PDFDocument} from 'pdf-lib';
import {mockVision} from './mock-vision.mjs';
import {samples} from '../src/samples.mjs';

test('uploaded pet, object and landmark reach the vision endpoint and produce printable kits',async(t)=>{
  const provider=await mockVision();
  const child=spawn(process.execPath,['server.mjs'],{
    env:{...process.env,NODE_ENV:'production',HOST:'127.0.0.1',PORT:'0',VISION_BASE_URL:provider.url,VISION_MODEL:'fixture-vision',VISION_API_KEY:'fixture-key'}
  });
  t.after(()=>{child.kill();provider.close();});
  const [log]=await once(child.stdout,'data');
  const url=String(log).match(/http:\/\/127.0.0.1:\d+/)?.[0];
  assert.ok(url);
  assert.deepEqual(await (await fetch(url+'/api/config')).json(),{configured:true});
  for (const [key,sample] of Object.entries(samples)) {
    const blob=new Blob([await readFile(new URL('../public/'+sample.image,import.meta.url))],{type:'image/jpeg'});
    const photo=()=>{const form=new FormData();form.append('photo',blob,key+'.jpg');return form;};
    const subjects=await fetch(url+'/api/subjects',{method:'POST',body:photo()});
    assert.equal(subjects.status,200);
    const parsed=(await subjects.json()).subjects;
    assert.equal(parsed.length,key==='fox'?2:1);
    const body=photo();
    body.append('subject',JSON.stringify(parsed.at(-1)));
    const result=await fetch(url+'/api/generate',{method:'POST',body});
    assert.equal(result.status,200);
    const {plan}=await result.json();
    assert.equal(plan.title,sample.plan.title);
    assert.equal(plan.parts.length,sample.plan.parts.length);
    for (const format of ['a4','letter']) {
      const response=await fetch(url+'/api/pdf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan,format})});
      assert.equal(response.status,200);
      assert.equal(response.headers.get('content-type'),'application/pdf');
      assert.ok((await PDFDocument.load(await response.arrayBuffer())).getPageCount()>1);
    }
  }
  assert.equal(provider.calls.length,7);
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
