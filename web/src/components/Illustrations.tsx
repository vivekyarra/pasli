import type { ReactNode } from 'react';

/* ------------------------------------------------------------------ */
/* Brand                                                               */
/* ------------------------------------------------------------------ */

export function LogoMark({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#101b2f" />
      <path d="M32 12v30" stroke="#ffb59f" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M16 22c8-7 24-7 32 0" fill="none" stroke="#ff8a65" strokeWidth="4" strokeLinecap="round" />
      <path d="M19 30c6.5-5 19.5-5 26 0" fill="none" stroke="#ff8a65" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M23 38c5-3.6 13-3.6 18 0" fill="none" stroke="#ff8a65" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M10 50c5 0 6-5 11-5s6 5 11 5 6-5 11-5 6 5 11 5" fill="none" stroke="#9bdcff" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Age illustrations                                                   */
/* ------------------------------------------------------------------ */

export function AgeNewborn({ size = 96 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      <ellipse cx="60" cy="104" rx="40" ry="7" fill="#0b1220" opacity=".45" />
      <path d="M22 80c2-22 16-36 38-36s36 14 38 36c1 10-6 16-16 16H38c-10 0-17-6-16-16Z" fill="#4c6ef5" />
      <path d="M40 62c8 8 32 8 40 0" fill="none" stroke="#748ffc" strokeWidth="3" strokeLinecap="round" />
      <circle cx="60" cy="56" r="21" fill="#f6c9a8" />
      <path d="M41 50c3-11 12-16 19-16s17 5 19 16c-6-5-12-7-19-7s-13 2-19 7Z" fill="#2b3a67" />
      <path d="M51 58c2 2 5 2 7 0M63 58c2 2 5 2 7 0" fill="none" stroke="#4a2f23" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M56 66c3 2 6 2 9 0" fill="none" stroke="#c0563b" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M50 36c5-5 15-5 20 0" fill="none" stroke="#9bdcff" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function AgeInfant({ size = 96 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      <ellipse cx="60" cy="106" rx="34" ry="6" fill="#0b1220" opacity=".45" />
      <path d="M42 80h36l8 22H34l8-22Z" fill="#f97316" />
      <path d="M48 88h24" stroke="#fdba74" strokeWidth="3" strokeLinecap="round" />
      <path d="M40 64c0-12 9-20 20-20s20 8 20 20v16c0 5-4 8-9 8H49c-5 0-9-3-9-8V64Z" fill="#f7b267" />
      <path d="M40 68c-5 3-8 8-10 14M80 68c5 3 8 8 10 14" stroke="#f6c9a8" strokeWidth="6" strokeLinecap="round" />
      <circle cx="60" cy="40" r="18" fill="#f6c9a8" />
      <path d="M44 34c4-9 11-12 16-12s12 3 16 12c-5-3-10-4-16-4s-11 1-16 4Z" fill="#2b3a67" />
      <circle cx="53" cy="42" r="2.2" fill="#3b2540" />
      <circle cx="67" cy="42" r="2.2" fill="#3b2540" />
      <path d="M55 49c3 3 7 3 10 0" fill="none" stroke="#c0563b" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function AgeToddler({ size = 96 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      <ellipse cx="60" cy="108" rx="30" ry="5" fill="#0b1220" opacity=".45" />
      <path d="M50 84v20M70 84v20" stroke="#f6c9a8" strokeWidth="8" strokeLinecap="round" />
      <path d="M46 54h28l6 32H40l6-32Z" fill="#34d399" />
      <path d="M46 62c-8 1-14-4-17-11M74 62c8-1 14-4 17-11" stroke="#f6c9a8" strokeWidth="6" strokeLinecap="round" />
      <circle cx="60" cy="34" r="17" fill="#f6c9a8" />
      <path d="M44 30c4-10 12-13 16-13s12 3 16 13c-2-2-5-4-9-4-2 0-3-2-7-2s-6 2-8 2c-3 0-6 1-8 4Z" fill="#2b3a67" />
      <circle cx="53" cy="35" r="2.2" fill="#3b2540" />
      <circle cx="67" cy="35" r="2.2" fill="#3b2540" />
      <path d="M55 42c3 3 7 3 10 0" fill="none" stroke="#c0563b" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Danger sign illustrations (one per checklist question)               */
/* ------------------------------------------------------------------ */

const DANGER_ACCENT = '#f87171';

export function DangerCannotDrink({ size = 150 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.82} viewBox="0 0 180 150" aria-hidden="true">
      <rect x="30" y="36" width="62" height="86" rx="16" fill="#1d2b4a" stroke="#3b4d73" strokeWidth="2" />
      <rect x="44" y="16" width="34" height="24" rx="8" fill="#3b82f6" />
      <rect x="48" y="60" width="26" height="46" rx="10" fill="#93c5fd" opacity=".85" />
      <path d="M60 82h56" stroke="#64748b" strokeWidth="3" strokeDasharray="4 6" />
      <path d="M112 68c0-8 10-8 10 0v14h12V70c0-6 8-8 12-2l16 28c8 14-4 30-20 28l-28-6c-8-2-12-10-12-18V68Z" fill="#f6c9a8" />
      <path d="M118 128l36 2" stroke="#c0563b" strokeWidth="3" strokeLinecap="round" />
      <circle cx="92" cy="92" r="40" fill="none" stroke={DANGER_ACCENT} strokeWidth="7" />
      <path d="M66 66l52 52" stroke={DANGER_ACCENT} strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}

export function DangerConvulsion({ size = 150 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.82} viewBox="0 0 180 150" aria-hidden="true">
      <ellipse cx="90" cy="82" rx="46" ry="40" fill="#f6c9a8" />
      <path d="M48 74c6-24 24-34 42-34s36 10 42 34c-10-10-24-14-42-14s-32 4-42 14Z" fill="#2b3a67" />
      <path d="M72 82l8 4-8 4M108 82l-8 4 8 4" fill="none" stroke="#3b2540" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M80 102c6 5 14 5 20 0" fill="none" stroke="#c0563b" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M22 34l14 18-10 8 18 22" fill="none" stroke="#fbbf24" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M156 32l-14 18 10 8-18 22" fill="none" stroke="#fbbf24" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M34 116l10-8 8 10 10-8M146 116l-10-8-8 10-10-8" fill="none" stroke={DANGER_ACCENT} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DangerSleepy({ size = 150 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.82} viewBox="0 0 180 150" aria-hidden="true">
      <ellipse cx="88" cy="96" rx="54" ry="38" fill="#f6c9a8" />
      <path d="M36 88c8-26 28-38 52-38s44 12 52 38c-10-10-28-16-52-16s-42 6-52 16Z" fill="#2b3a67" />
      <path d="M58 92c5 6 12 6 17 0M101 92c5 6 12 6 17 0" fill="none" stroke="#3b2540" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M80 112c4 3 12 3 16 0" fill="none" stroke="#c0563b" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M140 34h18l-18 20h18M150 16h12l-12 13h12M116 50h11l-11 12h11" fill="none" stroke="#93c5fd" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M26 122c14 8 34 10 52 8" fill="none" stroke="#64748b" strokeWidth="3" strokeLinecap="round" strokeDasharray="4 6" />
    </svg>
  );
}

export function DangerChestIndrawing({ size = 150 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.82} viewBox="0 0 180 150" aria-hidden="true">
      <path d="M90 18c-22 0-36 16-38 38l-8 46c-2 12 6 22 18 24l28 6 28-6c12-2 20-12 18-24l-8-46c-2-22-16-38-38-38Z" fill="#f6c9a8" />
      <path d="M90 34v82" stroke="#e2a987" strokeWidth="3" strokeLinecap="round" />
      <path d="M60 56c18-8 42-8 60 0M56 74c22-9 46-9 68 0M60 92c18-7 42-7 60 0" fill="none" stroke="#c97f5e" strokeWidth="4" strokeLinecap="round" />
      <path d="M36 82h16M44 74l-8 8 8 8" fill="none" stroke={DANGER_ACCENT} strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M144 82h-16M136 74l8 8-8 8" fill="none" stroke={DANGER_ACCENT} strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M48 112c-4 4-9 5-14 3M132 112c4 4 9 5 14 3" fill="none" stroke="#fbbf24" strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  );
}

export function DangerGruntingBlue({ size = 150 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.82} viewBox="0 0 180 150" aria-hidden="true">
      <circle cx="90" cy="80" r="44" fill="#f6c9a8" />
      <path d="M46 74c6-24 24-36 44-36s38 12 44 36c-10-10-24-14-44-14s-34 4-44 14Z" fill="#2b3a67" />
      <path d="M68 76c5-4 12-4 17 0M95 76c5-4 12-4 17 0" fill="none" stroke="#3b2540" strokeWidth="3.4" strokeLinecap="round" />
      <ellipse cx="90" cy="100" rx="11" ry="7" fill="#60a5fa" />
      <path d="M79 100c5 4 17 4 22 0" fill="none" stroke="#2563eb" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M26 70c-5 8-5 16 0 24M16 62c-8 12-8 28 0 40M154 70c5 8 5 16 0 24M164 62c8 12 8 28 0 40" fill="none" stroke="#93c5fd" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Setup illustration: phone propped 30 cm from a blanket              */
/* ------------------------------------------------------------------ */

export function PlacementIllustration() {
  return (
    <svg viewBox="0 0 320 170" width="100%" style={{ display: 'block', height: 'auto', borderRadius: 14 }} role="img" aria-label="Phone propped against a cup, 30 cm from a sleeping baby under a blanket">
      <defs>
        <linearGradient id="blanketGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4c6ef5" />
          <stop offset="1" stopColor="#2b3a8f" />
        </linearGradient>
        <linearGradient id="beamGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#9bdcff" stopOpacity=".4" />
          <stop offset="1" stopColor="#9bdcff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="320" height="170" rx="18" fill="#0e1830" />
      {/* floor */}
      <rect x="0" y="140" width="320" height="30" fill="#0a1222" />
      {/* baby bump under blanket */}
      <path d="M196 140c4-26 22-44 46-44s42 18 46 44Z" fill="url(#blanketGrad)" />
      <path d="M214 140c2-14 12-26 28-28M236 140c2-10 8-18 16-22" fill="none" stroke="#748ffc" strokeWidth="2.4" strokeLinecap="round" opacity=".8" />
      <path d="M252 96c6-8 16-10 24-6" fill="none" stroke="#f6c9a8" strokeWidth="10" strokeLinecap="round" />
      <circle cx="280" cy="90" r="14" fill="#f6c9a8" />
      <path d="M268 86c3-8 10-10 16-8" fill="none" stroke="#2b3a67" strokeWidth="6" strokeLinecap="round" />
      <path d="M278 92c2 1 4 1 6 0" fill="none" stroke="#c0563b" strokeWidth="2" strokeLinecap="round" />
      {/* cup */}
      <path d="M28 140l4-52h40l4 52Z" fill="#1e2a44" stroke="#3b4d73" strokeWidth="2" />
      <path d="M76 102c14 0 14 26 0 26" fill="none" stroke="#3b4d73" strokeWidth="6" strokeLinecap="round" />
      {/* phone propped against cup */}
      <g transform="rotate(-12 108 110)">
        <rect x="94" y="58" width="46" height="84" rx="9" fill="#0b1220" stroke="#9bdcff" strokeWidth="3" />
        <rect x="100" y="66" width="34" height="62" rx="4" fill="#132a3a" />
        <circle cx="117" cy="78" r="6" fill="#ff8a65" />
        <path d="M104 96h26M104 104h26M104 112h18" stroke="#9bdcff" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="117" cy="136" r="3" fill="#1f3350" />
      </g>
      {/* view beam */}
      <path d="M138 96l52 10v44l-52-20Z" fill="url(#beamGrad)" />
      {/* 30 cm label */}
      <path d="M140 34h96" stroke="#9bdcff" strokeWidth="2" strokeDasharray="4 5" />
      <path d="M140 28v12M236 28v12" stroke="#9bdcff" strokeWidth="2" strokeLinecap="round" />
      <text x="188" y="26" textAnchor="middle" fill="#9bdcff" fontSize="12" fontWeight="700" fontFamily="system-ui, sans-serif">~30 cm</text>
      <text x="188" y="160" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="system-ui, sans-serif">phone → blanket</text>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Small line icons                                                    */
/* ------------------------------------------------------------------ */

export type IconName =
  
  | 'camera'
  | 'upload'
  | 'arrowLeft'
  | 'arrowRight'
  | 'check'
  | 'bell'
  | 'play'
  | 'phone'
  | 'torch'
  | 'switch'
  | 'moon'
  | 'shake'
  | 'baby'
  | 'wave'
  | 'hand'
  | 'pin'
  | 'copy'
  | 'qr'
  | 'refresh'
  | 'logout'
  | 'clock'
  | 'shield'
  | 'volume'
  | 'warning'
  | 'user';

const ICON_PATHS: Record<IconName, ReactNode> = {
  arrowLeft: <path d="M15 18l-6-6 6-6M9 12h12" />,
  arrowRight: <path d="M9 6l6 6-6 6M15 12H3" />,
  check: <path d="M4 12.5l5 5L20 6.5" />,
  camera: (
    <>
      <path d="M4 8h3l1.5-2.2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13.2" r="3.4" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V4" />
      <path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </>
  ),
  bell: (
    <>
      <path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15L6 16Z" />
      <path d="M10 21a2 2 0 004 0" />
    </>
  ),
  play: <path d="M8 5.5v13l11-6.5-11-6.5Z" />,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A15 15 0 013 6a2 2 0 012-2Z" />,
  torch: (
    <>
      <path d="M9 3h6v4l2 3v11H7V10l2-3V3Z" />
      <path d="M12 12v5" />
    </>
  ),
  switch: (
    <>
      <path d="M4 8h13l-3-3M20 16H7l3 3" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5Z" />,
  shake: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2.5" />
      <path d="M3 8l2 4-2 4M21 8l-2 4 2 4" />
    </>
  ),
  baby: (
    <>
      <circle cx="12" cy="9" r="5" />
      <path d="M5 21c1-4 3.5-6 7-6s6 2 7 6M9.5 9h.01M14.5 9h.01M10.5 12c1 .8 2 .8 3 0" />
    </>
  ),
  wave: <path d="M2 12c2.5 0 2.5-6 5-6s2.5 12 5 12 2.5-12 5-12 2.5 6 5 6" />,
  hand: <path d="M8 13V5a2 2 0 114 0v6m0-1V4a2 2 0 114 0v7m0-2V6a2 2 0 114 0v8c0 5-3 7-7 7-3 0-5-1.5-6.5-4L4 14c-.8-1.4.6-3 2-2l2 1Z" />,
  pin: (
    <>
      <path d="M12 21s7-6.2 7-11.5A7 7 0 005 9.5C5 14.8 12 21 12 21Z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 012-2h9" />
    </>
  ),
  qr: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 20h2M20 14h-2M20 10h-2" />
    </>
  ),
  refresh: <path d="M20 11a8 8 0 10-2.3 6M20 4v7h-7" />,
  logout: <path d="M14 4h4a2 2 0 012 2v12a2 2 0 01-2 2h-4M10 8l-4 4 4 4M6 12h10" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  shield: <path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3Z" />,
  volume: (
    <>
      <path d="M4 10v4h4l5 4V6l-5 4H4Z" />
      <path d="M16.5 9a4 4 0 010 6M19 6.5a7.5 7.5 0 010 11" />
    </>
  ),
  warning: (
    <>
      <path d="M12 3.5L22 20H2L12 3.5Z" />
      <path d="M12 10v4.5M12 17.5h.01" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1-4.5 4-6.5 8-6.5s7 2 8 6.5" />
    </>
  ),
};

export function Icon({ name, size = 24, strokeWidth = 2, className }: { name: IconName; size?: number; strokeWidth?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

/* Refusal illustrations reuse icons inside a coloured disc */
export function RefusalArt({ reason }: { reason: string }) {
  const map: Record<string, { icon: IconName; color: string; bg: string }> = {
    phone_moved: { icon: 'shake', color: '#fbbf24', bg: 'rgba(251,191,36,.14)' },
    too_dark: { icon: 'moon', color: '#93c5fd', bg: 'rgba(147,197,253,.14)' },
    baby_moved: { icon: 'baby', color: '#fb923c', bg: 'rgba(251,146,60,.14)' },
    no_clear_breathing: { icon: 'wave', color: '#9bdcff', bg: 'rgba(94,234,212,.12)' },
    methods_disagree: { icon: 'warning', color: '#fbbf24', bg: 'rgba(251,191,36,.14)' },
    implausible: { icon: 'warning', color: '#fbbf24', bg: 'rgba(251,191,36,.14)' },
    not_enough_data: { icon: 'clock', color: '#94a3b8', bg: 'rgba(148,163,184,.14)' },
  };
  const item = map[reason] ?? map.methods_disagree;
  return (
    <div className="refusal-art" style={{ background: item.bg, color: item.color }}>
      <Icon name={item.icon} size={64} strokeWidth={1.7} />
    </div>
  );
}
