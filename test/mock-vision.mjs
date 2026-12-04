import express from 'express';
import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {samples} from '../src/samples.mjs';
import {monkeyImage,shellFixtures} from './shell-fixtures.mjs';

export async function mockVision({port=0,delay=0}={}) {
  const app=express();
  app.use(express.json({limit:'5mb'}));
  const known=new Map();
  for (const [key,plan] of Object.entries(shellFixtures)) {
    const data=key==='monkey'?await sharp(monkeyImage).png().toBuffer():await readFile(new URL('../public/'+samples[key].image,import.meta.url));
    const jpg=await sharp(data,{limitInputPixels:30_000_000}).rotate()
      .resize({width:1440,height:1440,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'})
      .jpeg({quality:87}).toBuffer();
    const color=plan.shell.color;
    const outline={fox:[[150,460],[240,240],[420,310],[650,340],[850,470],[770,650],[650,770],[390,790],[220,660]],
      camera:[[200,200],[790,200],[840,260],[840,740],[790,800],[200,800],[150,740],[150,260]],
      lighthouse:[[330,140],[670,140],[740,330],[650,740],[740,900],[260,900],[350,740],[260,330]],
      monkey:[[460,145],[620,180],[725,310],[720,485],[805,675],[750,845],[585,905],[345,900],[210,790],[235,590],[320,470],[290,320],[360,200]]}[key];
    const features={fox:[[320,440,.58,.30,'#c07442'],[510,480,.37,.36],[680,520,.30,.35],[425,660,.48,.27]],
      camera:[[340,360,.34,.37],[640,360,.34,.37],[485,490,.74,.36,'#393638'],[510,650,.36,.39]],
      lighthouse:[[500,250,.58,.35,'#293449'],[516,420,.43,.34],[492,620,.48,.49],[460,818,.35,.48]],
      monkey:[[462,350,.73,.24,'#d38b57'],[565,280,.47,.44,'#b7783f'],[462,576,.54,.40,'#f1d9a6'],[652,620,.41,.27],[340,772,.52,.23],[620,788,.50,.30]]}[key];
    const xs=outline.map(p=>p[0]),ys=outline.map(p=>p[1]);
    const [x0,y0,x1,y1]=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],w=x1-x0,h=y1-y0,cx=(x0+x1)/2;
    const parts=[
      {name:'Body',shape:'cylinder',segments:8,size:[60,52,48],taper:[.8,.8],color,decals:[{shape:'oval',at:[.5,.45],size:[.6,.8],color:'#f2e4c6'}]},
      {name:'Head',shape:'ball',segments:8,size:[56,48,48],color:'#f1ede4',colors:{top:color},attach:{parent:0,side:'top',embed:.12},
        decals:[{shape:'oval',at:[.38,.58],size:[.1,.12],color:'#1d1a17'},{shape:'oval',at:[.62,.58],size:[.1,.12],color:'#1d1a17'}]},
      {name:'Snout',shape:'ball',segments:6,size:[20,16,18],color:'#d98a5a',attach:{parent:1,side:'front',at:[0,-.3],embed:.3}},
      {name:'Arm',shape:'cylinder',segments:6,size:[13,32,13],color,mirror:true,attach:{parent:0,side:'left',at:[0,.5],droop:60,lean:30}},
      {name:'Paw',shape:'ball',segments:6,size:[13,10,13],color:'#2b2522',mirror:true,attach:{parent:3,side:'end',embed:.2}}];
    known.set('data:image/jpeg;base64,'+jpg.toString('base64'),{key,outline,plan:{title:plan.title,subject:plan.title,parts}});
  }
  const calls=[];
  app.post('/v1/chat/completions',async(req,res)=>{
    const [system,user]=req.body.messages??[];
    const photo=known.get(user?.content?.find(item=>item.type==='image_url')?.image_url?.url);
    if (!photo || req.body.model!=='fixture-vision' || req.get('authorization')!=='Bearer fixture-key') return res.sendStatus(400);
    const select=system.content.includes('DETECT_SUBJECTS');
    const supplied=user.content.find(c=>c.type==='text')?.text??'';
    calls.push({key:photo.key,select,supplied});
    if (delay) await new Promise(resolve=>setTimeout(resolve,delay));
    let result;
    if (select) {
      const trace=photo.outline;
      const xs=trace.map(p=>p[0]/1000),ys=trace.map(p=>p[1]/1000);
      const detected={label:photo.plan.title,box:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
      result={subjects:photo.key==='fox'?[{label:'Foreground plants',box:[.02,.64,.32,.99]},detected]:[detected]};
    } else {
      if (!supplied.includes(photo.plan.title) || !system.content.includes('BUILD_PAPER_FIGURE')) return res.sendStatus(422);
      const tryInvalid=photo.key==='camera'&&!supplied.includes('initial result did not pass validation');
      result=tryInvalid?{...photo.plan,parts:[]} : photo.plan;
    }
    res.json({choices:[{message:{content:JSON.stringify(result)}}]});
  });
  const server=app.listen(port,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  return {url:`http://127.0.0.1:${server.address().port}/v1`,close:()=>server.close(),calls};
}

if (process.argv.includes('--serve')) {
  const server=await mockVision({port:4181,delay:1500});
  console.log('Sample verification provider',server.url);
}
