/**
 * Placeholder scenery behind the screens: a bus on a mountain road, drawn in SVG.
 * The Three.js scene replaces this file and keeps the `mode` prop.
 */
type Props = { mode: 'drive' | 'idle' };

const TREES = [60, 150, 205, 330, 420, 1010, 1085, 1190, 1300, 1390];
const WHEELS = [610, 830];
const WINDOWS = [582, 640, 698, 756];

export function Scene({ mode }: Props) {
  return (
    <svg
      className={`scene ${mode}`}
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#14163a" />
          <stop offset="0.55" stopColor="#59386b" />
          <stop offset="0.85" stopColor="#f08a5d" />
        </linearGradient>
      </defs>
      <rect width="1440" height="900" fill="url(#sky)" />
      <circle cx="1080" cy="430" r="70" fill="#ffd27d" />
      <path
        fill="#6b4a7e"
        d="M0 600 160 390l110 110 190-240 190 230 110-90 170 190 200-260 170 210 150-110v470H0Z"
      />
      <path
        fill="#e9dcef"
        d="m460 260-62 79 34-12 24 22 27-25 30 17ZM1130 330l-51 66 30-10 22 18 24-24 26 12Z"
      />
      <path
        fill="#3d3566"
        d="M0 660 190 520l160 110 200-150 210 180 180-130 180 120 160-100 160 90v260H0Z"
      />
      <path fill="#1f3b3a" d="M0 700q220-90 470-20t520-10q230-60 450 10v220H0Z" />
      <g fill="#142b2a">
        {TREES.map((x, i) => (
          <path key={x} d={`M${x} ${665 + (i % 3) * 14}l26 70h-52ZM${x - 3} 725h6v30h-6Z`} />
        ))}
      </g>
      <rect y="790" width="1440" height="110" fill="#2a2833" />
      <rect y="786" width="1440" height="6" fill="#b9a36a" />
      <path className="lane" d="M-120 848H1560" stroke="#f4e9c1" strokeWidth="7" />
      <g className="bus">
        <rect x="548" y="668" width="344" height="140" rx="26" fill="#d8432f" />
        <rect x="548" y="760" width="344" height="18" fill="#ffb627" />
        <rect x="568" y="654" width="290" height="20" rx="8" fill="#a8321f" />
        {WINDOWS.map((x) => (
          <rect key={x} x={x} y="690" width="48" height="50" rx="7" fill="#ffe9b0" />
        ))}
        <path d="M816 690h52q14 4 16 24v40h-68Z" fill="#bfe3f0" />
        <circle cx="886" cy="784" r="8" fill="#fff6cf" />
        {WHEELS.map((x) => (
          <g key={x} className="wheel">
            <circle cx={x} cy="808" r="32" fill="#14121a" />
            <circle cx={x} cy="808" r="13" fill="#c9c6d3" />
            <path d={`M${x - 13} 808h26M${x} 795v26`} stroke="#57536a" strokeWidth="4" />
          </g>
        ))}
      </g>
    </svg>
  );
}
