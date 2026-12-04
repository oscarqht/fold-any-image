const mount = (part,face,x=0,y=0,turn=0) => ({part,face,at:[x,y],turn});
const paint = (face,shape,color,x,y,w,h) => ({face,shape,color,at:[x,y],size:[w,h]});
const orange='#e59756', cream='#f8e4c8', dark='#482735';
const fox = {
  title:'Woodland Fox',
  parts:[
    {name:'Body',size:[39,33,74],color:orange,taper:[.94,.9],colors:{front:cream}},
    {name:'Head',size:[35,29,30],color:'#ec9a5a',taper:[1.03,.86],mount:mount(1,'top',0,-.92),
      marks:[paint('front','oval',dark,.23,.64,.105,.12),paint('front','oval',dark,.77,.64,.105,.12)]},
    {name:'Muzzle',size:[24,15,12],taper:[.62,.65],color:cream,mount:mount(2,'front',0,-.92),
      marks:[paint('top','oval',dark,.5,.5,.60,.53)]},
    {name:'Left ear',size:[12,20,13],taper:[.09,.12],color:'#cd6d50',shift:[-.28,0],mount:mount(2,'top',-.91,0),
      marks:[paint('front','diamond','#f9bc9b',.5,.41,.42,.50)]},
    {name:'Right ear',size:[12,20,13],taper:[.09,.12],color:'#cd6d50',shift:[.28,0],mount:mount(2,'top',.91,0),
      marks:[paint('front','diamond','#f9bc9b',.5,.41,.42,.50)]},
    ...[[-.9,-.9],[.9,-.9],[-.9,.9],[.9,.9]].map(([x,y],i)=>({
      name:['Front left paw','Front right paw','Rear left paw','Rear right paw'][i],
      size:[13,25,15],taper:[.8,.8],color:'#c97752',colors:{top:dark},mount:mount(1,'bottom',x,y),
    })),
    {name:'Tail',size:[24,32,19],color:'#cb6d4b',taper:[1.08,1.04],shift:[.25,-.15],mount:mount(1,'back',.4,.1)},
    {name:'Tail tip',size:[24,25,19],color:cream,taper:[.14,.2],shift:[.3,-.4],mount:mount(10,'top')},
  ],
};
const camera = {
  title:'Instant Camera',
  parts:[
    {name:'Camera body',size:[68,46,34],color:'#81cbb6',taper:[.96,1],
      colors:{front:'#a5dac7',top:'#e6f4df'},marks:[
        paint('front','rect','#295351',.5,.23,.79,.065),paint('front','rect','#264342',.78,.76,.21,.22),
        paint('front','rect','#eeeacb',.22,.77,.19,.19)]},
    {name:'Lens barrel',size:[31,10,27],color:'#273848',taper:[.90,.88],mount:mount(1,'front',0,.05),
      marks:[paint('top','oval','#739697',.5,.5,.77,.77),paint('top','oval','#141d35',.5,.5,.60,.60),
        paint('top','oval','#c0d6c8',.63,.34,.14,.11)]},
    {name:'Shutter button',size:[12,6,10],color:'#fa8e78',taper:[.76,.72],mount:mount(1,'top',-.7,.1)},
  ],
};
const red='#d55450', white='#f2e5cf';
const landmark = {
  title:'Coastal Lighthouse',
  parts:[
    {name:'Stone base',size:[47,13,47],color:'#687884',taper:[.85,.85]},
    ...[0,1,2,3,4].map(i=>{
      const w=38-i*3;
      return {name:'Tower band '+(i+1),size:[w,19,w],taper:[(w-3)/w,(w-3)/w],color:i%2?red:white,mount:mount(i+1,'top'),
        marks:i===0?[paint('front','rect','#586579',.5,.33,.28,.62)]:i%2===0?[paint('front','rect','#586579',.5,.59,.20,.33)]:[]};
    }),
    {name:'Lantern deck',size:[22,12,22],color:'#434b60',taper:[1.28,1.28],mount:mount(6,'top')},
    {name:'Lantern room',size:[27,16,27],color:'#303b4d',mount:mount(7,'top'),
      marks:['front','left','right','back'].map(f=>paint(f,'rect','#f4cb7e',.5,.52,.74,.7))},
    {name:'Roof',size:[26,18,26],taper:[.08,.08],color:red,mount:mount(8,'top')},
  ],
};
export const samples = {
  fox:{plan:fox,category:'Pet',image:'samples/fox.jpg',tone:'#efc9a5'},
  camera:{plan:camera,category:'Object',image:'samples/camera.jpg',tone:'#b6dfd2'},
  lighthouse:{plan:landmark,category:'Landmark',image:'samples/lighthouse.jpg',tone:'#c4d6eb'},
};
