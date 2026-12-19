import { useId } from 'react';

export function Waveform({
  data,
  height = 72,
  color = '#9bdcff',
  live = false,
  muted = false,
}: {
  data: number[];
  height?: number;
  color?: string;
  live?: boolean;
  muted?: boolean;
}) {
  const gid = useId().replace(/[^a-zA-Z0-9]/g, '');
  if (!data || data.length < 2) {
    return <div className="waveform-empty" style={{ height }} aria-hidden="true" />;
  }
  const w = 300;
  let min = Infinity;
  let max = -Infinity;
  for (const v of data) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const range = max - min || 1;
  const pad = 6;
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = height - pad - ((v - min) / range) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const area = `${line} L ${w} ${height} L 0 ${height} Z`;
  return (
    <svg
      className={`waveform${live ? ' waveform--live' : ''}${muted ? ' waveform--muted' : ''}`}
      viewBox={`0 0 ${w} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="breathing waveform"
    >
      <defs>
        <linearGradient id={`wf-${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.32" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#wf-${gid})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
