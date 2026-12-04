const oval=(color,at,size)=>({shape:'oval',color,at,size});
const rect=(color,at,size)=>({shape:'rect',color,at,size});

export const shellFixtures={
  fox:{title:'Woodland fox',shell:{depth:12,color:'#c46a32',
    outline:[[0,0],[12,12],[23,17],[31,18],[32,30],[35,45],[28,57],[38,69],[44,61],[58,60],[64,69],[70,52],[76,43],[68,36],[61,35],[58,18],[63,5],[56,0]],
    marks:[oval('#f9e0bd',[.61,.61],[.18,.14]),oval('#3d2725',[.63,.72],[.06,.055]),oval('#3d2725',[.91,.62],[.07,.06])]}},
  camera:{title:'Retro camera',shell:{depth:12,color:'#3a3c41',
    outline:[[0,0],[65,0],[65,39],[41,39],[38,46],[24,46],[19,39],[0,39]],
    marks:[rect('#aaa29a',[.5,.78],[.94,.13]),oval('#b1a8a0',[.5,.45],[.43,.62]),oval('#252a30',[.5,.45],[.34,.48]),oval('#596373',[.5,.45],[.24,.33]),rect('#d1cdc1',[.82,.63],[.14,.12])]}},
  lighthouse:{title:'Coastal lighthouse',shell:{depth:10,color:'#e6d7bd',
    outline:[[0,0],[44,0],[44,7],[35,7],[31,56],[36,60],[36,68],[22,80],[8,68],[8,60],[13,56],[9,7],[0,7]],
    marks:[rect('#31515c',[.5,.805],[.43,.08]),rect('#b2543f',[.5,.53],[.43,.13]),rect('#50403b',[.5,.17],[.19,.19])]}},
  monkey:{title:'Plush monkey',shell:{depth:12,color:'#865543',
    outline:[[18,0],[10,7],[16,19],[2,37],[10,43],[20,36],[18,46],[6,49],[0,58],[5,68],[16,68],[32,81],[46,81],[62,68],[73,68],[78,58],[72,49],[60,46],[58,36],[68,43],[76,37],[61,19],[67,7],[59,0]],
    marks:[oval('#d8a47e',[.5,.37],[.43,.39]),oval('#e1ae85',[.5,.72],[.54,.41]),oval('#3a2524',[.385,.77],[.065,.078]),oval('#3a2524',[.615,.77],[.065,.078]),oval('#a56d57',[.5,.665],[.14,.07]),oval('#63443c',[.5,.59],[.18,.04])]}}
};

// A substitute test image: the original upload was not attached, only a screenshot of the failed attempt.
export const monkeyImage=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 480 480">
  <defs><radialGradient id="fur" cx=".36" cy=".28" r=".76"><stop stop-color="#ae806b"/><stop offset="1" stop-color="#694238"/></radialGradient></defs>
  <rect width="480" height="480" fill="#efe5d8"/><ellipse cx="240" cy="422" rx="137" ry="20" fill="#c7b5a8"/>
  <g fill="url(#fur)"><ellipse cx="240" cy="321" rx="86" ry="98"/><ellipse cx="145" cy="311" rx="33" ry="71" transform="rotate(30 145 311)"/><ellipse cx="335" cy="311" rx="33" ry="71" transform="rotate(-30 335 311)"/>
  <ellipse cx="177" cy="388" rx="47" ry="37"/><ellipse cx="303" cy="388" rx="47" ry="37"/><circle cx="126" cy="178" r="46"/><circle cx="354" cy="178" r="46"/><ellipse cx="240" cy="175" rx="109" ry="112"/></g>
  <g fill="#daae8e"><circle cx="126" cy="181" r="28"/><circle cx="354" cy="181" r="28"/><ellipse cx="240" cy="325" rx="57" ry="66"/><ellipse cx="240" cy="181" rx="81" ry="78"/></g>
  <ellipse cx="240" cy="214" rx="51" ry="35" fill="#e6bea0"/><ellipse cx="240" cy="199" rx="15" ry="9" fill="#8c6156"/><path d="M224 224q16 12 32 0" fill="none" stroke="#694238" stroke-width="4" stroke-linecap="round"/>
  <g fill="#302220"><circle cx="209" cy="161" r="9"/><circle cx="271" cy="161" r="9"/></g><g fill="#fff6e9"><circle cx="207" cy="158" r="2.8"/><circle cx="269" cy="158" r="2.8"/></g>
</svg>`);
