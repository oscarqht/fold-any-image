import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inflate,clearance} from '../src/relief.mjs';
import {buildKit} from '../src/geometry.mjs';

const outline=[[-30,0],[30,0],[34,40],[20,70],[-20,70],[-34,40]];

test('inflation spreads rounded vertices inside the outline and raises landmarks',()=>{
  const {features}=inflate({outline,bumps:[{at:[0,45],radius:10,lift:.3}],depth:50,spacing:12});
  assert.ok(features.length>=12,`only ${features.length} vertices`);
  for (const [x,y,front,back] of features) {
    assert.ok(clearance([x,y],outline)>=1.5);
    assert.ok(front>0 && back<0);
  }
  assert.ok(Math.max(...features.map(p=>p[2]))-Math.min(...features.map(p=>p[3]))<=50+1e-9);
  const apex=features.find(([x,y])=>x===0&&y===45);
  assert.ok(apex,'landmark apex is a vertex');
  const middle=features.filter(([x,y])=>Math.hypot(x,y-45)>15).map(p=>p[2]);
  assert.ok(apex[2]>Math.max(...middle),'the nose projects beyond the rounded body');
});

test('facets take their color from the photo paint map and the back takes the body color',()=>{
  const {features}=inflate({outline,bumps:[],depth:44,spacing:13});
  // Bottom half grey, a cream patch in the middle of the top half.
  const cols=30, rows=30, cell=3, origin=[-45,-10];
  let cells='';
  for (let r=0;r<rows;r++) for (let c=0;c<cols;c++) {
    const x=origin[0]+(c+.5)*cell, y=origin[1]+(r+.5)*cell;
    cells+=clearance([x,y],outline)<-2?'.':y>40&&Math.abs(x)<12&&y<62?'1':'0';
  }
  const kit=buildKit({title:'Paint',sculpture:{outline,features,depth:44,color:'#777777',marks:[],
    paint:{origin,cell,cols,rows,palette:['#777777','#f0e0c0'],cells}}});
  const planes=kit.parts.flatMap(p=>p.planes);
  const cream=planes.filter(p=>p.color==='#f0e0c0');
  assert.ok(cream.length>=2,'the painted patch shows on the front');
  assert.ok(cream.every(p=>p.n.z>0),'inner regions never wrap onto the back');
  assert.ok(planes.filter(p=>p.n.z<0).every(p=>p.color==='#777777'));
});
