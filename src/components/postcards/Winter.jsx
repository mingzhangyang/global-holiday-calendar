import { Cottage, Pine, Sky, Snowfall } from './Details';

function SnowBanks() {
  return <>
    <path fill="var(--snow)" d="M0 168q175-40 260-28t171-4q114-23 209-3v35Z"/>
    <path fill="var(--far)" d="M80 168q82-22 162-20t119 20q195-43 279-16v16Z"/>
    <path fill="var(--hill)" d="M460 168q107-21 180-15v15ZM84 168q67-16 129 0Z"/>
  </>;
}

export function Lapland() {
  return <>
    <g className="aurora">
      <path fill="#45dfbd" opacity=".35" d="M122-65Q247 127 346 37T527-52L451-62Q272 178 122-65"/>
      <path fill="#85f6bd" opacity=".58" d="M177-37Q238 139 378 31T640 49V0Q554-50 412 24T177-37"/>
    </g>
    <Sky x={407} y={67} r={41} birds={false}/>
    <path fill="var(--far)" d="M58 162l121-50 43 7 82-69 89 78 46-22 79-54 122 72v44Z"/>
    <path fill="var(--snow)" d="M249 96l55-46 56 49-44-23 4 11-19-15-19 14 3-9Z"/>
    <path fill="var(--ridge)" d="M304 50l89 78 48-22-66 40-70-73 15 14-4-11 44 23Z"/>
    <path fill="var(--hill)" d="M71 164q102-56 213-37t212-11q63-31 144-18v70Z"/>
    {[197,216,237,270,309,332,356,392,406,428,533,557,582,620].map((x,i) =>
      <Pine key={x} x={x} y={143} size={.4 + i%4*.17}/>)}
    <path d="M503 90q-18-11-1-19t-10-18" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".65"/>
    <Cottage x={367} y={139} size={.64} snow/>
    <Cottage x={477} y={141} size={1.23} snow wall="#da4833"/>
    <SnowBanks/>
    <Pine x={253} y={161} size={1.25} snow/>
    <Pine x={577} y={164} size={1.6} snow/>
    <Pine x={613} y={171} size={1.14} snow/>
    <Snowfall/>
  </>;
}

function Lantern({ x, y, size }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path stroke="#9b4334" strokeWidth="2" d="M0-340V0M0 8v22"/>
    <ellipse fill="#d93226" rx="23" ry="19"/>
    <ellipse fill="#fd6337" rx="15" ry="19"/>
    <ellipse fill="#ff9c42" rx="7" ry="18"/>
    <path fill="#aa3827" d="M-9-16v-6H9v6ZM-9 16H9v6H-9Z"/>
    <path fill="#ffc249" d="M-10-16h20v3h-20zm0 29h20v3h-20zm7 13h6l2 13h-10Z"/>
  </g>;
}

function Pavilion({ x, y, size }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill="#a72e2a" d="M-32 0v-26h64V0Z"/>
    <path fill="#e44b2a" d="M-32 0v-23h37V0Z"/>
    <path stroke="var(--light)" strokeWidth="4" strokeDasharray="4 3" d="M-27-13H28M-27-7H28"/>
    <path fill="var(--ink)" d="M-54-35q9 16 54-20 45 36 54 20l-13 13h-82Z"/>
    <path fill="var(--hill)" d="M-54-35q9 16 54-20l-16 27Z"/>
    <path stroke="#ffb841" strokeWidth="3" d="M-44-24h88M0-52v-10"/>
  </g>;
}

export function NewYear() {
  return <>
    <Sky x={412} y={84} r={61} birds={false}/>
    {[[284,59,1],[530,35,.72],[347,29,.42]].map(([x,y,k]) =>
      <g key={x} transform={`translate(${x} ${y}) scale(${k})`}>
        {Array.from({length: 16}, (_, i) =>
          <path key={i} transform={`rotate(${i*22.5})`} stroke={i%2 ? '#ff9140' : '#f35338'} strokeWidth="2.5" strokeLinecap="round" d={i%2 ? 'M0-7v-15' : 'M0-14v-14m0-6v-2'}/>)}
      </g>)}
    <path fill="var(--far)" d="M118 155l121-67 68 30 84-30 55 38 123-67 71 44v65H118Z"/>
    <path fill="var(--ridge)" d="M93 156q127-85 254-22t293-44v78H93Z"/>
    <Pavilion x={337} y={148} size={.8}/>
    <Pavilion x={337} y={119} size={.6}/>
    <Pavilion x={337} y={98} size={.43}/>
    <Pavilion x={500} y={140} size={1.45}/>
    <Pavilion x={500} y={92} size={1.04}/>
    <Pavilion x={607} y={151} size={1.12}/>
    <path fill="var(--ink)" d="M0 168q140-6 186-33t130 8q106-22 234-8l90-16v49Z"/>
    <path d="M271 168q101-52 202-28t167 5v23Z" fill="#c83b26"/>
    <path d="M316 168q83-44 189-15t135-2" fill="none" stroke="#ffb538" strokeWidth="4"/>
    <Lantern x={182} y={54} size={.86}/>
    <Lantern x={219} y={83} size={.56}/>
    <Lantern x={581} y={38} size={.79}/>
    <Lantern x={621} y={65} size={1.12}/>
  </>;
}

export function Christmas() {
  return <>
    <Sky x={414} y={66} r={42} birds={false}/>
    <path fill="var(--far)" d="M84 164l137-88 81 47 52-36 60 30 106-83 120 68v66Z"/>
    <path fill="var(--hill)" d="M66 168q88-67 208-45t178-2q103-49 188-25v72Z"/>
    {[200,229,247,308,337,375,494,521,579,628].map((x,i) =>
      <Pine key={x} x={x} y={144} size={.52+i%3*.24} snow/>)}
    <g transform="translate(454 138)">
      <path fill="#f9cb82" d="M-18 0v-80h36V0Z"/>
      <path fill="#d46b39" d="M7 0v-79h12V0Z"/>
      <path fill="var(--ink)" d="M-24-76l24-55 24 55ZM-10-8v-26a10 10 0 0 1 20 0v26Z"/>
      <path fill="var(--snow)" d="M-24-76l24-55-15 55Z"/>
      <circle cy="-60" r="12" fill="#fff3bb" stroke="#8d3323" strokeWidth="3"/>
      <path d="M0-68v8l6 4" stroke="#8d3323" strokeWidth="2" fill="none"/>
    </g>
    {[264,315,367,409,493,576,630].map((x,i) =>
      <Cottage key={x} x={x} y={144} size={.7+i%3*.13} snow wall={i%2 ? '#f9ba69' : '#c03121'}/>)}
    <SnowBanks/>
    <Pine x={201} y={167} size={1.23} snow/>
    <Pine x={598} y={167} size={1.18} snow/>
    <g transform="translate(545 152)">
      <path fill="#095348" d="M-49 0l27-42h-16l23-34h-12L0-126l27 50H15l23 34H22L49 0Z"/>
      <path fill="#16745b" d="M-49 0l27-42h-16l23-34h-12L0-126V0Z"/>
      <path fill="#ffbc36" d="M0-139l4 10 11 1-9 7 3 11-9-6-9 6 3-11-9-7 11-1Z"/>
      <path d="M-18-91q17 17 35-3M-28-57q24 26 53-4m-65 47q29 21 73-12" fill="none" stroke="#ffe17b" strokeWidth="4" strokeDasharray="2 5" strokeLinecap="round"/>
      {[-24,-14,-7,10,20,28].map((cx,i) => <circle key={cx} cx={cx} cy={-27-i%3*20} r="4" fill={i%2 ? '#ff5842' : '#ffc443'}/>)}
    </g>
    <Snowfall/>
  </>;
}
