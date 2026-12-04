import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix,
  moveTo, lineTo, closePath, clip, endPath } from 'pdf-lib';
import { illustration, instruction, meshKit, paginate, photoMatrix, shellArtwork } from './print.mjs';

const pt=72/25.4;
const color=hex=>rgb(...[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255));
const ink=color('#292337');
const soft=color('#685677');
const white=color('#ffffff');
const safe=value=>String(value).normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^ -~]/g,'?');

export async function renderPdf(kit,format) {
  const shell=meshKit(kit.plan);
  const {width,height,scale,sheets,guide}=paginate(kit,format);
  const pdf=await PDFDocument.create();
  pdf.setTitle(`${kit.plan.title} - Foldform paper kit`);
  const regular=await pdf.embedFont(StandardFonts.Helvetica);
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const artwork=shellArtwork(kit);
  const image=artwork ? await pdf.embedJpg(artwork) : null;
  const total=sheets.length+guide.length;
  for (let i=0;i<total;i++) {
    const page=pdf.addPage([width*pt,height*pt]);
    const text=(value,x,y,size,options={})=>{
      const font=options.bold?bold:regular;
      let label=safe(value);
      if (options.width && font.widthOfTextAtSize(label,size*pt)>options.width*pt) {
        do { label=label.slice(0,-1); } while (label && font.widthOfTextAtSize(label+'...',size*pt)>options.width*pt);
        label+='...';
      }
      const left=x*pt-(options.center?font.widthOfTextAtSize(label,size*pt)/2:0);
      if (options.halo) {
        for (const [dx,dy] of [[-.32,0],[.32,0],[0,-.32],[0,.32],[-.24,-.24],[.24,-.24],[-.24,.24],[.24,.24]]) {
          page.drawText(label,{x:left+dx*pt,y:(height-y+dy)*pt,size:size*pt,font,color:white});
        }
      }
      page.drawText(label,{x:left,y:(height-y)*pt,size:size*pt,font,color:options.color??ink});
    };
    const line=([x1,y1,x2,y2],style='')=>{
      page.drawLine({start:{x:x1*pt,y:(height-y1)*pt},end:{x:x2*pt,y:(height-y2)*pt},color:style==='join'||style==='leader'?color('#79519f'):ink,thickness:(style==='leader' ? .18 : .24)*pt,
        dashArray:style==='join'?[.32*pt,.74*pt]:style==='fold'?[1.35*pt,.85*pt]:undefined});
    };
    const polygon=(points,fill,x=0,y=0,s=1,stroke)=>{
      const path=points.map((p,j)=>`${j?'L':'M'} ${(x+p.x*s)*pt} ${(y+p.y*s)*pt}`).join(' ')+' Z';
      page.drawSvgPath(path,{x:0,y:height*pt,color:color(fill),borderColor:stroke,borderWidth:stroke?.22*pt:0});
    };
    const assembly=i>=sheets.length;
    text('FOLDFORM  /  '+(assembly?'ASSEMBLY GUIDE':'CUT SHEET'),12,12,3,{bold:true,color:soft});
    text(kit.plan.title,12,23,7,{bold:true,width:width-24});
    if (!assembly) {
      line([12,31,22,31]); text('Cut',25,32,3);
      line([41,31,51,31],'fold'); text('Score and fold',54,32,3);
      polygon([{x:0,y:3},{x:2,y:0},{x:8,y:0},{x:10,y:3}],'#e5dcef',94,28);
      text('Glue tab',107,32,3);
      if (!shell) { line([128,31,138,31],'join'); text('Join outline',141,32,3); }
      for (const {part,x,y,tx,ty,w} of sheets[i]) {
        text(`${part.id}. ${part.part.name}`,x,y+4,2.8,{bold:true,width:Math.max(w,15)});
        const t=([a,b,c,d])=>[tx+a*scale,ty+b*scale,tx+c*scale,ty+d*scale];
        for (const [index,face] of part.net.faces.entries()) {
          polygon(face.points,face.color,tx,ty,scale);
          if (image && part.planes[index].name==='front') {
            const [a,b,c,d,e,f]=photoMatrix(part,index);
            page.pushOperators(pushGraphicsState(),
              concatTransformationMatrix(scale*pt,0,0,-scale*pt,tx*pt,(height-ty)*pt),
              ...face.points.map((p,j)=>(j?lineTo:moveTo)(p.x,p.y)),closePath(),clip(),endPath(),
              // PDF image space starts at bottom-left, unlike the SVG image square.
              concatTransformationMatrix(a,b,-c,-d,e+c,f+d));
            page.drawImage(image,{x:0,y:0,width:1,height:1});
            page.pushOperators(popGraphicsState());
          } else for (const mark of face.marks) polygon(mark.points,mark.color,tx,ty,scale);
          for (const joint of face.joints) joint.forEach((p,j)=>{
            const q=joint[(j+1)%joint.length]; line(t([p.x,p.y,q.x,q.y]),'join');
          });
        }
        for (const tab of part.net.tabs) polygon(tab,'#e5dcef',tx,ty,scale);
        for (const edge of part.net.cut) line(t(edge));
        for (const edge of part.net.fold) line(t(edge),'fold');
        for (const label of part.net.labels) if (label.leader) line(t(label.leader),'leader');
        for (const label of [...part.net.labels,...part.net.faces.flatMap(face=>face.labels)]) {
          text(label.label,tx+label.x*scale,ty+label.y*scale+.65,1.85,{bold:true,center:true,halo:true});
        }
      }
      line([12,height-15,62,height-15]);
      line([12,height-16,12,height-14]);
      line([62,height-16,62,height-14]);
      text('50 mm scale check  /  Print at actual size (100%)',12,height-10,2.6);
    } else {
      const start=31;
      text('Cut solid lines. Score dashed lines with a ruler, then fold with color facing out.',12,start,3.1);
      text(shell?'Glue tabs behind the edge with the matching number.':'Glue tabs behind the edge with the matching number. Close each part before joining.',12,start+6,3.1);
      text('figure' in kit.plan?'Fold each part and glue tabs to matching numbers, then join the parts in order.':'sculpture' in kit.plan?'Pre-fold each piece, then glue tabs to their matching numbers.':shell?'Start with the side walls, then close the shell.':'Match the A-labels on touching faces. Let the glue dry before adding the next part.',12,start+12,3.1);
      for (const [j,part] of guide[i-sheets.length].entries()) {
        const x=12+(j%2)*(width-24)/2, y=51+Math.floor(j/2)*61;
        const box=(width-24)/2-5;
        polygon([{x:0,y:0},{x:box,y:0},{x:box,y:52},{x:0,y:52}],'#f5f0f9',x,y);
        for (const face of illustration(kit,part)) polygon(face.points,face.color,x+box/2-22,y+3,1,face.mark?undefined:soft);
        text(`${part.id}. ${part.part.name}`,x+4,y+36,3.5,{bold:true,width:box-8});
        text(instruction(part,shell),x+4,y+44,2.85,{width:box-8});
      }
    }
    const footer=`${format==='a4'?'A4':'US LETTER'}  /  ${i+1} OF ${total}`;
    text(footer,width-27,height-10,2.55,{center:true,color:soft});
  }
  return pdf.save();
}
