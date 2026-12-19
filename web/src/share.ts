/**
 * Share a result to any app: a picture of the result card, a short text line,
 * and (only if the parent asks) the video the count was made from.
 *
 * Everything is built on the phone. Nothing is sent anywhere until the parent
 * picks an app in the system share sheet.
 */
import type { ResultOutcome } from './flow';
import { levelColor } from './flow';

type T = (key: string, vars?: Record<string, string | number>) => string;

const W = 1080;
const H = 1350;
const FONT = "'Noto Sans Devanagari', 'Nirmala UI', 'Segoe UI', system-ui, -apple-system, sans-serif";

function titleKey(o: ResultOutcome): string {
  if (o.source === 'danger') return 'result.title.danger';
  return `result.title.${o.evaluation.level}`;
}

function sourceKey(o: ResultOutcome): string {
  if (o.source === 'danger') return 'result.source.danger';
  if (o.source === 'tap') return 'result.source.tap';
  if (o.source === 'video') return 'result.source.video';
  if (o.practice) return 'result.source.practice';
  return 'result.source.camera';
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** One line of plain text that travels with the picture. */
export function resultShareText(o: ResultOutcome, t: T, locale: string): string {
  const when = new Date(o.createdAt).toLocaleString(locale, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const count = o.rate === null ? t('history.dangerSign') : t('history.perMin', { rate: o.rate });
  return [
    `${t('app.name')}: ${t(titleKey(o))}`,
    `${count} · ${t(`age.${o.ageBand}`)} · ${when}`,
    t('result.cutoff', { n: o.evaluation.cutoffBpm }),
    t('app.disclaimer'),
  ].join('\n');
}

/** Draw the result as a picture (PNG) that reads well in any chat app. */
export async function buildResultCard(o: ResultOutcome, t: T, locale: string): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas_unavailable');
  const color = levelColor(o.evaluation.level);

  // night-sky background with a soft glow in the result colour
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#060b1a');
  bg.addColorStop(1, '#0b1830');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 470, 20, W / 2, 470, 520);
  glow.addColorStop(0, `${color}55`);
  glow.addColorStop(1, `${color}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // a few snowflakes
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  let a = 20261220;
  const rnd = () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
  for (let i = 0; i < 46; i++) {
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H, 1.5 + rnd() * 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // brand
  ctx.fillStyle = '#f6f9ff';
  ctx.font = `800 64px ${FONT}`;
  ctx.fillText(t('app.name'), W / 2, 130);
  ctx.fillStyle = '#93a5bd';
  ctx.font = `500 32px ${FONT}`;
  ctx.fillText(t('app.tagline'), W / 2, 182);

  // source chip
  ctx.font = `700 30px ${FONT}`;
  const chip = t(sourceKey(o)).toUpperCase();
  const cw = ctx.measureText(chip).width + 64;
  ctx.fillStyle = 'rgba(148,163,184,0.16)';
  ctx.beginPath();
  ctx.roundRect(W / 2 - cw / 2, 250, cw, 62, 31);
  ctx.fill();
  ctx.fillStyle = '#cbd8e8';
  ctx.fillText(chip, W / 2, 292);

  // the number
  if (o.rate !== null) {
    ctx.fillStyle = color;
    ctx.font = `800 300px ${FONT}`;
    ctx.fillText(String(o.rate), W / 2, 610);
    ctx.fillStyle = '#93a5bd';
    ctx.font = `700 38px ${FONT}`;
    ctx.fillText(t('result.bpm').toUpperCase(), W / 2, 680);
  } else {
    ctx.fillStyle = color;
    ctx.font = `800 110px ${FONT}`;
    ctx.fillText('!', W / 2, 560);
  }

  // title
  ctx.fillStyle = '#f6f9ff';
  ctx.font = `800 68px ${FONT}`;
  const titleLines = wrap(ctx, t(titleKey(o)), W - 160);
  let y = 790;
  for (const line of titleLines) {
    ctx.fillText(line, W / 2, y);
    y += 82;
  }

  // facts
  ctx.fillStyle = '#cbd8e8';
  ctx.font = `600 38px ${FONT}`;
  const when = new Date(o.createdAt).toLocaleString(locale, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  ctx.fillText(`${t(`age.${o.ageBand}`)} · ${t('result.cutoff', { n: o.evaluation.cutoffBpm })}`, W / 2, y + 10);
  ctx.fillStyle = '#93a5bd';
  ctx.font = `500 34px ${FONT}`;
  ctx.fillText(when, W / 2, y + 62);

  // breathing wave
  const wave = o.analysis?.waveform;
  if (wave && wave.length > 10) {
    const x0 = 110;
    const x1 = W - 110;
    const yMid = 1090;
    const amp = 62;
    let max = 1e-9;
    for (const v of wave) max = Math.max(max, Math.abs(v));
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < wave.length; i++) {
      const x = x0 + ((x1 - x0) * i) / (wave.length - 1);
      const yy = yMid - (wave[i] / max) * amp;
      if (i === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }

  // footer
  ctx.fillStyle = '#8193ab';
  ctx.font = `500 28px ${FONT}`;
  const foot = wrap(ctx, t('app.disclaimer'), W - 180);
  let fy = H - 40 - (foot.length - 1) * 38;
  for (const line of foot) {
    ctx.fillText(line, W / 2, fy);
    fy += 38;
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('card_failed'))), 'image/png');
  });
}

export type ShareOutcome = 'shared' | 'saved' | 'cancelled';

/**
 * Open the system share sheet with the card (and the video when asked).
 * Falls back to sharing text only, then to saving the card and copying the text.
 */
export async function shareResult(o: ResultOutcome, t: T, locale: string, video?: File | null): Promise<ShareOutcome> {
  const text = resultShareText(o, t, locale);
  const card = await buildResultCard(o, t, locale);
  const files: File[] = [new File([card], 'pasli-count.png', { type: 'image/png' })];
  if (video) files.push(video);

  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  try {
    if (nav.share && nav.canShare?.({ files })) {
      await nav.share({ files, text, title: t('app.name') });
      return 'shared';
    }
    // Some phones accept the picture but not a large video: try the picture alone.
    if (video && nav.share && nav.canShare?.({ files: [files[0]] })) {
      await nav.share({ files: [files[0]], text, title: t('app.name') });
      return 'shared';
    }
    if (nav.share) {
      await nav.share({ text, title: t('app.name') });
      return 'shared';
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    // fall through to saving
  }

  const url = URL.createObjectURL(card);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'pasli-count.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    /* the picture alone is still saved */
  }
  return 'saved';
}
