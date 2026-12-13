// Artwork uses a 640 × 168 canvas anchored at the bottom right.
// Coordinates for buildings and trees refer to their baseline.
export function Sky({ x = 393, y = 74, r = 50, birds = true }) {
  return <>
    <g className="sunlight">
      <circle cx={x} cy={y} r={r + 8} fill="#fff6ce" opacity=".35" />
      <circle cx={x} cy={y} r={r} fill="var(--sun)" />
      <path fill="#fff6ce" opacity=".25" d={`M${x-r} ${y}a${r} ${r} 0 0 0 ${r*2} 0Z`} />
      {birds && <g fill="none" stroke="var(--ink)" strokeWidth="1.8" strokeLinecap="round">
        <path d="M230 41q6-1 10 4 3-7 10-8m7-9q4-1 6 2 2-4 6-5m-61 26q4 0 6 3 2-4 6-5"/>
      </g>}
    </g>
    <g className="moonlight" fill="#fff6cf">
      <circle cx={x} cy={y-16} r="32" opacity=".08" />
      <circle cx={x} cy={y-16} r="24" opacity=".12" />
      <circle cx={x} cy={y-16} r="18" />
      {Array.from({ length: 45 }, (_, i) =>
        <circle key={i} cx={112 + i * 83 % 527} cy={9 + i * 43 % 94} r={i%3 * .43 + .45} />)}
      <path d="M226 21l1 6 5 1-5 1-1 6-1-6-5-1 5-1zm322 11 1 5 4 1-4 1-1 5-1-5-4-1 4-1z"/>
    </g>
    <g className="cloud-bank" fill="#fffef1">
      {[[127,88,.8],[294,56,.55],[516,42,.85],[404,85,.42]].map(([cx,cy,k]) =>
        <path key={cx} transform={`translate(${cx} ${cy}) scale(${k})`}
          d="M0 0q5-5 21-5 5-13 19-9c8-21 38-20 43 3q11-4 19 6 14 0 20 5Z" />)}
    </g>
  </>;
}

export function Lake({ y = 122 }) {
  return <g transform={`translate(0 ${y})`}>
    <path d="M140 0H640V65H24Z" fill="var(--water)" />
    <g className="ripples" stroke="#fff5ca" strokeLinecap="round" strokeWidth="2">
      <path d="M260 6h25m40 2h12m24-3h44m6 0h25m-50 5h25m-31 5h51m-79 3h24m-10 6h44m9 0h12m-44 5h15m-89-12h16m10 15h39m62-22h50m-44 9h13m-23 14h38m-170 6h38"/>
    </g>
    <path d="M188 12h52m35 2h26m11 12h38m80 13h51m-80-4h32m60-23h110m-80 9h45" stroke="var(--ink)" opacity=".32" strokeWidth="3"/>
  </g>;
}

export function Sail({ x, y, size = 1 }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill="#fffbed" d="M0-38v31h-20Zm3 7v24h14Z"/>
    <path fill="#e96137" d="M-11-21 0-38v8Z"/>
    <path fill="var(--ink)" d="M-23-5h45l-7 6h-31Z"/>
  </g>;
}

export function Pine({ x, y, size = 1, snow = false }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill="var(--ink)" d="M-2 0v-9h-17l10-18h-5l9-17h-5L0-71l10 27H5l9 17H9L19-9H2v9Z"/>
    <path fill="var(--hill)" d="M0-71v62h-19l10-18h-5l9-17h-5Z"/>
    {snow && <path fill="var(--snow)" d="M0-71l8 23-8-8-8 8Zm-7 31 7-4 8 6 5 10-13-8-12 8Zm-4 17 10-5 13 6 6 11L0-20l-18 9Z"/>}
  </g>;
}

export function Cottage({ x, y, size = 1, snow = false, wall = '#e87442' }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill={wall} d="M-35 0v-28l17-21 18 21V0Z"/>
    <path fill="#853f39" d="M0 0v-28h35V0ZM15-45v-13h7v18Z"/>
    <path fill="var(--ink)" d="M-41-27l21-26h40l21 26H-1l-18-19-16 19ZM-25 0v-18h11V0Z"/>
    <path fill={snow ? 'var(--snow)' : '#cb4e30'} d="M-41-29l20-26h42l20 26H0l-19-21-17 21Z"/>
    <path fill="var(--light)" d="M-22-31h6v7h-6zm28 10h9v11H6zm15 0h9v11h-9z"/>
    <path stroke="#9f4634" d="M10-21v11m15-11v11M6-16h24"/>
  </g>;
}

export function Snowfall() {
  return <g className="flurries" fill="#fff">
    {Array.from({ length: 58 }, (_, i) =>
      <circle key={i} cx={115 + i * 69 % 532} cy={i * 47 % 161} r={.7 + i%4*.4}/>)}
  </g>;
}

export function Balloon({ x, y, size = 1, color = '#f37643' }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path fill={color} d="M-5 22C-7 13-22 8-22-7a22 22 0 0 1 44 0C22 7 8 14 5 22Z"/>
    <path fill="#ffe8ae" d="M-5 22C-8 5-24-21 0-29-12-22-4 8-2 22ZM5 22C8 5 24-21 0-29 12-22 4 8 2 22Z"/>
    <path fill="var(--ink)" d="M-5 24H5l-1 7h-8Z"/>
  </g>;
}
