import { useEffect, useRef } from 'react';

const COLS = 16;
const ROWS = 12;

function heatColor(v: number): [number, number, number, number] {
  const t = Math.min(1, Math.max(0, v));
  const alpha = Math.pow(t, 1.25) * 0.82;
  // blue -> amber -> hot red/white
  let r: number, g: number, b: number;
  if (t < 0.5) {
    const k = t / 0.5;
    r = 59 + (251 - 59) * k;
    g = 130 + (191 - 130) * k;
    b = 246 + (36 - 246) * k;
  } else {
    const k = (t - 0.5) / 0.5;
    r = 251 + (255 - 251) * k;
    g = 191 + (246 - 191) * k;
    b = 36 + (200 - 36) * k;
  }
  return [Math.round(r), Math.round(g), Math.round(b), alpha];
}

function drawBlanket(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#1d2b57');
  g.addColorStop(0.55, '#243a86');
  g.addColorStop(1, '#16224a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Soft blanket folds + a believable sleeping-baby bump (synthetic placeholder).
  ctx.save();
  ctx.globalAlpha = 0.35;
  for (let i = 0; i < 5; i++) {
    ctx.strokeStyle = i % 2 ? '#4c6ef5' : '#748ffc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const y = h * (0.22 + i * 0.14);
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.3, y - h * 0.08, w * 0.6, y + h * 0.09, w, y - h * 0.02);
    ctx.stroke();
  }
  ctx.restore();
  const rg = ctx.createRadialGradient(w * 0.52, h * 0.6, 8, w * 0.52, h * 0.6, w * 0.36);
  rg.addColorStop(0, 'rgba(129,161,255,.45)');
  rg.addColorStop(0.55, 'rgba(76,110,245,.22)');
  rg.addColorStop(1, 'rgba(76,110,245,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, w, h);
  // sleep cap peek
  ctx.fillStyle = 'rgba(246,201,168,.35)';
  ctx.beginPath();
  ctx.ellipse(w * 0.56, h * 0.46, w * 0.06, h * 0.07, -0.3, 0, Math.PI * 2);
  ctx.fill();
}

export function drawHeatCells(
  ctx: CanvasRenderingContext2D,
  heatmap: number[],
  w: number,
  h: number,
  opacity = 1,
): void {
  if (!heatmap || heatmap.length < COLS * ROWS) return;
  const cw = w / COLS;
  const ch = h / ROWS;
  ctx.save();
  ctx.globalAlpha = opacity;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const v = heatmap[r * COLS + c];
      if (v < 0.22) continue;
      const [cr, cg, cb, a] = heatColor(v);
      const cx = c * cw + cw / 2;
      const cy = r * ch + ch / 2;
      const rad = Math.max(cw, ch) * 1.05;
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      rg.addColorStop(0, `rgba(${cr},${cg},${cb},${a})`);
      rg.addColorStop(0.5, `rgba(${cr},${cg},${cb},${a * 0.55})`);
      rg.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Draw the heatmap cells on a transparent 160x120 canvas and return a PNG data URL (for S3). */
export function heatOverlayPng(heatmap: number[]): string | undefined {
  try {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 120;
    const ctx = c.getContext('2d');
    if (!ctx) return undefined;
    drawHeatCells(ctx, heatmap, 160, 120, 1);
    return c.toDataURL('image/png');
  } catch {
    return undefined;
  }
}

export function HeatOverlay({
  heatmap,
  still,
  className,
}: {
  heatmap: number[];
  still?: string | null;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const W = c.width;
    const H = c.height;
    let cancelled = false;

    const paint = (base?: HTMLImageElement) => {
      ctx.clearRect(0, 0, W, H);
      if (base) {
        ctx.drawImage(base, 0, 0, W, H);
        // Darken slightly so the heat cells read clearly.
        ctx.fillStyle = 'rgba(5,10,22,.22)';
        ctx.fillRect(0, 0, W, H);
      } else {
        drawBlanket(ctx, W, H);
      }
      drawHeatCells(ctx, heatmap, W, H, 1);
    };

    paint();
    if (still) {
      const img = new Image();
      img.onload = () => {
        if (!cancelled) paint(img);
      };
      img.src = still;
    }
    return () => {
      cancelled = true;
    };
  }, [heatmap, still]);

  return <canvas ref={ref} width={320} height={240} className={`heat-canvas ${className ?? ''}`} aria-label="heat overlay showing where breathing motion was found" />;
}
