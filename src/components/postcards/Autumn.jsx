import { Lake, Pine, Sky } from './Details';

function Maple({ x, y, size, leaves }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill={leaves} d="M-8-20q-42 0-26-29-8-14 9-24-2-18 13-17 15-27 29 2 17-1 12 19 15 7 7 21 11 30-24 29Z"/>
    <path fill="#8c2936" opacity=".4" d="M0-24q21-28 17-64 17-1 12 19 15 7 7 21 11 30-24 29Z"/>
    <path fill="var(--ink)" d="M-4 0v-26l-21-25 22 16 3-44 3 38 17-21L4-29V0Z"/>
    <path d="M-19-73l1 3m-8 7 2 2m21-25 2 2m11 20 3-3m14 23-3 3" stroke="#ffcf6c" strokeWidth="4" strokeLinecap="round"/>
  </g>;
}

export function Rockies() {
  return <>
    <Sky x={381} y={65} r={46}/>
    <path fill="var(--far)" d="M93 153l138-83 71 37 74-42 125 52 139-65v116Z"/>
    <path fill="var(--ridge)" d="M166 146l132-99 70 64 91-88 38 39 14-6 87 78Z"/>
    <path fill="var(--hill)" d="M220 128l78-81-21 55 33-29 32 48 40-7 77-91-29 71 36-38 51 59Z"/>
    <path fill="var(--snow)" d="M247 85l51-38 45 41-35-19 7 13-20-15-31 27 13-19Zm152-4 60-58 38 39 14-6 28 25-32-12-8 9-29-31 3 15-16-14-24 32 4-19Z"/>
    <Lake y={116}/>
    <path fill="var(--ink)" d="M0 168q141-45 208-47t151 15l-64 6 96 26Zm423 0 89-36-45-3 173-29v68Z"/>
    {[224,249,283,302,486,518,554,591].map((x,i) =>
      <Pine key={x} x={x} y={135} size={.48+i%3*.21}/>)}
    <Maple x={202} y={164} size={.8} leaves="#ef622c"/>
    <Maple x={269} y={168} size={.53} leaves="#ffaf32"/>
    <Maple x={617} y={161} size={1.42} leaves="#cb3928"/>
    <Maple x={547} y={161} size={.94} leaves="#e96022"/>
    <Maple x={499} y={169} size={.6} leaves="#ffad23"/>
    <path fill="#dc4223" d="M354 133q38 10 81 0-8 14-20 14h-41q-12 0-20-14Z"/>
    <path d="M378 152h40m-17-25-18 23" stroke="var(--ink)" strokeWidth="3"/>
    <path d="M176 161q75-22 147 0t224-4l93-22v33H128Z" fill="#b53d23"/>
  </>;
}

function Caravan({ x, y, size }) {
  return <g fill="var(--ink)" transform={`translate(${x} ${y}) scale(${size})`}>
    <path d="M-31-17q-5-16 7-21 5-1 9-10 7-9 17 5t17-2l6-14 6-1 9 6-2 4-9-1q0 29-19 27l5 24h-5L2-22h-18l-9 22h-5l4-12 4-17Z"/>
    <path d="M-12-26l7 26h-4l-9-25M7-24 0 0h-4l5-25"/>
    <path d="M-21-39q9 7 27 1v8h-27Z" fill="#d75024"/>
  </g>;
}

export function Giza() {
  return <>
    <Sky x={413} y={80} r={62}/>
    <path fill="var(--far)" d="M84 151q125-78 248-32t308-59v108Z"/>
    <g className="sunlit-fields">
      <path fill="#d6843d" d="M130 143 252 79l88 63Zm121-16L354 57l115 70Z"/>
      <path fill="var(--ridge)" d="M252 79l88 63h-66Zm102-22 115 70h-87Z"/>
      <path fill="#efae4d" d="M371 126 509 20l123 108Z"/>
      <path fill="var(--hill)" d="M509 20l123 108-151-2Z"/>
      <path fill="#ffe5a2" d="M476 45l33-25-8 29-7-4-7 4Z"/>
      <path d="M401 113h32m13-23h17m-4-22h9m-32 37h43m17-21h25m-10 14h30m-26 12h54" stroke="#a04e28" opacity=".38" strokeWidth="3"/>
      <path fill="#ef9850" d="M0 168q178-77 421-48 168 15 219-11v59Z"/>
      <path fill="#ffd279" d="M49 168q216-73 399-25t192-31v56Z"/>
      <path d="M174 147q34-11 78-11m22-8h47m196 20q46 0 72-10" stroke="#be6a39" strokeWidth="2" fill="none"/>
    </g>
    <Caravan x={314} y={149} size={.39}/>
    <Caravan x={357} y={141} size={.49}/>
    <Caravan x={410} y={139} size={.61}/>
    <path fill="var(--ink)" d="M130 168q119 0 202-28 56-14 159 8 62 8 149-30v50Z"/>
    <path fill="var(--ridge)" d="M272 168q87-40 172-18t196-6v24Z"/>
    <path d="M560 168q45-19 80-62v62Z" fill="var(--ink)"/>
  </>;
}

function Marigold({ x, y, size }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    {Array.from({length:9}, (_,i) => <ellipse key={i} transform={`rotate(${i*40})`} cy="-10" rx="7" ry="11" fill="#ffad16"/>)}
    <circle r="12" fill="#f25a18"/>
    <circle r="7" fill="none" stroke="#ffcd36" strokeWidth="4" strokeDasharray="3 2"/>
  </g>;
}

export function Mexico() {
  return <>
    <Sky x={360} y={86} r={50} birds={false}/>
    <path d="M102 156 254 68l94 54 70-49 132 45 90-44v94Z" fill="var(--far)"/>
    <path d="M128 159q88-70 197-39t315-22v70Z" fill="var(--ridge)"/>
    {[222,263,304,340,378,539,574,616].map((x,i) =>
      <g key={x} transform={`translate(${x} ${114-i%3*13})`}>
        <path fill={['#cb4362','#ffa83d','#a7487a'][i%3]} d="M-21 0h45v52h-45Z"/>
        <path stroke="var(--light)" strokeDasharray="6 7" strokeWidth="9" d="M-15 14h33m-33 17h33"/>
      </g>)}
    <path fill="#ea7040" d="M398 142v-40a46 46 0 0 1 92 0v40Z"/>
    <path fill="#ffc147" d="M398 100q44-75 92 0Z"/>
    {[409,487].map(x =>
      <g key={x} transform={`translate(${x} 140)`}>
        <path fill="#f97d38" d="M-16 0v-75h32V0Z"/>
        <path fill="#ffbe52" d="M-16 0v-75h18V0Z"/>
        <path fill="var(--ink)" d="M-18-75q0-16 18-27 18 11 18 27ZM-7-47v-13a7 7 0 0 1 14 0v13Z"/>
        <path stroke="#ffe78a" strokeWidth="3" d="M-18-41h36M0-100v-13m-5 5H5"/>
      </g>)}
    <path fill="var(--ink)" d="M0 168q202-47 307-29t333-25v54Z"/>
    <path fill="none" stroke="var(--ink)" strokeWidth="2" d="M98-21Q300 53 450-7q125 51 190 4"/>
    {[169,209,249,289,329,369,409,470,508,547,586,624].map((x,i) =>
      <g key={x} transform={`translate(${x} ${[2,9,14,16,15,11,3,1,11,17,17,7][i]}) rotate(${[12,8,5,0,-4,-10,-14,15,11,3,-6,-20][i]})`}>
        <path fill={['#e53368','#009d95','#fc9221','#913483'][i%4]} fillRule="evenodd"
          d="M-15 0h30v24l-5 5-5-5-5 6-5-6-5 5-5-5ZM0 5l-5 7 5 7 5-7Zm-11 3v6h3V8Zm19 0v6h3V8Z"/>
      </g>)}
    {[251,274,526,550,590].map((x,i) => <g key={x} transform={`translate(${x} ${118-i%3*14})`}>
      <circle cy="-9" r="17" fill="#ffbb3c" opacity=".22"/>
      <path fill="#fff1a2" d="M-6 40V0H6v40Zm6-41q-10-3 1-19 9 16-1 19Z"/>
    </g>)}
    {[173,206,236,261,294,331,380,450,490,523,559,597,628].map((x,i) =>
      <Marigold key={x} x={x} y={152+i%3*4} size={.66+i%4*.19}/>)}
  </>;
}
