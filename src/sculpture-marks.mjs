// Keep small details as ink. Project them onto the front triangles so the
// preview and unfolded paper use the same artwork without a photo texture.
export function validateSculptureMarks(marks=[]) {
  if (!Array.isArray(marks)||marks.length>14) throw new Error('Invalid sculpture markings.');
  return marks.map(mark=>{
    if (!Array.isArray(mark)||mark.length!==5||!mark.slice(0,4).every(Number.isFinite)||
        !mark.slice(0,2).every(n=>Math.abs(n)<=150)||!mark.slice(2,4).every(n=>n>=.5&&n<=42)||
        typeof mark[4]!=='string'||!/^#[0-9a-f]{6}$/i.test(mark[4])) throw new Error('Invalid sculpture marking.');
    return mark.slice();
  });
}

const cross=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
function clip(points,a,b) {
  return points.flatMap((p,i)=>{
    const q=points[(i+1)%points.length],d=cross(a,b,p),e=cross(a,b,q);
    if ((d>=0)===(e>=0)) return d>=0?[p]:[];
    const t=d/(d-e), hit={x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t};
    return d>=0?[p,hit]:[hit];
  });
}

export function colorSculpture(parts,marks) {
  for (const part of parts) for (const [i,plane] of part.planes.entries()) {
    if (plane.n.z<1e-8||plane.points.length!==3) continue;
    const [a,b,c]=plane.points, den=cross(a,b,c);
    const face=part.net.faces[i];
    const [d,e,f]=face.points;
    for (const [x,y,w,h,color] of marks) {
      let polygon=Array.from({length:12},(_,j)=>({x:x+Math.cos(j*Math.PI/6)*w/2,y:y+Math.sin(j*Math.PI/6)*h/2}));
      for (const [u,v] of [[a,b],[b,c],[c,a]]) polygon=clip(polygon,u,v);
      if (polygon.length<3||Math.abs(polygon.reduce((sum,p,j)=>sum+cross(a,p,polygon[(j+1)%polygon.length]),0))<1e-5) continue;
      const weights=polygon.map(p=>[cross(b,c,p)/den,cross(c,a,p)/den,cross(a,b,p)/den]);
      plane.marks.push({color,points:weights.map(([u,v,w])=>a.clone().multiplyScalar(u).addScaledVector(b,v).addScaledVector(c,w))});
      face.marks.push({color,points:weights.map(([u,v,w])=>({x:u*d.x+v*e.x+w*f.x,y:u*d.y+v*e.y+w*f.y}))});
    }
  }
}
