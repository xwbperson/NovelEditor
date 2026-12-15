import { memo, useId } from 'react';

// Subdivide a ridge with repeatable midpoints so re-rendering the shelf never moves the mountains.
function ridge(points: [number, number][], seed: number) {
  let state = seed;
  function terrain(x: number, y: number, end: number, height: number): string {
    const span = end - x;
    if (span <= 3) return 'L' + end + ' ' + height;
    state = state * 16807 % 2147483647;
    const mid = Math.round((x + end) / 2);
    const rise = Math.round((y + height) / 2 + (state / 2147483647 - .5) * Math.pow(span, .76));
    return terrain(x, y, mid, rise) + terrain(mid, rise, end, height);
  }
  let x = 0, y = 235, d = 'M0 235';
  for (const [end, height] of points) {
    d += terrain(x, y, end, height);
    x = end;
    y = height;
  }
  return d + 'V300H0Z';
}

const horizons = [
  ridge([[135,194],[238,145],[273,161],[334,112],[362,134],[455,80],[490,116],[557,88],[702,110]], 88),
  ridge([[206,201],[274,169],[321,181],[393,143],[430,166],[517,120],[543,130],[634,58],[703,113]], 156),
  ridge([[260,227],[362,205],[459,182],[515,141],[540,153],[574,121],[631,93],[701,128]], 730),
  ridge([[319,245],[417,225],[518,191],[551,190],[579,172],[638,156],[701,92]], 434)
];

export const InkLandscape = memo(function InkLandscape() {
  const id = useId().replace(/:/g, '');
  const link = (name: string) => 'url(#' + id + name + ')';
  return (
    <svg className="ink-landscape" aria-hidden="true" viewBox="0 0 700 300" preserveAspectRatio="none">
      <defs>
        <linearGradient id={id + 'mist'} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="var(--ridge)" />
          <stop offset="1" stopColor="var(--ridge)" stopOpacity=".08" />
        </linearGradient>
        <linearGradient id={id + 'water'} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="var(--lake)" /><stop offset="1" stopColor="var(--ridge)" stopOpacity=".38" />
        </linearGradient>
        <linearGradient id={id + 'edge'}>
          <stop stopColor="var(--sky)" /><stop offset=".53" stopColor="var(--sky)" stopOpacity="0" />
        </linearGradient>
        <path id={id + 'pine'} d="M0 0v-30m0 1 -4 10 4-2 4 2 -4-10m0 5 -6 12 6-3 6 3 -6-12m0 7 -8 12 8-3 8 3 -8-12" />
      </defs>
      <circle cx="461" cy="86" r="56" fill="var(--sun)" opacity=".12" />
      <circle cx="461" cy="86" r="42" fill="var(--sun)" />
      <path d="M289 99h155m-12 6h54m-165-10h38m-186 51h150m179-96h123" stroke="var(--lake)" opacity=".7" />
      <path d={horizons[0]} opacity=".28" fill={link('mist')} />
      <path d={horizons[1]} opacity=".54" fill={link('mist')} />
      <path d={horizons[2]} opacity=".83" fill={link('mist')} />
      <path d="M0 218Q302 211 704 215V300H0Z" fill={link('water')} />
      <g fill="var(--ridge)" opacity=".92">
        <path d={horizons[3]} />
        <path d="M553 191v-14h-5q15-3 20-12 6 9 20 12h-6v10zM558 173v-9h-5q12-3 15-11 5 8 16 11h-6v8zM562 161v-8h-5q9-4 11-15 2 11 12 15h-6v8z" />
        {Array.from({ length: 33 }, (_, i) =>
          <use key={i} href={'#' + id + 'pine'} fill="var(--ridge)" stroke="var(--ridge)" strokeWidth=".65"
            transform={`translate(${590+i*3.5} ${176-i*1.3+Math.sin(i*.4)*4}) scale(${.24 + ((i*7)%11)/25})`} />)}
      </g>
      <g stroke="var(--lake)" strokeLinecap="round">
        {Array.from({length: 35}, (_, i) =>
          <path key={i} opacity=".64" d={`M${130+(i*147)%450} ${220+(i*23)%74}h${9+(i*29)%79}`} />)}
      </g>
      <path d="M319 259q32 4 65-1l-12 7h-40zM352 256l-1-49q-4 26-26 44zM356 216v38l17-7z" fill="var(--deep)" />
      <path d="M308 269h83m-60 4h32m-44-5h22" stroke="var(--ridge)" strokeWidth="1.5" opacity=".5" />
      <path d="M700 205q-19-2-50 21t-69 19l-60 21-89 34h268" fill="var(--deep)" />
      <g fill="var(--deep)" stroke="var(--deep)">
        {Array.from({length: 20}, (_, i) => <use key={i} href={'#' + id + 'pine'}
          transform={`translate(${555+i*8} ${264-i*2.8}) scale(${.5+((i*13)%7)/6+i*.07})`} />)}
      </g>
      <g fill="none" stroke="var(--deep)" strokeWidth="1.6" strokeLinecap="round">
        <path d="M335 71q9-1 13 5 2-8 12-10m-47 23q6 0 9 4 2-5 8-7m35-31q6-1 10 3 3-6 8-6" />
      </g>
      <rect width="700" height="300" fill={link('edge')} />
    </svg>
  );
});
