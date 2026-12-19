/**
 * Per-cell motion tracking (shared by the phone capture loop and the optical
 * scene model, so validation exercises exactly what the phone runs).
 *
 * Averaging the brightness of a cell throws most of the breathing away: a
 * blanket's weave moves up in one pixel and down in its neighbour, and the mean
 * barely changes. Instead each cell estimates how far its texture has shifted
 * (a Lucas-Kanade displacement against a slowly-updating reference image):
 *
 *     cur - ref  =  -dy*Gy - dx*Gx + gain*ref + offset     (least squares per cell)
 *
 * where Gy, Gx are the spatial gradients of the reference. Every textured pixel
 * then votes in the same direction instead of cancelling. Brightness gain and
 * offset are solved for in the same fit (and frames are divided by their own
 * mean first), so a flickering lamp, auto-exposure or a passing shadow is
 * absorbed there and does not register as motion.
 *
 * Output per frame: one vertical and one horizontal displacement per cell
 * (2 x 192 channels, in pixels of the 160x120 analysis frame).
 */
import { GRID_COLS, GRID_ROWS, N_CELLS } from './dsp';

export const MOTION_CHANNELS = 2 * N_CELLS;

export class MotionExtractor {
  private readonly w: number;
  private readonly h: number;
  private ref: Float32Array | null = null;
  private readonly cur: Float32Array;
  private readonly tmp: Float32Array;
  /** reference update rate per frame (about a 4 s time constant at 15 fps) */
  private readonly alpha: number;
  private readonly eps: number;
  /** frames averaged into the first reference before any shift is reported */
  private readonly warmFrames: number;
  private seen = 0;
  /** 'gain' fits brightness gain+offset with the shift; 'plain' fits the shift only */
  mode: 'gain' | 'plain' = 'gain';

  constructor(w = 160, h = 120, refFrames = 60, warmFrames = 30) {
    this.warmFrames = warmFrames;
    this.w = w;
    this.h = h;
    this.cur = new Float32Array(w * h);
    this.tmp = new Float32Array(w * h);
    this.alpha = 1 / refFrames;
    // Regulariser in normalised-intensity units: a cell with no texture reports
    // (almost) zero rather than amplified sensor noise.
    this.eps = ((w / GRID_COLS) * (h / GRID_ROWS)) * 2e-4;
  }

  reset(): void {
    this.ref = null;
    this.seen = 0;
  }

  /** True once the reference image has settled and shifts are being reported. */
  get warm(): boolean {
    return this.seen > this.warmFrames;
  }

  /** `gray`: luminance 0..255, row-major w*h. Returns MOTION_CHANNELS displacements. */
  push(gray: ArrayLike<number>): Float32Array {
    const { w, h, cur, tmp } = this;
    const n = w * h;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += gray[i];
    mean = mean / n || 1;
    const inv = 1 / mean;

    // Separable [1 2 1]/4 blur on the brightness-normalised frame (tames sensor noise).
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const l = gray[row + (x > 0 ? x - 1 : x)];
        const r = gray[row + (x < w - 1 ? x + 1 : x)];
        tmp[row + x] = (l + 2 * gray[row + x] + r) * 0.25 * inv;
      }
    }
    for (let y = 0; y < h; y++) {
      const up = (y > 0 ? y - 1 : y) * w;
      const dn = (y < h - 1 ? y + 1 : y) * w;
      const row = y * w;
      for (let x = 0; x < w; x++) cur[row + x] = (tmp[up + x] + 2 * tmp[row + x] + tmp[dn + x]) * 0.25;
    }

    const out = new Float32Array(MOTION_CHANNELS);
    // Warm-up: the first reference is the average of `warmFrames` frames. A
    // reference made from one noisy frame would shed that noise over the next
    // seconds, and every cell would show the same decay curve, which pooling
    // across cells would mistake for a shared signal.
    this.seen++;
    if (!this.ref) {
      this.ref = Float32Array.from(cur);
      return out;
    }
    const ref = this.ref;
    if (this.seen <= this.warmFrames) {
      const k = 1 / this.seen;
      for (let i = 0; i < n; i++) ref[i] += k * (cur[i] - ref[i]);
      return out;
    }
    const cw = w / GRID_COLS;
    const ch = h / GRID_ROWS;
    // Per cell, least squares for  cur - ref  =  -dy*Gy - dx*Gx + g*ref + o
    // (vertical shift, horizontal shift, brightness gain, brightness offset).
    // Solving for gain and offset alongside the shift matters: without it, a
    // one-part-in-ten-thousand change in overall brightness leaks into every
    // cell's shift as the same tiny error, and pooling hundreds of cells would
    // then find that shared error instead of the breathing.
    const P = 4;
    const M = new Float64Array(N_CELLS * P * P);
    const B = new Float64Array(N_CELLS * P);
    const a4 = new Float64Array(P);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      const cellRow = Math.min(GRID_ROWS - 1, Math.floor(y / ch)) * GRID_COLS;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        const r = ref[i];
        a4[0] = (ref[i + w] - ref[i - w]) * 0.5;
        a4[1] = (ref[i + 1] - ref[i - 1]) * 0.5;
        a4[2] = r - 1; // centred: normalised intensities sit around 1
        a4[3] = 1;
        const it = cur[i] - r;
        const c = cellRow + Math.min(GRID_COLS - 1, Math.floor(x / cw));
        const mo = c * P * P;
        const bo = c * P;
        for (let p = 0; p < P; p++) {
          B[bo + p] += a4[p] * it;
          for (let q = p; q < P; q++) M[mo + p * P + q] += a4[p] * a4[q];
        }
      }
    }
    const m = new Float64Array(P * P);
    const v = new Float64Array(P);
    for (let c = 0; c < N_CELLS; c++) {
      const mo = c * P * P;
      for (let p = 0; p < P; p++) {
        v[p] = B[c * P + p];
        for (let q = 0; q < P; q++) m[p * P + q] = q >= p ? M[mo + p * P + q] : M[mo + q * P + p];
      }
      // Regularise the two shift terms so a textureless cell reports ~0, not noise.
      m[0] += this.eps;
      m[P + 1] += this.eps;
      const lock = this.mode === 'plain' ? 1e12 : 1e-9; // 'plain' pins gain and offset to 0
      m[2 * P + 2] += lock;
      m[3 * P + 3] += lock;
      // Gaussian elimination with partial pivoting (4x4).
      let ok = true;
      for (let col = 0; col < P && ok; col++) {
        let piv = col;
        for (let r2 = col + 1; r2 < P; r2++) if (Math.abs(m[r2 * P + col]) > Math.abs(m[piv * P + col])) piv = r2;
        if (Math.abs(m[piv * P + col]) < 1e-14) {
          ok = false;
          break;
        }
        if (piv !== col) {
          for (let q = 0; q < P; q++) {
            const t = m[col * P + q];
            m[col * P + q] = m[piv * P + q];
            m[piv * P + q] = t;
          }
          const t = v[col];
          v[col] = v[piv];
          v[piv] = t;
        }
        for (let r2 = col + 1; r2 < P; r2++) {
          const f = m[r2 * P + col] / m[col * P + col];
          if (f === 0) continue;
          for (let q = col; q < P; q++) m[r2 * P + q] -= f * m[col * P + q];
          v[r2] -= f * v[col];
        }
      }
      if (!ok) continue;
      for (let r2 = P - 1; r2 >= 0; r2--) {
        let acc = v[r2];
        for (let q = r2 + 1; q < P; q++) acc -= m[r2 * P + q] * v[q];
        v[r2] = acc / m[r2 * P + r2];
      }
      out[c] = -v[0];
      out[N_CELLS + c] = -v[1];
    }
    // Slowly follow the scene so a child who settles into a new position is re-referenced.
    const a = this.alpha;
    for (let i = 0; i < n; i++) ref[i] += a * (cur[i] - ref[i]);
    return out;
  }
}
