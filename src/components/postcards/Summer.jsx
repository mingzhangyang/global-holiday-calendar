import { Cottage, Lake, Sail, Sky } from './Details';

function Dome({ x, y, size }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill="var(--snow)" d="M-30 0v-54h60V0Z"/>
    <path fill="#93c6da" d="M11 0v-54h19V0Z"/>
    <path fill="#17579e" d="M-33-54a33 33 0 0 1 66 0ZM-16 0v-24a9 9 0 0 1 18 0V0Zm34-18v-13h6v13Z"/>
    <path fill="#298cd0" d="M-33-54a33 33 0 0 1 33-33q15 4 15 33Z"/>
    <path stroke="#105990" strokeWidth="3" d="M0-87v-16m-6 6H6"/>
  </g>;
}

export function Aegean() {
  return <>
    <Sky x={358} y={69} r={45}/>
    <path fill="var(--far)" d="M120 141l115-51 48-2 49 21 142-12 97-43 69-16v109Z"/>
    <path fill="var(--ridge)" d="M193 128l62-19 23-12 89 17 54-8 50-30 99 6v40Z"/>
    <Lake y={114}/>
    <Sail x={350} y={150} size={1.06}/>
    <Sail x={409} y={134} size={.48}/>
    <path fill="var(--ink)" d="M0 168q167-40 217-33l82 33Zm390 0 101-71 149-55v126Z"/>
    <Dome x={590} y={112} size={.99}/>
    <Dome x={476} y={146} size={.64}/>
    {[437,496,544,597,641].map((x,i) =>
      <g key={x} transform={`translate(${x} ${149-i*16})`}>
        <path d="M-27 0h60v80h-60Z" fill="var(--snow)"/>
        <path d="M11 0h22v80H11Z" fill="#92c6d8"/>
        <path d="M-21 8h9v14h-9zm16 0h9v14h-9zm24 0h8v14h-8z" fill="#16538d"/>
        <path d="M-29 0h63" stroke="#fffef1" strokeWidth="4"/>
      </g>)}
    <Dome x={545} y={179} size={1.22}/>
    {[[169,158,6],[232,163,5],[586,154,6],[622,129,6],[637,69,4]].map(([x,y,r]) =>
      <g key={x} transform={`translate(${x} ${y})`}>
        <circle r={r*4} fill="var(--ink)"/>
        {Array.from({length:16}, (_,i) =>
          <circle key={i} cx={i*13%48-23} cy={i*23%37-24} r={r+i%4} fill={['#ca2c62','#ff8191','#f54471'][i%3]}/>)}
      </g>)}
  </>;
}

function Palm({ x, y, size }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill="var(--ink)" d="M-8 0Q-1-86-31-115 5-97 8 0Z"/>
    <g transform="translate(-28 -109)">
      {[-126,-80,-34,18,70,110].map((a,i) =>
        <path key={a} transform={`rotate(${a})`} fill={i%2 ? 'var(--hill)' : 'var(--ink)'}
          d="M0 0Q31-44 65-18L44-17l-7 7 1-7-9 10-1-6-7 9-1-6Z"/>)}
    </g>
  </g>;
}

export function Rio() {
  return <>
    <Sky x={407} y={64} r={53}/>
    <path fill="var(--far)" d="M100 156q129-114 201-63t140-16q47-46 80 5l119-40v114Z"/>
    <path fill="var(--ridge)" d="M146 146q86-88 173-45t112 2q36-19 45-45t33-26q24 0 38 44t93 27v28Z"/>
    <path fill="var(--hill)" d="M360 126q101-12 119-55t30-39q-15 37-6 60l25-33 37 58 75-4v20Z"/>
    <path stroke="var(--ink)" fill="none" d="M247 90q117 9 258-59"/>
    <g transform="translate(362 79) rotate(-12)">
      <path stroke="var(--ink)" d="M0-1V9"/>
      <rect x="-9" y="8" width="18" height="11" rx="3" fill="#db4931"/>
      <path stroke="#fff0c0" strokeWidth="4" strokeDasharray="3 2" d="M-7 12H7"/>
    </g>
    <Lake y={118}/>
    <Sail x={400} y={143} size={.61}/>
    <g className="sunlit-fields">
      <path fill="#fff8db" d="M0 168q171-45 265-25t236-6q102-28 139-15v46Z"/>
      <path fill="#ffc565" d="M0 168q171-39 265-19t236-5q102-28 139-15v39Z"/>
    </g>
    <Palm x={259} y={166} size={.76}/>
    <Palm x={617} y={168} size={1.14}/>
    <Palm x={567} y={176} size={.58}/>
    <path stroke="#84332e" strokeWidth="3" d="M496 120l12 48"/>
    <g transform="translate(496 120) rotate(-15)">
      <path fill="#f25031" d="M-42 20Q0-20 42 20Z"/>
      <path fill="#fffada" d="M-26 20Q-14-5 0 0L-11 20ZM26 20Q14-5 0 0L11 20Z"/>
    </g>
    <path d="M40 168q98-17 146-11t103 11Zm478 0q69-29 122-18v18Z" fill="var(--ink)"/>
  </>;
}

function Cypress({ x, y, size }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill="var(--ink)" d="M-2 0v-8Q-19-12 0-90 19-12 2-8v8Z"/>
    <path fill="var(--hill)" d="M-2-8Q-19-12 0-90Z"/>
  </g>;
}

export function Tuscany() {
  return <>
    <Sky x={370} y={74} r={54}/>
    <path fill="var(--far)" d="M95 149 238 81l53 17 55-14 162 31 132-79v132H95Z"/>
    <path fill="var(--ridge)" d="M80 168q129-81 271-67t289-32v99Z"/>
    <Cypress x={422} y={115} size={.88}/>
    <Cypress x={401} y={115} size={.64}/>
    <Cypress x={573} y={119} size={1.19}/>
    <Cypress x={594} y={117} size={.82}/>
    <Cottage x={512} y={108} size={1.28} wall="#ffd992"/>
    <Cottage x={462} y={111} size={.8} wall="#fbb65a"/>
    <g className="sunlit-fields">
      <path fill="#eba649" d="M0 168q174-41 309-50t331-8v58Z"/>
      <path fill="var(--hill)" d="M359 168q193-64 281-65v65Z"/>
      <path d="M445 168q52-31 139-54m-72 54 83-48m-15 48 48-57" stroke="#e5b546" strokeWidth="8" fill="none"/>
      <path fill="var(--hill)" d="M0 168q191-70 372-24l99 24Z"/>
      <path fill="#ffecab" d="M448 110c-222 19 86 23-89 58h-73c240-32-75-46 162-58"/>
    </g>
    {[315,338,362,386,420].map((x,i) =>
      <Cypress key={x} x={x} y={120+i*5} size={.23+.08*i}/>)}
    <Cypress x={229} y={152} size={.87}/>
    <Cypress x={201} y={149} size={.63}/>
    <path fill="var(--ink)" d="M34 168q167-53 304 0Zm391 0q165-13 215-36v36Z"/>
    {[183,244,539,618].map(x => <g key={x} transform={`translate(${x} 155)`}>
      <circle r="13" fill="#ffbe2d"/><circle r="7" fill="#8b4127"/>
    </g>)}
  </>;
}
