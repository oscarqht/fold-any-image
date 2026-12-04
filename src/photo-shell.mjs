import sharp from 'sharp';
import {buildKit} from './geometry.mjs';

const bound=(n,min,max)=>Math.max(min,Math.min(max,n));
const span=points=>[Math.max(...points.map(p=>p[0]))-Math.min(...points.map(p=>p[0])),
  Math.max(...points.map(p=>p[1]))-Math.min(...points.map(p=>p[1]))];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

// Drop the least significant corner of a short edge, not whole features.
function clean(points,minEdge,tolerance,limit=64) {
  const p=points.slice();
  while (p.length>3) {
    const indexed=p.map((b,i)=>{
      const a=p[(i+p.length-1)%p.length], c=p[(i+1)%p.length];
      const error=Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/Math.max(1,dist(a,c));
      return (p.length>limit||Math.min(dist(a,b),dist(b,c))<minEdge||error<=tolerance)?error:Infinity;
    });
    const least=Math.min(...indexed);
    if (!Number.isFinite(least)) break;
    p.splice(indexed.indexOf(least),1);
  }
  return p;
}

export async function photoShell(result,jpeg,subject) {
  const shell=result?.shell??result;
  const boundary=shell?.trace??shell?.outline;
  const trace=Array.isArray(boundary)?boundary.map(p=>Array.isArray(p)?p.slice():[p?.x,p?.y]):null;
  if (!trace||trace.length<3||trace.length>128||trace.some(p=>p.length!==2||
    p.some(n=>!Number.isFinite(n)||n<0||n>1000))) {
    throw new Error('Return shell.trace as 3–52 [x,y] pairs, ordered around the subject in the full 0–1000 photo grid.');
  }
  // Some providers return fractions instead of 0–1000 coordinates. Both
  // express the same coordinate frame; the selection check below still applies.
  if (trace.every(p=>p.every(n=>n<=1))) for (const p of trace) {p[0]*=1000;p[1]*=1000;}
  const depth=Number.isFinite(shell.depth)?shell.depth:16;
  const color=/^#[0-9a-f]{6}$/i.test(shell.color)?shell.color:'#77716c';
  const {width,height}=await sharp(jpeg).metadata();
  const pixels=trace.map(([x,y])=>[x*width/1000,y*height/1000]);
  if (dist(pixels[0],pixels.at(-1))<1) pixels.pop();
  const [w,h]=span(pixels);
  const [l,t,r,b]=subject.box;
  const cx=(Math.min(...trace.map(p=>p[0]))+Math.max(...trace.map(p=>p[0])))/2000;
  const cy=(Math.min(...trace.map(p=>p[1]))+Math.max(...trace.map(p=>p[1])))/2000;
  if (w<width*(r-l)*.46||h<height*(b-t)*.46||cx<l||cx>r||cy<t||cy>b) {
    throw new Error('Trace the whole selected subject in the supplied photo, not an enlarged or recentered sketch.');
  }
  const mm=95/Math.max(w,h), d=bound(depth,8,26);
  let last;
  // Try the more faithful contour and estimated depth first. Only trim locally
  // or reduce depth if the paper planner cannot place folds or glue tabs.
  for (const [minEdge,tolerance,trialDepth] of [[4,.15,d],[5,.45,Math.min(d,16)],[6,1,Math.min(d,13)],[7,1.75,10],[8.2,2.4,8]]) {
    const points=clean(pixels,minEdge/mm,tolerance/mm);
    const left=Math.max(0,Math.floor(Math.min(...points.map(p=>p[0])))), top=Math.max(0,Math.floor(Math.min(...points.map(p=>p[1]))));
    const right=Math.min(width,Math.ceil(Math.max(...points.map(p=>p[0])))), bottom=Math.min(height,Math.ceil(Math.max(...points.map(p=>p[1]))));
    const outline=points.map(([x,y])=>[(x-left)*mm,(bottom-y)*mm]);
    try {
      const kit=buildKit({title:result.title,shell:{outline,depth:trialDepth,color}});
      // The crop differs from the continuous contour bounds by <1 source
      // pixel on each side. Resize the crop without distorting its aspect.
      const art=await sharp(jpeg).extract({left,top,width:right-left,height:bottom-top})
        .resize({width:640,height:640,fit:'inside',withoutEnlargement:true}).jpeg({quality:83,mozjpeg:true}).toBuffer();
      kit.plan.shell.artwork=`data:image/jpeg;base64,${art.toString('base64')}`;
      return kit;
    } catch (error) { last=error; }
  }
  throw last;
}
