import { Balloon, Cottage, Lake, Sail, Sky } from './Details';

function Blossoms({ x, y, size = 1 }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill="#633851" d="M-4 0v-23l-21-19 25 12 19-25-13 31L5 0Z"/>
    {[[0,-43,21],[-22,-39,14],[19,-41,16],[10,-57,15],[-14,-54,15],[3,-67,10],[-30,-49,9],[27,-50,9]].map(([cx,cy,r],i) =>
      <circle key={cx} cx={cx} cy={cy} r={r} fill={['#cf5273','#f48399','#ffa2b5','#ffd0c8'][i%4]}/>)}
    <path d="M-28-42l3-3m22-11 4-3m13 22 2-3m3-15 3 2m-39 11 3 2" stroke="#fff0df" strokeWidth="4" strokeLinecap="round"/>
  </g>;
}

export function Fuji() {
  return <>
    <Sky x={366} y={71} r={43}/>
    <path fill="var(--far)" d="M111 157l116-70 78 29 86-38 108 51 86-79 55 25v93Z"/>
    <path fill="var(--ridge)" d="M240 129q140-25 188-94h33q53 68 171 94Z"/>
    <path fill="var(--hill)" d="M437 46l15 12 14 60 69 8-44-47 82 38 59 12Q514 103 461 35Z"/>
    <path fill="var(--snow)" d="M378 79q34-22 50-44h33q23 28 53 46l-41-15 6 12-24-21-3 15-13-20-29 27 9-17Z"/>
    <Lake y={119}/>
    <path d="M145 124h495v10H145Z" fill="var(--ink)"/>
    {[235,309,383,457,531,605].map(x => <path key={x} d={`M${x} 130v34h8v-34`} fill="var(--ink)"/>)}
    <g transform="translate(322 101)">
      <path d="M0 21V0h155q13 0 32 17l-3 4Z" fill="#fff9e9"/>
      <path d="M1 16h178l6 3H1Z" fill="#e94739"/>
      <path stroke="var(--ink)" strokeWidth="7" strokeDasharray="9 4" d="M6 8h148"/>
      <path fill="var(--ink)" d="M158 4h8l11 8h-19Z"/>
      <path stroke="#9d9da5" d="M52 0v21M108 0v21"/>
    </g>
    <Blossoms x={220} y={144} size={.85}/>
    <Blossoms x={277} y={151} size={1.15}/>
    <Blossoms x={561} y={142} size={.94}/>
    <Blossoms x={620} y={156} size={1.84}/>
    <path fill="var(--ink)" d="M0 168q189-21 237-31t141 31Zm415 0q106-38 225-40v40Z"/>
    {[176,316,521,591,639].map((x,i) => <Blossoms key={x} x={x} y={193} size={.48+i*.11}/>)}
    <g fill="#ff8fa3" className="flurries">
      {Array.from({length:19}, (_,i) => <ellipse key={i} transform={`translate(${175+i*79%460} ${14+i*47%140}) rotate(${i*42})`} rx="3" ry="1.5"/>)}
    </g>
  </>;
}

function Windmill({ x, y, size }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill="#f5d38d" d="M-27 0l11-78h32L27 0Z"/>
    <path fill="#ae4d32" d="M0 0v-77h16L27 0Z"/>
    <path fill="var(--ink)" d="M-22-76l11-15h22l11 15ZM-17 0v-17a7 7 0 0 1 14 0V0ZM-27-35h54v4h-54Z"/>
    <path fill="var(--light)" d="M-11-52h6v10h-6zm19 0h6v10H8z"/>
    <g transform="translate(0 -73) rotate(31)">
      {[0,90,180,270].map(angle => <g key={angle} transform={`rotate(${angle})`}>
        <path d="M0 0v-62" stroke="var(--ink)" strokeWidth="4"/>
        <path d="M2-61h10v44H2Z" fill="#fdf4cd" stroke="var(--ink)" strokeWidth="2"/>
        <path stroke="var(--hill)" strokeDasharray="2 5" strokeWidth="10" d="M7-55v35"/>
      </g>)}
      <circle r="6" fill="#f98743"/>
    </g>
  </g>;
}

export function Holland() {
  return <>
    <Sky x={410} y={85}/>
    <Balloon x={303} y={50} size={.7}/>
    <path fill="var(--far)" d="M76 163q163-103 323-44t241-46v95Z"/>
    <Windmill x={356} y={128} size={.51}/>
    <Windmill x={512} y={132} size={.98}/>
    <Cottage x={573} y={135} size={.7}/>
    <Cottage x={621} y={134} size={.84}/>
    <path fill="var(--hill)" d="M0 168q116-6 230-46l410 10v36Z"/>
    <path fill="var(--water)" d="M40 168q193-42 364-40l-108 40Z"/>
    <g className="sunlit-fields">
      <path fill="#ffce48" d="M180 168l234-40h51l-93 40Zm394 0-98-39h24l140 32v7Z"/>
      <path fill="#f0674e" d="M284 168l151-40h15l-103 40Zm114 0 66-40h10l76 40Z"/>
      <path fill="#cf3c5a" d="M230 168l193-40h5l-154 40Zm248 0-10-40 57 40Z"/>
    </g>
    {Array.from({length: 25}, (_, i) =>
      <g key={i} transform={`translate(${i<10 ? 140+i*13 : 640-(i-10)*12} ${150+i*13%18}) scale(${.55+i%3*.18})`}>
        <path d="M0 23V0M0 16l-9-8m9 4 8-7" stroke="var(--ink)" strokeWidth="3"/>
        <path fill={['#eb425a','#ffb92c','#fc703f','#ff93a5'][i%4]} d="M-8-8l4 3 4-6 4 6 4-3Q9 5 0 6-9 5-8-8Z"/>
      </g>)}
  </>;
}

export function Paris() {
  return <>
    <Sky x={407} y={74} r={48}/>
    <Balloon x={310} y={52} size={1.06}/>
    <Balloon x={365} y={32} size={.53} color="#16777b"/>
    <path fill="var(--far)" d="M90 159q170-106 279-53t271-34v96Z"/>
    {[218,255,278,322,355,391,536,573,615].map((x,i) =>
      <g key={x} transform={`translate(${x} ${102-i%3*8})`}>
        <path fill={i%2 ? '#f6c781' : '#ffe4aa'} d="M-20 0h40v41h-40Z"/>
        <path fill="var(--hill)" d="M-22 0l6-8h31l7 8Z"/>
        <path stroke="var(--ink)" strokeDasharray="4 6" strokeWidth="6" d="M-17 8h36M-17 20h36"/>
      </g>)}
    <g transform="translate(473 8)" fill="var(--ink)">
      <path fillRule="evenodd" d="M-2 14h4Q6 93 37 126H22a22 22 0 0 0-44 0h-15Q-6 93-2 14Zm2 32-5 29H5Zm-6 34-5 15h22L6 80Z"/>
      <path d="M-1 0h2v13h-2zM-4 12h8v6h-8zM-12 74h24v5h-24zM-21 95h42v6h-42z"/>
      <path className="moonlight" stroke="#ffdf77" fill="none" strokeDasharray="1.5 2.5" strokeWidth="2"
        d="M-32 126Q-5 96 0 14 5 96 32 126M-19 98h38m-30-22h22"/>
      <path stroke="#ffc35f" strokeDasharray="1 3" d="M-19 98h38m-30-22h22"/>
    </g>
    <Lake y={130}/>
    <path fill="var(--hill)" d="M180 122h460v30h-61q-46-45-87 0h-16q-55-45-108 0h-20q-48-45-98 0h-70Z"/>
    <path stroke="var(--ink)" strokeWidth="4" d="M180 122h460"/>
    <Sail x={375} y={159} size={.68}/>
    <path fill="var(--ink)" d="M0 168q210-67 262-25l81 25Zm445 0q98-32 195-39v39Z"/>
    <Blossoms x={210} y={146} size={.85}/>
    <Blossoms x={259} y={158} size={.59}/>
    <Blossoms x={581} y={160} size={1.06}/>
    <Blossoms x={640} y={155} size={1.5}/>
  </>;
}
