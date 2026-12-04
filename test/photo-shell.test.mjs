import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {photoShell} from '../src/photo-shell.mjs';
import {buildKit} from '../src/geometry.mjs';
import {photoCoords,photoMatrix} from '../src/print.mjs';

const subject={label:'Flag',box:[.2,.1,.8,.9]};
const trace=[[200,100],[800,100],[800,450],[630,450],[630,900],[200,900]];
const plan={title:'Flag',shell:{trace,depth:12,color:'#778899'}};
const raster=()=>sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200">
  <rect width="400" height="200" fill="#222222"/>
  <path d="M80 20H200V180H80Z" fill="#f53e45"/>
  <path d="M200 20H320V180H200Z" fill="#2448ea"/>
</svg>`)).jpeg().toBuffer();

test('retains the source aspect, concave silhouette and unmirrored registration',async()=>{
  const jpg=await raster();
  const kit=await photoShell(plan,jpg,subject);
  assert.equal(kit.plan.shell.outline.length,trace.length);
  assert.ok(Math.abs(kit.size.x/kit.size.y-1.5)<1e-9);
  assert.deepEqual(kit.plan.shell.marks,[]);
  assert.equal(buildKit(kit.plan).plan.shell.artwork,kit.plan.shell.artwork);
  const part=kit.parts.find(p=>p.planes.some(f=>f.name==='front'));
  const index=part.planes.findIndex(f=>f.name==='front');
  const [a,b,c,d,e,f]=photoMatrix(part,index);
  for (const [i,{x,y}] of photoCoords(part.planes[index].points).entries()) {
    const net=part.net.faces[index].points[i];
    assert.ok(Math.hypot(a*x+c*y+e-net.x,b*x+d*y+f-net.y)<1e-8);
  }
  const {data,info}=await sharp(Buffer.from(kit.plan.shell.artwork.split(',')[1],'base64')).raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([info.width,info.height],[240,160]);
  const pixel=(x,y)=>data.subarray((y*info.width+x)*3,(y*info.width+x)*3+3);
  assert.ok(pixel(30,30)[0]>200&&pixel(30,30)[2]<100);
  assert.ok(pixel(210,30)[2]>200&&pixel(210,30)[0]<100);
});

test('rejects traces detached from the selected subject and nonlocal artwork',async()=>{
  const jpg=await raster();
  await assert.rejects(()=>photoShell({...plan,shell:{...plan.shell,trace:[[0,0],[100,0],[100,150],[0,150]]}},jpg,subject),/selected subject/);
  const {plan:built}=await photoShell(plan,jpg,subject);
  built.shell.artwork='https://example.org/unsafe.jpg';
  assert.throws(()=>buildKit(built),/Invalid shell photo/);
});
