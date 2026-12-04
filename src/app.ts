import './style.css';
import {buildKit} from './geometry.mjs';
import {samples} from './samples.mjs';
import {illustration,instruction,meshKit,paginate,paperSizes,photoMatrix,shellArtwork} from './print.mjs';
import {PaperScene,type Kit,type Mode} from './scene';
import {icon,logo} from './icons';

type Subject={label:string;box:[number,number,number,number]};
type Sample=keyof typeof samples;
type Format=keyof typeof paperSizes;
const app=document.querySelector<HTMLDivElement>('#app')!;
const get=<T extends HTMLElement=HTMLElement>(s:string)=>app.querySelector<T>(s)!;
const esc=(s:unknown)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const id=(n:number)=>String(n).padStart(2,'0');
const base=import.meta.env.BASE_URL;

app.innerHTML=`
  <header class="site-header"><div class="header-inner">
    <a class="wordmark" href="${base}" aria-label="Foldform home"><span>${logo}</span>Foldform<span class="period">.</span></a>
    <button class="quiet help" id="help">${icon('circleHelp')}<span>How it works</span></button>
  </div></header>
  <main>
    <section class="hero">
      <div>
        <div class="eyebrow">${icon('sparkles')} THE PAPER MODEL STUDIO</div>
        <h1>From photo to <em>paper.</em></h1>
        <p>Turn a favorite photo into a 3D model you can print, cut, and fold.</p>
      </div>
      <div class="process"><span>${icon('upload')} Photo</span><i></i><span>${icon('box')} Model</span><i></i><span>${icon('printer')} Paper kit</span></div>
    </section>
    <section class="workspace" aria-label="Papercraft workshop">
      <aside class="sidebar">
        <div id="source"></div><div class="sr-only" id="generation-status" role="status"></div>
        <div class="side-divider"></div>
        <div id="details"></div>
      </aside>
      <section class="viewer" aria-label="Model workspace">
        <div class="viewer-head">
          <div class="viewer-title"><span class="indicator"></span><span id="viewer-label">Model workspace</span></div>
          <div class="tabs" role="group" aria-label="Workspace view">
            <button data-mode="model">${icon('box')} 3D Model</button>
            <button data-mode="fold">${icon('layers')} Fold</button>
            <button data-mode="print">${icon('printer')} Print</button>
          </div>
        </div>
        <div class="stage">
          <div id="scene"></div>
          <div id="overlay"></div>
          <div id="print"></div>
        </div>
        <div class="viewer-foot" id="controls"></div>
      </section>
    </section>
    <section class="examples">
      <div class="examples-title"><h2>Sample kits</h2><p>Pick one to try the workshop.</p></div>
      <div class="sample-grid">${Object.entries(samples).map(([key,s])=>`
        <button class="sample" data-sample="${key}">
          <img src="${base+s.image}" alt="" style="background:${s.tone}">
          <span><small>${s.category}</small><strong>${s.plan.title}</strong></span>${icon('diagonal')}
        </button>`).join('')}
      </div>
    </section>

  </main>
  <dialog id="help-dialog" aria-labelledby="help-title">
    <button class="icon-button close" aria-label="Close instructions">${icon('cross')}</button>
    <h2 id="help-title">Make your first paper model</h2>
    <ol>
      <li><strong>Choose a photo.</strong> Pick the subject you want to build.</li>
      <li><strong>Review the model.</strong> Drag to rotate, then open Fold to watch each part close and attach.</li>
      <li><strong>Print the kit.</strong> Choose A4 or US Letter and print the PDF at actual size (100%). Cut the solid lines, score the dashed lines, and match the numbered labels as you glue.</li>
    </ol>
  </dialog>`;

let scene:PaperScene|undefined;
let sceneFailed=false;
try {scene=new PaperScene(get('#scene'));} catch {sceneFailed=true;}
let kit=buildKit(samples.fox.plan);
let activeSample:Sample|null='fox';
let mode:Mode='model';
let format:Format='a4';
let sheet=0;
let step=0;
let progress=0;
let playing=false;
let animation=0;
let last=0;
let configured:boolean|undefined;
let photo:{file:File;url:string}|null=null;
let subjects:Subject[]=[];
let chosen=0;
let phase:'detect'|'generate'|null=null;
let error='';
let printError='';
let exporting=false;
let request:AbortController|undefined;
scene?.load(kit);

async function fetchJson<T>(url:string,init?:RequestInit):Promise<T> {
  const response=await fetch(base+'api/'+url,init);
  const data=await response.json().catch(()=>null);
  if (!response.ok) throw new Error(data?.error??'The workshop could not connect. Try again.');
  return data;
}
void fetchJson<{configured:boolean}>('config').then(value=>{configured=value.configured;renderSource();}).catch(()=>{
  configured=false;renderSource();
});

function renderSource() {
  get('#generation-status').textContent=phase==='detect'?'Finding subjects.':phase==='generate'?'Building paper model.':
    subjects.length>1?`${subjects.length} subjects found. Choose one.`:subjects.length===1?'One subject found.':'';
  const subject=subjects[chosen];
  const highlight=subject&&photo?subject.box:null;
  get('#source').innerHTML=`
    <div class="panel-heading"><span class="panel-icon">${icon('upload')}</span><div><h2>Source photo</h2><p>Use a photo with a clear subject.</p></div></div>
    <input id="photo-input" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a source photo" hidden>
    ${photo?`<div class="photo-tile">
      <div class="photo-frame"><img src="${photo.url}" alt="Uploaded source photo">${highlight?`<span class="subject-box" style="left:${highlight[0]*100}%;top:${highlight[1]*100}%;width:${(highlight[2]-highlight[0])*100}%;height:${(highlight[3]-highlight[1])*100}%"></span>`:''}</div>
      <div class="photo-caption"><span title="${esc(photo.file.name)}">${esc(photo.file.name)}</span><button class="quiet" data-action="remove">Remove</button></div>
    </div>`:`<button class="dropzone" data-action="upload"><span>${icon('upload')}</span><strong>Click to upload or drop a photo</strong><small>JPG, PNG or WebP · up to 12 MB</small></button>`}
    ${subjects.length>1?`<label class="subject-label" for="subject">Select a subject</label><select id="subject">${subjects.map((s,i)=>`<option value="${i}" ${chosen===i?'selected':''}>${esc(s.label)}</option>`).join('')}</select>`:''}
    ${subjects.length===1?`<div class="selected-subject">${icon('scan')}${esc(subject.label)}</div>`:''}
    ${photo?`<button class="primary generate" data-action="generate" ${!configured||phase?'disabled':''}>
      ${phase?'<i class="spinner"></i>':icon(subject?'sparkles':'scan')}${phase==='detect'?'Finding subjects…':phase==='generate'?'Building paper model…':subject?'Generate model':'Find subjects'}
    </button>`:''}
    ${configured===false?`<p class="source-note">Photo generation needs a vision provider. Sample kits are ready to use.</p>`:''}
    ${error?`<p class="error" role="alert">${esc(error)}</p>`:''}`;
}

function renderDetails() {
  const size=Math.round(kit.size.y*paginate(kit,format).scale)/10;
  get('#details').innerHTML=`
    <div class="kit-overline"><span>${icon('box')} CURRENT KIT</span>${activeSample?'<span class="badge">Sample</span>':''}</div>
    <h2 class="kit-title">${esc(kit.plan.title)}</h2>
    <div class="kit-meta"><span>${kit.parts.length} ${'figure' in kit.plan?(kit.parts.length===1?'paper piece':'paper pieces'):meshKit(kit.plan)?(kit.parts.length===1?'connected cutout':'connected cutouts'):(kit.parts.length===1?'paper part':'paper parts')}</span><i></i><span>${size} cm tall</span></div>
    <button class="primary print-action" data-action="open-print">${icon('printer')} Open print kit ${icon('arrow')}</button>`;
  app.querySelectorAll<HTMLButtonElement>('[data-sample]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.sample===activeSample));
  });
}

function svgPoints(points:{x:number;y:number}[]) {return points.map(p=>p.x.toFixed(3)+','+p.y.toFixed(3)).join(' ');}
function drawPrint() {
  const layout=paginate(kit,format);
  const shell=meshKit(kit.plan);
  const total=layout.sheets.length+layout.guide.length;
  sheet=Math.min(sheet,total-1);
  const cutSheet=layout.sheets[sheet];
  const paperName=format==='a4'?'A4':'US Letter';
  const {width,height,scale}=layout;
  const line=([x1,y1,x2,y2]:number[],style='')=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${style}"/>`;
  const polygon=(points:{x:number;y:number}[],color:string)=>`<polygon points="${svgPoints(points)}" fill="${color}"/>`;
  const photo=shellArtwork(kit);
  const netFace=(part:Kit['parts'][number],i:number)=>{
    const face=part.net.faces[i];
    let fill=polygon(face.points,face.color);
    if (photo && part.planes[i].name==='front') {
      const clip=`photo-clip-${part.id}-${i}`;
      fill+=`<defs><clipPath id="${clip}"><polygon points="${svgPoints(face.points)}"/></clipPath></defs>
        <g clip-path="url(#${clip})"><image href="${photo}" width="1" height="1" preserveAspectRatio="none" transform="matrix(${photoMatrix(part,i).join(' ')})"/></g>`;
    } else fill+=face.marks.map(mark=>polygon(mark.points,mark.color)).join('');
    return fill+face.joints.map(joint=>`<polygon class="join" points="${svgPoints(joint)}" fill="none"/>`).join('');
  };
  const pageBody=cutSheet? `
      <g class="sheet-key">${line([12,31,22,31])}<text x="25" y="32">Cut</text>
      ${line([41,31,51,31],'fold')}<text x="54" y="32">Score and fold</text>
      <path d="M 94 31 L 96 28 H 102 L 104 31 Z" fill="#e5dcef"/><text x="107" y="32">Glue tab</text>${shell?'':'<line class="join" x1="128" y1="31" x2="138" y2="31"/><text x="141" y="32">Join outline</text>'}</g>
      ${cutSheet.map(({part,x,y,tx,ty})=>`<g><text x="${x}" y="${y+4}" class="sheet-name">${part.id}. ${esc(part.part.name)}</text>
        <g transform="translate(${tx},${ty}) scale(${scale})">
          ${part.net.faces.map((_,i)=>netFace(part,i)).join('')}
          ${part.net.tabs.map(tab=>polygon(tab,'#e5dcef')).join('')}
          ${part.net.cut.map(edge=>line(edge)).join('')}${part.net.fold.map(edge=>line(edge,'fold')).join('')}
          ${part.net.labels.map(label=>label.leader?line(label.leader,'leader'):'').join('')}
          ${[...part.net.labels,...part.net.faces.flatMap(f=>f.labels)].map(l=>`<text class="net-label" x="${l.x}" y="${l.y+.65}">${esc(l.label)}</text>`).join('')}
        </g></g>`).join('')}
      ${line([12,height-15,62,height-15])}<text x="12" y="${height-10}" class="sheet-name">50 mm scale check • Print at actual size (100%)</text>`
    : `<g class="sheet-key"><text x="12" y="32">Cut the solid lines. Score the dashed lines, then fold with color facing out.</text>
      <text x="12" y="38">Glue tabs behind the edge with a matching number.</text>
      <text x="12" y="44">${'figure' in kit.plan?'Fold each part, glue matching numbers, then join parts in order.':'sculpture' in kit.plan?'Pre-fold each piece, then glue tabs to their matching numbers.':shell?'Start with the side walls, then close the shell.':'Match the A-labels to attach each part.'}</text></g>
      ${layout.guide[sheet-layout.sheets.length].map((part,i)=>{
        const box=(width-24)/2-5;
        const x=12+(i%2)*(width-24)/2, y=51+Math.floor(i/2)*61;
        return `<g transform="translate(${x},${y})"><rect width="${box}" height="52" rx="2" fill="#f5f0f9"/>
          <g class="guide-diagram" transform="translate(${box/2-22},3)">${illustration(kit,part).map(f=>polygon(f.points,f.color)).join('')}</g>
          <text x="4" y="37" class="guide-title">${part.id}. ${esc(part.part.name)}</text>
          <text x="4" y="45" class="sheet-name">${esc(instruction(part,shell))}</text></g>`;
      }).join('')}`;
  get('#print').innerHTML=`
    <div class="print-options">
      <div class="panel-heading"><span class="panel-icon">${icon('file')}</span><div><h2>Print kit</h2><p>${layout.sheets.length} cut sheets · ${layout.guide.length} assembly ${layout.guide.length===1?'page':'pages'}</p></div></div>
      <label for="format">Page size</label>
      <select id="format"><option value="a4" ${format==='a4'?'selected':''}>A4 (210 × 297 mm)</option><option value="letter" ${format==='letter'?'selected':''}>US Letter (8.5 × 11 in)</option></select>
      <p>Print at <strong>actual size (100%)</strong>. Use cardstock if your printer supports it.</p>
      <button class="primary" data-action="download" ${exporting?'disabled':''}>${icon('download')} ${exporting?'Preparing…':'Download PDF'}</button>
      ${printError?`<p role="alert" class="error">${esc(printError)}</p>`:''}
    </div>
    <div class="sheet-wrap"><svg class="sheet" role="img" aria-label="${cutSheet?'Cut sheet':'Illustrated assembly guide'} ${sheet+1}" viewBox="0 0 ${width} ${height}" style="aspect-ratio:${width}/${height}">
      <text x="12" y="12" class="sheet-kicker">FOLDFORM / ${cutSheet?'CUT SHEET':'ASSEMBLY GUIDE'}</text>
      <text x="12" y="23" class="sheet-title">${esc(kit.plan.title)}</text>
      ${pageBody}<text x="${width-12}" y="${height-10}" text-anchor="end" class="sheet-kicker">${paperName.toUpperCase()} · ${sheet+1} / ${total}</text>
    </svg></div>`;
}

function updateFoldLabels() {
  const solid=kit.parts[step];
  const scrub=get<HTMLInputElement>('#scrub');
  if (scrub && document.activeElement!==scrub) scrub.value=String(step+progress);
  get('#fold-step').textContent=`Step ${step+1} of ${kit.parts.length} · ${solid.part.name}`;
  get('#fold-note').textContent=progress<.58?'Score the creases and fold the panels.':instruction(solid,meshKit(kit.plan));
  get<HTMLButtonElement>('[data-action="prev"]').disabled=step===0&&progress===0;
  get<HTMLButtonElement>('[data-action="next"]').disabled=step===kit.parts.length-1&&progress===1;
  const play=get<HTMLButtonElement>('[data-action="play"]');
  const text=playing?'Pause folding':'Play folding';
  if (play.getAttribute('aria-label')!==text) {
    play.setAttribute('aria-label',text);
    play.title=text;
    play.innerHTML=icon(playing?'pause':'play');
  }
}

function renderView() {
  for (const tab of app.querySelectorAll<HTMLButtonElement>('[data-mode]')) tab.setAttribute('aria-pressed',String(tab.dataset.mode===mode));
  get('#viewer-label').textContent=mode==='model'?'Model workspace':mode==='fold'?'Folding sequence':'Print preview';
  const viewport=get('#scene'), overlay=get('#overlay'), printing=get('#print'), controls=get('#controls');
  viewport.hidden=mode==='print';
  overlay.hidden=mode==='print';
  printing.hidden=mode!=='print';
  get('.stage').classList.toggle('printing',mode==='print');
  if (mode==='print') {
    drawPrint();
    const layout=paginate(kit,format), count=layout.sheets.length+layout.guide.length;
    controls.innerHTML=`<span>${icon('file')} ${sheet<layout.sheets.length?'Cut pattern':'Assembly guide'}</span>
      <div class="pager"><button class="icon-button" data-action="prev-sheet" aria-label="Previous page" ${sheet===0?'disabled':''}>${icon('left')}</button>
      Sheet ${sheet+1} of ${count}<button class="icon-button" data-action="next-sheet" aria-label="Next page" ${sheet===count-1?'disabled':''}>${icon('right')}</button></div>`;
  } else {
    overlay.innerHTML=sceneFailed?`<div class="webgl-message">3D preview requires WebGL. The print kit is still available.</div>`:`
      <span class="stage-tag"><i></i>${mode==='model'?'ASSEMBLED MODEL':'FOLD & ASSEMBLE'}</span>
      <button class="icon-button reset" data-action="reset-view" title="Reset view" aria-label="Reset view">${icon('rotate')}</button>`;
    controls.innerHTML=mode==='model'?`<span>${icon('mouse')} Drag to rotate <i></i> Scroll to zoom</span><button class="quiet sequence-link" data-action="open-fold">${icon('play')} Fold sequence ${icon('right')}</button>`:`
      <div class="fold-actions"><button class="icon-button" data-action="prev" aria-label="Previous step">${icon('left')}</button><button class="icon-button play" data-action="play"></button><button class="icon-button" data-action="next" aria-label="Next step">${icon('right')}</button></div>
      <div class="fold-timeline"><input type="range" id="scrub" min="0" max="${kit.parts.length}" step=".01" value="${step+progress}" aria-label="Folding progress"><span id="fold-step"></span></div><span class="fold-note" id="fold-note"></span>`;
    if (mode==='fold') updateFoldLabels();
  }
  scene?.view(mode,step,progress);
}

function stopAnimation() {
  playing=false;
  cancelAnimationFrame(animation);
  last=0;
}
function setMode(next:Mode) {
  stopAnimation();
  mode=next;
  if (next==='print') printError='';
  renderView();
}

function useKit(next:Kit,sample:Sample|null) {
  kit=next; activeSample=sample; step=0; progress=0; sheet=0;
  stopAnimation();mode='model';
  renderDetails();
  renderView();
  scene?.load(kit);
}

function clearPhoto() {
  request?.abort();request=undefined;
  if (photo) URL.revokeObjectURL(photo.url);
  photo=null;phase=null;subjects=[];chosen=0;error='';
}
async function selectFile(file:File|undefined) {
  if (!file) return;
  clearPhoto();
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024) {
    error='Choose a JPG, PNG, or WebP photo under 12 MB.';
    renderSource();return;
  }
  photo={file,url:URL.createObjectURL(file)};
  renderSource();
  if (configured) await analyze(false);
}

async function analyze(generate:boolean) {
  if (!photo||phase) return;
  const body=new FormData();
  body.append('photo',photo.file);
  if (generate) body.append('subject',JSON.stringify(subjects[chosen]));
  const current=new AbortController();
  request=current;error='';phase=generate?'generate':'detect';renderSource();
  try {
    if (generate) {
      const {plan}=await fetchJson<{plan:unknown}>('generate',{method:'POST',body,signal:current.signal});
      if (request===current) useKit(buildKit(plan),null);
    } else {
      const result=await fetchJson<{subjects:Subject[]}>('subjects',{method:'POST',body,signal:current.signal});
      if (request===current) {subjects=result.subjects;chosen=0;}
    }
  } catch(e) {
    if (request===current) error=e instanceof Error?e.message:'Photo processing failed.';
  } finally {
    if (request===current) {request=undefined;phase=null;renderSource();}
  }
}

function move(value:number) {
  step=Math.min(kit.parts.length-1,Math.floor(value));
  progress=value-step;
  scene?.view(mode,step,progress);
  updateFoldLabels();
}

function tick(time:number) {
  if (!playing) return;
  const value=Math.min(kit.parts.length,step+progress+(last===0?0:(time-last)/1750));
  last=time;
  if (value>=kit.parts.length) stopAnimation();
  move(value);
  if (playing) animation=requestAnimationFrame(tick);
}

async function download() {
  if (exporting) return;
  const currentPlan=kit.plan, currentFormat=format;
  printError='';exporting=true;drawPrint();
  try {
    const response=await fetch(base+'api/pdf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan:currentPlan,format:currentFormat})});
    if (!response.ok) throw new Error('The PDF could not be prepared. Try again.');
    const url=URL.createObjectURL(await response.blob());
    const a=document.createElement('a');
    a.href=url;a.download=`${currentPlan.title.toLowerCase().replace(/[^a-z0-9]+/g,'-')||'foldform'}-${currentFormat}.pdf`;
    a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
  } catch (e) {printError=e instanceof Error?e.message:'The PDF download failed.';}
  finally {exporting=false;if(mode==='print') drawPrint();}
}

document.addEventListener('visibilitychange',()=>{
  if (document.hidden && playing) {stopAnimation();updateFoldLabels();}
});
app.addEventListener('click',event=>{
  const element=(event.target as Element).closest<HTMLButtonElement>('button');
  if (!element||element.disabled) return;
  const {sample,mode:next,action}=element.dataset;
  if (sample && Object.hasOwn(samples,sample)) {
    clearPhoto(); renderSource();
    useKit(buildKit(samples[sample as Sample].plan),sample as Sample);
    if (matchMedia('(max-width: 800px)').matches) get('.viewer').scrollIntoView({block:'start',behavior:'smooth'});
  }
  if (next) setMode(next as Mode);
  const dialog=get<HTMLDialogElement>('#help-dialog');
  if (element.id==='help') dialog.showModal();
  if (element.classList.contains('close')) dialog.close();
  switch(action) {
    case 'upload':get<HTMLInputElement>('#photo-input').click();break;
    case 'remove':clearPhoto();renderSource();break;
    case 'generate':void analyze(subjects.length>0);break;
    case 'reset-view':scene?.reset();break;
    case 'open-fold':setMode('fold');break;
    case 'open-print':setMode('print');if(matchMedia('(max-width: 800px)').matches)get('.viewer').scrollIntoView({block:'start'});break;
    case 'prev-sheet':sheet--;renderView();break;
    case 'next-sheet':sheet++;renderView();break;
    case 'download':void download();break;
    case 'prev':stopAnimation();move(progress>0?step:Math.max(0,step-1));break;
    case 'next':stopAnimation();move(Math.min(kit.parts.length,step+1));break;
    case 'play':
      if (playing) {stopAnimation();updateFoldLabels();}
      else {
        if (step+progress>=kit.parts.length) move(0);
        playing=true;updateFoldLabels();animation=requestAnimationFrame(tick);
      }
  }
});
app.addEventListener('change',event=>{
  const element=event.target as HTMLInputElement;
  if (element.id==='photo-input') void selectFile(element.files?.[0]);
  if (element.id==='subject') {chosen=Number(element.value);renderSource();get('#subject').focus();}
  if (element.id==='format') {format=element.value as Format;sheet=0;renderDetails();renderView();get('#format').focus();}
});
app.addEventListener('input',event=>{
  const element=event.target as HTMLInputElement;
  if (element.id==='scrub') {stopAnimation();move(Number(element.value));}
});
const source=get('#source');
source.addEventListener('dragover',event=>{if(event.dataTransfer?.types.includes('Files')){event.preventDefault();source.classList.add('dragging');}});
source.addEventListener('dragleave',event=>{if(!source.contains(event.relatedTarget as Node))source.classList.remove('dragging');});
source.addEventListener('drop',event=>{event.preventDefault();source.classList.remove('dragging');void selectFile(event.dataTransfer?.files[0]);});

renderSource();
renderDetails();
renderView();
