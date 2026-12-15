

import React, { useId } from 'react';

// Shared silhouette with a long bill, swept wings and trailing tail feathers.
function BirdShape() {
  return <path fill="currentColor" fillRule="evenodd" d="
    M1 15 14 16 9 12 21 15 9 2 24 10 17 1 34 13
    38 8 42 7 58 9 42 10 36 17 29 20 19 18 7 22 14 17 Z
    M18 8 29 14 32 15 28 15 Z M39 8.6l1.7-.4-.7 1.1Z"/>;
}

export function LacBird() {
  return <svg className="ornament lac-bird" viewBox="0 0 60 24" aria-hidden="true" focusable="false">
    <BirdShape/>
  </svg>;
}

export function DrumFace() {
  const id = useId();
  return <svg className="ornament drum-face" viewBox="0 0 320 320" aria-hidden="true" focusable="false">
    <defs>
      <g id={id + '-bird'} transform="translate(-24 -123) rotate(4) scale(.85)"><BirdShape/></g>
      <path id={id + '-ray'} d="M0 -73 9 -35 0 -25 -9 -35Z M0 -66 -6 -36 0 -40Z" fillRule="evenodd"/>
      <path id={id + '-tooth'} d="m-5 -150 5 9 5 -9Z" fill="none" stroke="currentColor"/>
    </defs>
    <g transform="translate(160 160)" fill="currentColor">
      <g fill="none" stroke="currentColor" opacity=".85">
        <circle r="156" strokeWidth="2"/>
        <circle r="153"/>
      </g>
      <g fill="none" stroke="currentColor" opacity=".46">
        {[139,136,132,94,91,80,77].map(r => <circle key={r} r={r}/>)}
        <circle r="85" strokeWidth="3" strokeDasharray="1.3 4"/>
        <circle r="128" strokeWidth="1.5" strokeDasharray="2 5"/>
      </g>
      <g opacity=".52">
        {Array.from({length: 72}, (_, i) =>
          <use key={i} href={'#' + id + '-tooth'} transform={`rotate(${i * 5})`}/>)}
      </g>
      <g opacity=".94">
        {Array.from({length: 12}, (_, i) =>
          <use key={i} href={'#' + id + '-bird'} transform={`rotate(${i * 30})`}/>)}
      </g>
      <g opacity=".88">
        {Array.from({length: 14}, (_, i) =>
          <use key={i} href={'#' + id + '-ray'} transform={`rotate(${i * 360 / 14})`}/>)}
        <circle r="33"/>
      </g>
    </g>
  </svg>;
}

export function DrumBorder() {
  const tile = useId();
  return <svg className="ornament drum-border" width="100%" height="17" aria-hidden="true" focusable="false">
    <defs>
      <pattern id={tile} width="168" height="17" patternUnits="userSpaceOnUse">
        <g fill="none" stroke="currentColor" strokeWidth=".8">
          <path d="M0 1h168M0 16h168 M0 8.5h12m6 0 6-4 6 4-6 4Z
            M35 12l8-7m-2 7 8-7m-2 7 8-7 M60 8.5h12
            m40 0h12m6 0 6-4 6 4-6 4Z M148 12l8-7m-2 7 8-7"/>
        </g>
        <g transform="translate(78 3) scale(.48)"><BirdShape/></g>
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${tile})`}/>
  </svg>;
}
