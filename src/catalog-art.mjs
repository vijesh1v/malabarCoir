import { catalog } from './catalog.mjs';

const colors=[
  ['#e7ead9','#ae7447','#6a422c'],['#f0e0ce','#b27f54','#533826'],
  ['#e6dfd2','#c39565','#6f4c35'],['#e7ebe4','#987554','#614832'],
  ['#f0e9d3','#bf945c','#715133'],['#e6e4d7','#a77e66','#523c35']
];
const shapes={
  block:'<path d="M81 89l43-33h113l34 28-46 34H81Z"/><path d="M81 89l144 1 46-6v53l-46 29H81Z"/><path fill="none" d="M225 91v75"/>',
  peat:'<path d="M72 103l51-31h134l21 26-53 31H72Z"/><path d="M72 103l153-5h53v39l-53 27H72Z"/><path fill="none" d="M225 98v66"/>',
  disc:'<ellipse cx="133" cy="125" rx="57" ry="26"/><ellipse cx="178" cy="137" rx="55" ry="28"/><ellipse cx="224" cy="104" rx="55" ry="29"/>',
  slab:'<path d="M49 94l37-31h193l37 21-35 35H49Z"/><path d="M49 94h230l37-10v45l-35 22H49Z"/><path fill="none" d="M280 96v55M96 83h136" stroke-dasharray="9 11"/>',
  mat:'<path d="M91 64h182l26 84H62Z"/><path fill="none" d="M105 75h153l17 60H85Z"/>',
  welcome:'<path d="M91 64h182l26 84H62Z"/><path fill="none" d="M105 75h153l17 60H85Z"/><text x="180" y="114" text-anchor="middle" font-size="23" font-family="Georgia" fill="#35271d" stroke="none">WELCOME</text>',
  moon:'<path d="M66 145c0-112 228-112 228 0Z"/><path d="M84 132c21-78 172-78 192 0Z"/>',
  oval:'<ellipse cx="180" cy="105" rx="115" ry="50"/><g fill="none"><ellipse cx="180" cy="105" rx="103" ry="40"/><ellipse cx="180" cy="105" rx="88" ry="31"/><ellipse cx="180" cy="105" rx="72" ry="22"/></g>',
  mesh:'<path fill="url(#lattice)" d="M76 66h201l27 81H53Z"/><ellipse cx="273" cy="105" rx="27" ry="44"/><ellipse cx="273" cy="105" rx="10" ry="23"/>',
  log:'<path d="M66 132V97l168-43q48-11 56 21 9 27-22 40l-167 46Z"/><ellipse cx="91" cy="129" rx="32" ry="34"/><path fill="none" d="M123 103l139-39M127 126l149-40M158 91l20 52M209 78l20 51M253 64l19 49"/>',
  pot:'<path d="M111 74l23 82q46 19 92 0l23-82Z"/><ellipse cx="180" cy="75" rx="69" ry="23"/><ellipse cx="180" cy="77" rx="52" ry="13"/>',
  basket:'<path d="M93 84q11 79 87 82 76-3 87-82Z"/><ellipse cx="180" cy="84" rx="87" ry="28"/><ellipse cx="180" cy="84" rx="68" ry="15"/>',
  pole:'<path d="M187 168l51-119 7 3-50 118Z"/><path d="M150 157l55-117 31 12-54 119Z"/><path d="M121 160l-5-102 9-1 7 103Z"/><path d="M99 145L92 49l28-3 9 96Z"/>',
  coil:'<ellipse cx="176" cy="111" rx="103" ry="55"/><g fill="none"><ellipse cx="176" cy="116" rx="87" ry="44"/><ellipse cx="176" cy="108" rx="70" ry="34"/><ellipse cx="176" cy="101" rx="48" ry="22"/><path d="M223 100q60 4 68 39t29 26"/></g>',
  roll:'<path d="M58 126l62-70h150v76l-67 33H58Z"/><path d="M119 57h153q29 11 29 38t-29 37H119Z"/><ellipse cx="270" cy="95" rx="29" ry="37"/><ellipse cx="270" cy="95" rx="15" ry="22"/>',
  pad:'<path d="M73 101l39-38h160l24 41-43 40H75Z"/><path d="M73 104h179l44-1v23l-43 35H75Z"/><path fill="none" d="M77 143h173l42-29M252 106v53"/>',
  seat:'<path d="M105 74q18-24 48-11 27 13 56 0 30-13 48 11l31 72q-12 25-40 23H115q-31-1-43-25Z"/><path fill="none" d="M120 86q60 19 120 0l21 54H98Z"/>',
  ring:'<path fill-rule="evenodd" d="M70 109a110 56 0 1 0 220 0 110 56 0 1 0-220 0Zm92 0a18 10 0 1 1 36 0 18 10 0 1 1-36 0Z"/><path fill="none" d="M162 109H70"/>',
  bale:'<rect x="82" y="61" width="196" height="98" rx="19"/><path fill="none" d="M130 62v95m97-95v95M92 87h176M91 129h175"/>',
  fiber:'<path d="M82 148q40-139 191-70-25 74-191 70Z"/><path fill="none" d="M90 145Q161 60 265 84M102 148Q200 94 263 92M94 144Q173 76 255 77"/>',
  brush:'<path d="M80 139l97-35 15 8-100 42q-17 6-12-15Z"/><g transform="rotate(-23 222 100)"><rect x="168" y="68" width="111" height="62" rx="25"/><path fill="none" d="M178 87h91M177 102h93M182 116h84"/></g>',
  scrub:'<path d="M116 110q5-33 64-33t64 33v26q-7 30-64 30t-64-30Z"/><ellipse cx="180" cy="111" rx="64" ry="29"/><path d="M152 101l11-32q-9-20 17-20t17 20l11 32q-28 15-56 0Z"/>'
};
const art = new Map(catalog.map((p,i)=>{
  const [paper,coir,ink]=colors[i%colors.length];
  const silhouette=shapes[p.sku==='IND-BR-WOK-03'?'scrub':p.image];
  const body=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 202">
<defs><pattern id="weave" width="8" height="6" patternUnits="userSpaceOnUse"><rect width="8" height="6" fill="${coir}"/><path d="M-2 5L4 1m1 6 5-4" stroke="${ink}" opacity=".42" stroke-width=".8"/></pattern><pattern id="lattice" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="${paper}"/><path d="M0 5h10M5 0v10" stroke="${coir}" stroke-width="2.8"/></pattern></defs>
<rect width="360" height="202" fill="${paper}"/><circle cx="289" cy="51" r="87" fill="#fff" opacity=".22"/><ellipse cx="181" cy="156" rx="117" ry="21" fill="${ink}" opacity=".14"/><g fill="url(#weave)" stroke="${ink}" stroke-width="2.2" stroke-linejoin="round" transform="rotate(${i%5-2} 180 104)">${silhouette}</g>
<text x="18" y="185" font-size="9" letter-spacing="1.2" font-family="sans-serif" fill="${ink}">${p.sku??'COIR MATERIAL STUDY'}</text></svg>`;
  return [p.id,Buffer.from(body)];
}));
export const sampleArt = id => art.get(id);
