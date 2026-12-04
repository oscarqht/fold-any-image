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
    known.set('data:image/jpeg;base64,'+jpg.toString('base64'),{key,plan});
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
      const detected={label:photo.plan.title,box:[.09,.10,.92,.9]};
      result={subjects:photo.key==='fox'?[{label:'Foreground plants',box:[.02,.64,.32,.99]},detected]:[detected]};
    } else {
      if (!supplied.includes(photo.plan.title) || !system.content.includes('BUILD_CONNECTED_SHELL')) return res.sendStatus(422);
      const tryInvalid=photo.key==='camera'&&!supplied.includes('initial result did not pass validation');
      result=tryInvalid?{title:photo.plan.title,shell:{...photo.plan.shell,outline:[[0,0],[20,20],[0,20],[20,0]]}} : photo.plan;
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
