import sharp from 'sharp';
import { buildKit } from './geometry.mjs';

const finite=Number.isFinite;
const cap=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const hex=v=>typeof v==='string' && /^#[0-9a-f]{6}$/i.test(v);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function clearance(p,outline) {
  let inside=false, min=Infinity;
  for (let i=0;i<outline.length;i++) {
    const a=outline[i],b=outline[(i+1)%outline.length];
    if ((a[1]>p[1])!==(b[1]>p[1]) && p[0]<a[0]+(p[1]-a[1])*(b[0]-a[0])/(b[1]-a[1])) inside=!inside;
    const dx=b[0]-a[0], dy=b[1]-a[1];
    const t=cap(((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1),0,1);
    min=Math.min(min,distance(p,[a[0]+dx*t,a[1]+dy*t]));
  }
  return inside?min:-min;
}

function simplify(outline,limit,edge) {
  const points=outline.slice();
  while (points.length>5) {
    const error=points.map((b,i)=>{
      const a=points[(i+points.length-1)%points.length], c=points[(i+1)%points.length];
      const bend=Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/Math.max(.01,distance(a,c));
      return points.length>limit||bend<.25||Math.min(distance(a,b),distance(b,c))<edge?bend:Infinity;
    });
    const best=Math.min(...error);
    if (!Number.isFinite(best)) break;
    points.splice(error.indexOf(best),1);
  }
  return points;
}

export async function planSculpture(response,image,subject) {
  const {outline,features,depth,color,marks}=response?.sculpture??Object.create(null);
  const point=p=>Array.isArray(p)&&p.slice(0,2).length===2&&p.slice(0,2).every(n=>finite(n)&&n>=0&&n<=1000);
  if (!Array.isArray(outline)||outline.length<3||outline.length>64||!outline.every(p=>point(p)&&p.length===2)||
      !Array.isArray(features)||features.length<3||features.length>32||!features.every(p=>point(p)&&p.length>=4&&p.slice(2,4).every(n=>finite(n)&&n>0&&n<=1))) {
    throw new Error('Return an ordered outline and at least three feature points with positive front/back depth fractions.');
  }
  const {width,height}=await sharp(image).metadata();
  const xs=outline.map(p=>p[0]*width/1000),ys=outline.map(p=>p[1]*height/1000);
  const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys);
  const [sl,st,sr,sb]=subject.box;
  if (r-l<(sr-sl)*width*.45||b-t<(sb-st)*height*.45||(l+r)/2<sl*width||(l+r)/2>sr*width||
      (t+b)/2<st*height||(t+b)/2>sb*height) throw new Error('Keep the sculpture centered on the selected subject, in full photo coordinates.');
  const mm=110/Math.max(r-l,b-t), xy=([x,y])=>[(x*width/1000-(r+l)/2)*mm,(b-y*height/1000)*mm];
  const rim=outline.map(xy);
  const ink=Array.isArray(marks)?marks.slice(0,14).filter(p=>point(p)&&p.length===5&&
    p.slice(2,4).every(n=>finite(n)&&n>0&&n<=360)&&hex(p[4])).map(p=>[
      ...xy(p),cap(p[2]*width*mm/1000,.5,42),cap(p[3]*height*mm/1000,.5,42),p[4]]):[];
  const d=finite(depth)?cap(depth,34,75):49, tint=hex(color)?color:'#79716a';
  // Try the most detailed mesh first. Drop nearly redundant landmarks before
  // asking the provider to redesign; never substitute a flat plan.
  let last;
  for (const [rimBudget,featureBudget,spacing,scale] of [[16,10,3.5,1],[13,8,4.5,1],[11,7,5.5,.90],[9,6,6,.85]]) {
    const hull=simplify(rim,rimBudget,spacing);
    const candidates=features.map(p=>[...xy(p),p[2]*d*scale,-p[3]*d*scale,...(hex(p[4])?[p[4]]:[])]);
    const selected=[];
    for (const p of candidates) {
      if (selected.length===featureBudget) break;
      if (clearance(p,hull)>=spacing && selected.every(q=>distance(p,q)>=spacing*1.5)) selected.push(p);
    }
    if (selected.length<3) {last=new Error('Spread at least three depth features inside the perimeter, away from edges.');continue;}
    const thickness=Math.max(...selected.map(p=>p[2]))-Math.min(...selected.map(p=>p[3]));
    if (thickness<d*.35) {last=new Error('Give the subject substantial front and back depth, not a flat silhouette.');continue;}
    const ratio=Math.min(1,d*scale/thickness);
    for (const p of selected) {p[2]*=ratio;p[3]*=ratio;}
    const boundsX=hull.map(p=>p[0]);
    const ox=(Math.min(...boundsX)+Math.max(...boundsX))/2,oy=Math.min(...hull.map(p=>p[1]));
    const shiftedInk=ink.map(([x,y,...rest])=>[x-ox,y-oy,...rest]);
    try {return buildKit({title:response.title||subject.label,sculpture:{outline:hull,features:selected,depth:d*scale,color:tint,marks:shiftedInk}});}
    catch (error) {last=error;}
  }
  throw last;
}
