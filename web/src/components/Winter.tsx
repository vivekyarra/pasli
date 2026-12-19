/**
 * Winter decorations. Purely visual: nothing here carries meaning, and the
 * colours stay away from the green / yellow / red used for results.
 */
import { useMemo, type CSSProperties } from 'react';

/** Slow snowfall behind every screen. Hidden while counting and for reduced-motion users. */
export function Snow({ count = 30 }: { count?: number }) {
  const flakes = useMemo(() => {
    let a = 20261220;
    const rnd = () => {
      a = (a * 1664525 + 1013904223) >>> 0;
      return a / 4294967296;
    };
    return Array.from({ length: count }, (_, i) => {
      const size = 2 + rnd() * 4.5;
      return {
        key: i,
        style: {
          left: `${(rnd() * 100).toFixed(2)}%`,
          width: `${size.toFixed(1)}px`,
          height: `${size.toFixed(1)}px`,
          opacity: +(0.25 + rnd() * 0.55).toFixed(2),
          animationDuration: `${(11 + rnd() * 16).toFixed(1)}s`,
          animationDelay: `${(-rnd() * 26).toFixed(1)}s`,
          ['--drift' as string]: `${((rnd() - 0.5) * 90).toFixed(0)}px`,
        } as CSSProperties,
      };
    });
  }, [count]);
  return (
    <div className="snow" aria-hidden="true">
      {flakes.map((f) => (
        <span key={f.key} className="flake" style={f.style} />
      ))}
    </div>
  );
}

/** A sagging string of warm fairy lights. */
export function FairyLights() {
  const bulbs = Array.from({ length: 13 }, (_, i) => {
    const x = 8 + i * 32;
    const u = (x - 200) / 200;
    const y = 5 + 16.5 * (1 - u * u);
    return { x, y, tone: i % 3 };
  });
  return (
    <svg className="fairy-lights" viewBox="0 0 400 34" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 5 Q200 38 400 5" fill="none" stroke="rgba(170,200,235,.38)" strokeWidth="1.2" />
      {bulbs.map((b, i) => (
        <g key={i} className={`bulb tone-${b.tone}`} style={{ animationDelay: `${((i * 0.37) % 2.4).toFixed(2)}s` }}>
          <circle className="bulb-glow" cx={b.x} cy={b.y + 4} r="9" />
          <rect x={b.x - 1.6} y={b.y - 2.5} width="3.2" height="3.4" rx="1" fill="rgba(170,200,235,.65)" />
          <ellipse className="bulb-core" cx={b.x} cy={b.y + 4} rx="3.3" ry="4.4" />
        </g>
      ))}
    </svg>
  );
}

/** Six-armed snowflake glyph. */
export function Snowflake({ size = 16, className }: { size?: number; className?: string }) {
  const arms = [0, 60, 120];
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        {arms.map((r) => (
          <g key={r} transform={`rotate(${r} 12 12)`}>
            <path d="M12 2.5v19" />
            <path d="M12 6.2 9.6 4M12 6.2 14.4 4M12 17.8 9.6 20M12 17.8 14.4 20" />
          </g>
        ))}
      </g>
    </svg>
  );
}

/** Snow resting on the top edge of a card. */
export function SnowCap() {
  return (
    <svg className="snowcap" viewBox="0 0 400 26" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="snowcapFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity=".95" />
          <stop offset="1" stopColor="#cfe8ff" stopOpacity=".82" />
        </linearGradient>
      </defs>
      <path
        d="M0 0h400v9c-14 9-30 3-44-1-16-5-27 10-44 9-15-1-21-11-37-10-17 1-22 14-40 13-16-1-22-12-38-12-18 0-24 13-42 12-15-1-20-10-35-10-17 0-23 11-40 10-14-1-22-9-36-9-15 0-24 7-44 4V0Z"
        fill="url(#snowcapFill)"
      />
    </svg>
  );
}

const PINES: [number, number, number][] = [
  [46, 80, 1],
  [70, 76, 0.8],
  [300, 74, 0.9],
  [352, 64, 1.1],
];

/** A quiet winter night: moon, snowy hills, pines and one lit window. */
export function WinterScene() {
  return (
    <svg className="winter-scene" viewBox="0 0 400 132" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <defs>
        <radialGradient id="moonGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#fff6d8" stopOpacity=".5" />
          <stop offset="1" stopColor="#fff6d8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hillBack" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9cc6f0" stopOpacity=".3" />
          <stop offset="1" stopColor="#9cc6f0" stopOpacity=".05" />
        </linearGradient>
        <linearGradient id="hillFront" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#eaf5ff" stopOpacity=".62" />
          <stop offset="1" stopColor="#bcdcff" stopOpacity=".12" />
        </linearGradient>
        <radialGradient id="windowGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#ffd27a" stopOpacity=".55" />
          <stop offset="1" stopColor="#ffd27a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="330" cy="40" r="30" fill="url(#moonGlow)" />
      <circle cx="330" cy="40" r="12" fill="#fff3cf" opacity=".92" />
      <circle cx="325" cy="36" r="2.8" fill="#e9d9a8" opacity=".5" />
      <g className="stars" fill="#ffffff">
        <circle cx="42" cy="20" r="1.2" />
        <circle cx="96" cy="38" r="0.9" />
        <circle cx="150" cy="14" r="1.1" />
        <circle cx="214" cy="30" r="0.9" />
        <circle cx="262" cy="12" r="1.2" />
        <circle cx="378" cy="62" r="0.9" />
      </g>
      <path d="M0 92c50-26 110-30 170-12 60 18 120 6 230-22v74H0Z" fill="url(#hillBack)" />
      {PINES.map(([x, y, s], i) => (
        <g key={i} transform={`translate(${x} ${y}) scale(${s})`}>
          <rect x="-1.5" y="12" width="3" height="6" fill="#3b2a22" />
          <path d="M0-16 9 0H-9Z" fill="#1c5c48" />
          <path d="M0-7 11 9H-11Z" fill="#17503f" />
          <path d="M0 0 13 14H-13Z" fill="#134536" />
          <path d="M0-16 4-9c-2 1-3-1-4 0s-2-1-4 0Z" fill="#f2f9ff" opacity=".9" />
          <path d="M-6 1c2-1 3 1 6 0s4 1 6 0L0-7Z" fill="#f2f9ff" opacity=".55" />
        </g>
      ))}
      <g transform="translate(196 78)">
        <circle cx="0" cy="8" r="26" fill="url(#windowGlow)" />
        <rect x="-17" y="0" width="34" height="20" rx="2" fill="#2a2030" />
        <path d="M-22 2 0-15 22 2Z" fill="#3a2b3f" />
        <path d="M-22 2 0-15 22 2c-6-1-9 2-14-1s-7 3-12 0-8 3-18 1Z" fill="#f4faff" opacity=".92" />
        <rect className="lit-window" x="-5" y="5" width="10" height="9" rx="1.5" fill="#ffd27a" />
        <path d="M0 5v9M-5 9.5H5" stroke="#b8862f" strokeWidth=".9" />
        <rect x="9" y="-13" width="5" height="9" fill="#3a2b3f" />
        <path
          className="smoke"
          d="M11.5-16c-3-3 3-5 0-8s3-5 0-8"
          fill="none"
          stroke="#dbe9f8"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </g>
      <path d="M0 108c60-18 120-20 190-8s130 10 210-8v40H0Z" fill="url(#hillFront)" />
    </svg>
  );
}
