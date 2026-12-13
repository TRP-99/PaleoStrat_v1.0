import {
  AgeModelMethod,
  AgeModelPoint,
  AgeModelResult,
  BinnedRoCPoint,
  CoreDataset,
  CoreHiatus,
  CoreSample,
  DescriptiveStatRow,
  DiversityMetricsRow,
  ScaleMode,
  TaxonMeta,
  TransformationRecord,
  TrendTestRow,
  ValidationIssue,
} from '../types/paleo';

const INTCAL_ANCHORS: [number, number][] = [
  [0, 0],
  [200, 210],
  [500, 525],
  [1000, 925],
  [1500, 1380],
  [2000, 1950],
  [2500, 2580],
  [3000, 3200],
  [3500, 3780],
  [4000, 4470],
  [4500, 5150],
  [5000, 5740],
  [5500, 6300],
  [6000, 6840],
  [6500, 7420],
  [7000, 7840],
  [7500, 8330],
  [8000, 8880],
  [8500, 9500],
  [9000, 10190],
  [9500, 10790],
  [10000, 11470],
  [10500, 12460],
  [11000, 12910],
  [12000, 13880],
  [13000, 15560],
  [14000, 17020],
  [15000, 18310],
  [18000, 21880],
  [20000, 24020],
  [25000, 29180],
  [30000, 34320],
  [40000, 43450],
  [50000, 53500],
];

export type RadiocarbonCurve = 'intcal20' | 'shcal20' | 'marine20';

export function calibrate14C(
  age14C: number,
  error14C: number,
  reservoirOffset: number = 0,
  curve: RadiocarbonCurve = 'intcal20'
): {
  calAge: number;
  calMin: number;
  calMax: number;
} {
  // SHCal20 averages ~40 14C yr offset relative to IntCal20; Marine20 includes ~405 yr global surface ocean reservoir before regional ΔR
  const curveBaseOffset = curve === 'shcal20' ? 40 : curve === 'marine20' ? 405 : 0;
  const corrected = Math.max(0, age14C - curveBaseOffset - reservoirOffset);
  const interp = (val: number): number => {
    if (val <= 0) return 0;
    for (let i = 1; i < INTCAL_ANCHORS.length; i++) {
      const [u0, c0] = INTCAL_ANCHORS[i - 1];
      const [u1, c1] = INTCAL_ANCHORS[i];
      if (val <= u1) {
        const t = (val - u0) / (u1 - u0);
        return c0 + t * (c1 - c0);
      }
    }
    return val * 1.07;
  };
  const errInflation = curve === 'marine20' ? Math.hypot(error14C, 35) : curve === 'shcal20' ? Math.hypot(error14C, 15) : error14C;
  const calAge = Math.round(interp(corrected));
  const calMin = Math.max(0, Math.round(interp(Math.max(0, corrected - 2 * errInflation))));
  const calMax = Math.round(interp(corrected + 2 * errInflation));
  return { calAge, calMin, calMax };
}

export function computeSampleSums(samples: CoreSample[], taxa: TaxonMeta[]): Record<string, number> {
  const sumTaxa = taxa.filter((t) => t.includeInSum);
  const sums: Record<string, number> = {};
  for (const s of samples) {
    let total = 0;
    for (const t of sumTaxa) {
      const v = s.counts[t.id];
      if (v !== null && v !== undefined && Number.isFinite(v)) {
        total += Math.max(0, v);
      }
    }
    sums[s.id] = total;
  }
  return sums;
}

export function estimateSampleSedRates(samples: CoreSample[]): Record<string, number> {
  const sorted = [...samples].sort((a, b) => a.depth - b.depth);
  const rates: Record<string, number> = {};
  const valid = sorted.filter((s) => s.age !== null && Number.isFinite(s.age));
  if (valid.length < 2) {
    for (const s of sorted) rates[s.id] = 0.05;
    return rates;
  }

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    let prev = valid[0];
    let next = valid[valid.length - 1];
    for (let j = 0; j < valid.length - 1; j++) {
      if (s.depth >= valid[j].depth && s.depth <= valid[j + 1].depth) {
        prev = valid[j];
        next = valid[j + 1];
        break;
      }
    }
    if (s.depth < valid[0].depth) {
      prev = valid[0];
      next = valid[1];
    } else if (s.depth > valid[valid.length - 1].depth) {
      prev = valid[valid.length - 2];
      next = valid[valid.length - 1];
    }
    const dz = Math.abs(next.depth - prev.depth);
    const dt = Math.abs((next.age ?? 0) - (prev.age ?? 0));
    rates[s.id] = dt > 0 && dz > 0 ? dz / dt : 0.05;
  }
  return rates;
}

/**
 * Returns null if underlying count is explicitly missing (NA).
 */
export function getTransformedValueOrNull(
  sample: CoreSample,
  taxon: TaxonMeta,
  mode: ScaleMode,
  sampleSum: number,
  sedRate: number
): number | null {
  const rawVal = sample.counts[taxon.id];
  if (rawVal === null || rawVal === undefined || !Number.isFinite(rawVal)) return null;
  if (mode === 'raw' || taxon.group === 'Geochemistry' || rawVal < 0) return rawVal;
  const raw = Math.max(0, rawVal);
  if (mode === 'percentage') {
    return sampleSum > 0 ? (raw / sampleSum) * 100 : 0;
  }
  const spike = sample.exoticSpike > 0 ? sample.exoticSpike : 1;
  const vol = sample.volume > 0 ? sample.volume : 1;
  const added = sample.exoticAdded > 0 ? sample.exoticAdded : 18583;
  const conc = (raw * added) / (spike * vol);
  if (mode === 'concentration') return conc;
  return conc * Math.max(0.0001, sedRate);
}

export function getTransformedValue(
  sample: CoreSample,
  taxon: TaxonMeta,
  mode: ScaleMode,
  sampleSum: number,
  sedRate: number
): number {
  return getTransformedValueOrNull(sample, taxon, mode, sampleSum, sedRate) ?? 0;
}

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let k = 0; k < n; k++) {
    let maxRow = k;
    for (let i = k + 1; i < n; i++) {
      if (Math.abs(M[i][k]) > Math.abs(M[maxRow][k])) maxRow = i;
    }
    [M[k], M[maxRow]] = [M[maxRow], M[k]];
    const pivot = Math.abs(M[k][k]) < 1e-12 ? 1e-12 : M[k][k];
    for (let j = k; j <= n; j++) M[k][j] /= pivot;
    for (let i = 0; i < n; i++) {
      if (i === k) continue;
      const factor = M[i][k];
      for (let j = k; j <= n; j++) {
        M[i][j] -= factor * M[k][j];
      }
    }
  }
  return M.map((row) => row[n]);
}

function buildNaturalCubicSpline(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  if (n < 2) return () => ys[0] ?? 0;
  if (n === 2) {
    const slope = (ys[1] - ys[0]) / (xs[1] - xs[0] || 1);
    return (x) => ys[0] + slope * (x - xs[0]);
  }
  const h: number[] = [];
  for (let i = 0; i < n - 1; i++) h.push(Math.max(1e-6, xs[i + 1] - xs[i]));

  const alpha = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    alpha[i] = (3 / h[i]) * (ys[i + 1] - ys[i]) - (3 / h[i - 1]) * (ys[i] - ys[i - 1]);
  }

  const l = new Array(n).fill(1);
  const mu = new Array(n).fill(0);
  const z = new Array(n).fill(0);

  for (let i = 1; i < n - 1; i++) {
    l[i] = 2 * (xs[i + 1] - xs[i - 1]) - h[i - 1] * mu[i - 1];
    mu[i] = h[i] / l[i];
    z[i] = (alpha[i] - h[i - 1] * z[i - 1]) / l[i];
  }

  const c = new Array(n).fill(0);
  const b = new Array(n - 1).fill(0);
  const d = new Array(n - 1).fill(0);

  for (let j = n - 2; j >= 0; j--) {
    c[j] = z[j] - mu[j] * c[j + 1];
    b[j] = (ys[j + 1] - ys[j]) / h[j] - (h[j] * (c[j + 1] + 2 * c[j])) / 3;
    d[j] = (c[j + 1] - c[j]) / (3 * h[j]);
  }

  return (x: number) => {
    if (x <= xs[0]) return ys[0] + b[0] * (x - xs[0]);
    if (x >= xs[n - 1]) {
      const lastSlope = b[n - 2] + 2 * c[n - 2] * h[n - 2] + 3 * d[n - 2] * h[n - 2] * h[n - 2];
      return ys[n - 1] + lastSlope * (x - xs[n - 1]);
    }
    let idx = 0;
    for (let i = 0; i < n - 1; i++) {
      if (x >= xs[i] && x <= xs[i + 1]) {
        idx = i;
        break;
      }
    }
    const dx = x - xs[idx];
    return ys[idx] + b[idx] * dx + c[idx] * dx * dx + d[idx] * dx * dx * dx;
  };
}

function buildPCHIP(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  if (n < 2) return () => ys[0] ?? 0;
  if (n === 2) {
    const slope = (ys[1] - ys[0]) / (xs[1] - xs[0] || 1);
    return (x) => ys[0] + slope * (x - xs[0]);
  }
  const h: number[] = [];
  const delta: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const hi = Math.max(1e-6, xs[i + 1] - xs[i]);
    h.push(hi);
    delta.push((ys[i + 1] - ys[i]) / hi);
  }

  const m = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    if (delta[i - 1] * delta[i] > 0) {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
    } else {
      m[i] = 0;
    }
  }
  m[0] = ((2 * h[0] + h[1]) * delta[0] - h[0] * delta[1]) / (h[0] + h[1]);
  if (m[0] * delta[0] <= 0) m[0] = 0;
  else if (Math.abs(m[0]) > 3 * Math.abs(delta[0])) m[0] = 3 * delta[0];

  m[n - 1] = ((2 * h[n - 2] + h[n - 3]) * delta[n - 2] - h[n - 2] * delta[n - 3]) / (h[n - 2] + h[n - 3]);
  if (m[n - 1] * delta[n - 2] <= 0) m[n - 1] = 0;
  else if (Math.abs(m[n - 1]) > 3 * Math.abs(delta[n - 2])) m[n - 1] = 3 * delta[n - 2];

  return (x: number) => {
    if (x <= xs[0]) return ys[0] + m[0] * (x - xs[0]);
    if (x >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (x - xs[n - 1]);
    let idx = 0;
    for (let i = 0; i < n - 1; i++) {
      if (x >= xs[i] && x <= xs[i + 1]) {
        idx = i;
        break;
      }
    }
    const t = (x - xs[idx]) / h[idx];
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return h00 * ys[idx] + h10 * h[idx] * m[idx] + h01 * ys[idx + 1] + h11 * h[idx] * m[idx + 1];
  };
}

function buildLOESS(
  xs: number[],
  ys: number[],
  halfErrs: number[],
  span: number
): (x: number) => number {
  const n = xs.length;
  const k = Math.max(2, Math.min(n, Math.ceil(Math.max(0.35, Math.min(1, span)) * n)));
  const spanRange = Math.max(1, xs[n - 1] - xs[0]);
  return (x: number) => {
    const dists = xs
      .map((xi, i) => ({ d: Math.abs(x - xi), i }))
      .sort((a, b) => a.d - b.d);
    const maxDist = Math.max(spanRange * 0.15, dists[k - 1]?.d ?? 1);
    let sw = 0;
    let swx = 0;
    let swy = 0;
    let swxx = 0;
    let swxy = 0;
    for (let j = 0; j < n; j++) {
      const u = Math.min(1, Math.abs(x - xs[j]) / (maxDist * 1.15));
      const tricube = Math.pow(1 - Math.pow(u, 3), 3);
      const errW = 1 / Math.max(1, halfErrs[j] * halfErrs[j]);
      const w = tricube * errW;
      if (w <= 0) continue;
      const dx = xs[j] - x;
      sw += w;
      swx += w * dx;
      swy += w * ys[j];
      swxx += w * dx * dx;
      swxy += w * dx * ys[j];
    }
    if (sw <= 1e-12) return ys[0] ?? 0;
    const denom = sw * swxx - swx * swx;
    if (Math.abs(denom) < 1e-12) return swy / sw;
    const intercept = (swxx * swy - swx * swxy) / denom;
    return intercept;
  };
}

function buildPenalizedSmoothingSpline(
  xs: number[],
  ys: number[],
  halfErrs: number[],
  smoothingParam: number
): (x: number) => number {
  const minX = xs[0];
  const maxX = xs[xs.length - 1];
  const gridN = 64;
  const gridX = Array.from({ length: gridN }, (_, i) => minX + (i / (gridN - 1)) * (maxX - minX));
  const A: number[][] = Array.from({ length: gridN }, () => new Array(gridN).fill(0));
  const b = new Array(gridN).fill(0);

  // Anchor data fidelity mapped onto linear grid weights
  for (let dIdx = 0; dIdx < xs.length; dIdx++) {
    const pos = ((xs[dIdx] - minX) / Math.max(1e-6, maxX - minX)) * (gridN - 1);
    const g0 = Math.min(gridN - 2, Math.max(0, Math.floor(pos)));
    const frac = pos - g0;
    const w = 1 / Math.max(1, (halfErrs[dIdx] / 40) * (halfErrs[dIdx] / 40));
    const c0 = 1 - frac;
    const c1 = frac;
    A[g0][g0] += w * c0 * c0;
    A[g0][g0 + 1] += w * c0 * c1;
    A[g0 + 1][g0] += w * c0 * c1;
    A[g0 + 1][g0 + 1] += w * c1 * c1;
    b[g0] += w * c0 * ys[dIdx];
    b[g0 + 1] += w * c1 * ys[dIdx];
  }

  // Second-derivative roughness penalty lambda * D^T D
  const lam = Math.pow(10, -1 + Math.max(0.05, Math.min(0.95, smoothingParam)) * 4.5);
  for (let i = 1; i < gridN - 1; i++) {
    const rows = [i - 1, i, i + 1];
    const coef = [1, -2, 1];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        A[rows[r]][rows[c]] += lam * coef[r] * coef[c];
      }
    }
  }
  // Tiny ridge for numerical stability
  for (let i = 0; i < gridN; i++) A[i][i] += 1e-6;

  const fitted = solveLinearSystem(A, b);
  return buildNaturalCubicSpline(gridX, fitted);
}

/**
 * Akima (1970) local cubic spline: suppresses overshoot/ringing across abrupt rate changes.
 */
function buildAkimaSpline(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  if (n < 2) return () => ys[0] ?? 0;
  if (n === 2) {
    const slope = (ys[1] - ys[0]) / (xs[1] - xs[0] || 1);
    return (x) => ys[0] + slope * (x - xs[0]);
  }
  if (n === 3) {
    return buildPCHIP(xs, ys);
  }
  const h: number[] = [];
  const s: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const hi = Math.max(1e-6, xs[i + 1] - xs[i]);
    h.push(hi);
    s.push((ys[i + 1] - ys[i]) / hi);
  }
  // Extrapolate two ghost slopes on each boundary per Akima (1970)
  const m = (idx: number): number => {
    if (idx === -2) return 3 * s[0] - 2 * s[1];
    if (idx === -1) return 2 * s[0] - s[1];
    if (idx === n - 1) return 2 * s[n - 2] - s[n - 3];
    if (idx === n) return 3 * s[n - 2] - 2 * s[n - 3];
    return s[idx];
  };
  const d: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const w1 = Math.abs(m(i + 1) - m(i));
    const w2 = Math.abs(m(i - 1) - m(i - 2));
    if (w1 + w2 > 1e-12) {
      d[i] = (w1 * m(i - 1) + w2 * m(i)) / (w1 + w2);
    } else {
      d[i] = 0.5 * (m(i - 1) + m(i));
    }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0] + d[0] * (x - xs[0]);
    if (x >= xs[n - 1]) return ys[n - 1] + d[n - 1] * (x - xs[n - 1]);
    let idx = 0;
    for (let i = 0; i < n - 1; i++) {
      if (x >= xs[i] && x <= xs[i + 1]) {
        idx = i;
        break;
      }
    }
    const dx = x - xs[idx];
    const hi = h[idx];
    const c2 = (3 * s[idx] - 2 * d[idx] - d[idx + 1]) / hi;
    const c3 = (d[idx] + d[idx + 1] - 2 * s[idx]) / (hi * hi);
    return ys[idx] + d[idx] * dx + c2 * dx * dx + c3 * dx * dx * dx;
  };
}

/**
 * Deterministic PRNG + Box-Muller + Gamma sampler for reproducible Bayesian age-depth ensembles.
 */
function createSeededRNG(seedInit = 1337) {
  let s = seedInit >>> 0;
  const next = () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const randn = () => {
    const u1 = Math.max(1e-9, next());
    const u2 = next();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  const gamma = (shape: number): number => {
    const k = Math.max(0.15, shape);
    if (k < 1) {
      return gamma(k + 1) * Math.pow(Math.max(1e-9, next()), 1 / k);
    }
    const d = k - 1 / 3;
    const c = 1 / Math.sqrt(9 * d);
    for (let guard = 0; guard < 64; guard++) {
      let x = randn();
      let v = 1 + c * x;
      if (v <= 0) continue;
      v = v * v * v;
      const u = Math.max(1e-9, next());
      if (u < 1 - 0.0331 * x * x * x * x) return d * v;
      if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
    }
    return k;
  };
  const poisson = (lambda: number): number => {
    const L = Math.exp(-Math.min(30, Math.max(0.05, lambda)));
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= Math.max(1e-9, next());
    } while (p > L && k < 80);
    return k - 1;
  };
  return { next, randn, gamma, poisson };
}

function evalPiecewiseLinear(xs: number[], ys: number[], x: number): number {
  const n = xs.length;
  if (n === 0) return 0;
  if (n === 1) return ys[0];
  if (x <= xs[0]) {
    const slope = (ys[1] - ys[0]) / Math.max(1e-6, xs[1] - xs[0]);
    return ys[0] + slope * (x - xs[0]);
  }
  if (x >= xs[n - 1]) {
    const slope = (ys[n - 1] - ys[n - 2]) / Math.max(1e-6, xs[n - 1] - xs[n - 2]);
    return ys[n - 1] + slope * (x - xs[n - 1]);
  }
  for (let i = 0; i < n - 1; i++) {
    if (x >= xs[i] && x <= xs[i + 1]) {
      const t = (x - xs[i]) / Math.max(1e-6, xs[i + 1] - xs[i]);
      return ys[i] + t * (ys[i + 1] - ys[i]);
    }
  }
  return ys[0];
}

type AgeAnchorDate = {
  id: string;
  depth: number;
  calAge: number;
  calMin: number;
  calMax: number;
  active: boolean;
};

function solveAgeSegment(
  segDates: AgeAnchorDate[],
  gridDepths: number[],
  segSamples: CoreSample[],
  method: AgeModelMethod,
  polyDegree: number,
  modelParam: number,
  segmentIdx: number,
  fallbackDepTime: number,
  previousBottomAge?: number,
  explicitGapYears?: number
): {
  curve: AgeModelPoint[];
  samplePredictions: AgeModelResult['samplePredictions'];
  anchorPreds: number[];
  warnings: string[];
} {
  const warnings: string[] = [];

  if (segDates.length < 2) {
    const depTime = Math.max(1, fallbackDepTime);
    const sedRate = 1 / depTime;
    let refDepth = gridDepths[0] ?? 0;
    let refAge =
      previousBottomAge !== undefined
        ? previousBottomAge + Math.max(0, explicitGapYears ?? 250)
        : 0;
    let baseErr = 120;

    if (segDates.length === 1) {
      refDepth = segDates[0].depth;
      refAge = segDates[0].calAge;
      baseErr = Math.max(30, (segDates[0].calMax - segDates[0].calMin) / 2);
      warnings.push(
        `Stratigraphic segment ${segmentIdx + 1} (${Math.round(gridDepths[0] ?? 0)}–${Math.round(
          gridDepths[gridDepths.length - 1] ?? 0
        )} cm) has only 1 active date; projecting slope (${depTime.toFixed(1)} yr/cm) from that anchor.`
      );
    } else {
      warnings.push(
        `Stratigraphic segment ${segmentIdx + 1} (${Math.round(gridDepths[0] ?? 0)}–${Math.round(
          gridDepths[gridDepths.length - 1] ?? 0
        )} cm) has 0 active dates; extrapolating across hiatus gap using core accumulation rate.`
      );
    }

    const evalLin = (d: number) => Math.max(-75, refAge + (d - refDepth) * depTime);
    const evalErr = (d: number) => baseErr + Math.abs(d - refDepth) * 4.5;

    const curve: AgeModelPoint[] = gridDepths.map((d) => {
      const age = evalLin(d);
      const err = evalErr(d);
      return {
        depth: d,
        age,
        lower95: Math.max(-75, age - err),
        upper95: age + err,
        sedRate,
        depTime,
        segment: segmentIdx,
      };
    });

    const samplePredictions = segSamples.map((s) => {
      const age = Math.round(evalLin(s.depth));
      const err = evalErr(s.depth);
      return {
        sampleId: s.id,
        depth: s.depth,
        age,
        lower95: Math.round(Math.max(-75, age - err)),
        upper95: Math.round(age + err),
        sedRate,
        depTime,
      };
    });

    const anchorPreds = segDates.map((d) => evalLin(d.depth));
    return { curve, samplePredictions, anchorPreds, warnings };
  }

  for (let i = 1; i < segDates.length; i++) {
    if (segDates[i].calAge < segDates[i - 1].calAge) {
      warnings.push(
        `Chronological reversal detected between ${segDates[i - 1].depth} cm (${segDates[i - 1].calAge} BP) and ${segDates[i].depth} cm (${segDates[i].calAge} BP).`
      );
    }
  }

  const xs = segDates.map((d) => d.depth);
  const ys = segDates.map((d) => d.calAge);
  const halfErrs = segDates.map((d) => Math.max(25, (d.calMax - d.calMin) / 2));
  const minDepth = gridDepths[0] ?? xs[0];
  const maxDepth = gridDepths[gridDepths.length - 1] ?? xs[xs.length - 1];

  const isStochasticEnsemble =
    method === 'bayesian_mc' ||
    method === 'bacon_piecewise' ||
    method === 'bchron_compound' ||
    method === 'oxcal_psequence';

  if (isStochasticEnsemble) {
    const iterations = 250;
    const rng = createSeededRNG(
      (method === 'bacon_piecewise'
        ? 4109
        : method === 'bchron_compound'
        ? 7331
        : method === 'oxcal_psequence'
        ? 8821
        : 2026) +
        segmentIdx * 101
    );
    const gridEnsemble: number[][] = Array.from({ length: gridDepths.length }, () => []);
    const sampleEnsemble: number[][] = Array.from({ length: segSamples.length }, () => []);
    const anchorEnsemble: number[][] = Array.from({ length: xs.length }, () => []);
    const clampedParam = Math.max(0.15, Math.min(0.95, modelParam));

    for (let iter = 0; iter < iterations; iter++) {
      const drawn = ys.map((y, k) => y + rng.randn() * (halfErrs[k] / 1.96));
      for (let k = 1; k < drawn.length; k++) {
        const minGap = Math.max(1, (xs[k] - xs[k - 1]) * 0.25);
        if (drawn[k] < drawn[k - 1] + minGap) {
          drawn[k] = drawn[k - 1] + minGap;
        }
      }

      let pathEval: (x: number) => number;

      if (method === 'bacon_piecewise') {
        const nSec = Math.max(10, Math.min(30, xs.length * 4));
        const dStart = minDepth;
        const dEnd = Math.max(minDepth + 1, maxDepth);
        const secThickness = (dEnd - dStart) / nSec;
        const secBounds = Array.from({ length: nSec + 1 }, (_, j) => dStart + j * secThickness);
        const memory = clampedParam;

        const secAges: number[] = new Array(nSec + 1).fill(0);
        const rates = new Array(nSec).fill(10);
        for (let j = 0; j < nSec; j++) {
          const midD = 0.5 * (secBounds[j] + secBounds[j + 1]);
          let segRate = (drawn[drawn.length - 1] - drawn[0]) / Math.max(1, xs[xs.length - 1] - xs[0]);
          for (let a = 0; a < xs.length - 1; a++) {
            if (midD >= xs[a] && midD <= xs[a + 1]) {
              segRate = (drawn[a + 1] - drawn[a]) / Math.max(1e-3, xs[a + 1] - xs[a]);
              break;
            }
          }
          const baseSlope = Math.max(0.5, segRate);
          const gammaNoise = rng.gamma(4.5) / 4.5;
          rates[j] = j === 0 ? baseSlope * gammaNoise : memory * rates[j - 1] + (1 - memory) * baseSlope * gammaNoise;
        }

        secAges[0] = evalPiecewiseLinear(xs, drawn, secBounds[0]);
        for (let j = 0; j < nSec; j++) {
          secAges[j + 1] = secAges[j] + Math.max(0.5 * secThickness, rates[j] * secThickness);
        }

        for (let k = 0; k < xs.length; k++) {
          const nearIdx = Math.round(((xs[k] - dStart) / (dEnd - dStart)) * nSec);
          const idx = Math.max(0, Math.min(nSec, nearIdx));
          const offset = (drawn[k] - secAges[idx]) * 0.68;
          for (let j = 0; j <= nSec; j++) {
            const decay = Math.exp(-Math.abs(j - idx) / Math.max(2, nSec * 0.25));
            secAges[j] += offset * decay;
          }
        }
        for (let j = 1; j <= nSec; j++) {
          const minStep = 0.25 * secThickness;
          if (secAges[j] < secAges[j - 1] + minStep) secAges[j] = secAges[j - 1] + minStep;
        }
        pathEval = (x: number) => evalPiecewiseLinear(secBounds, secAges, x);
      } else if (method === 'bchron_compound') {
        const nSub = Math.max(24, Math.min(48, xs.length * 6));
        const dStart = minDepth;
        const dEnd = Math.max(minDepth + 1, maxDepth);
        const gridX = Array.from({ length: nSub + 1 }, (_, j) => dStart + (j / nSub) * (dEnd - dStart));
        const gridY = new Array(nSub + 1).fill(0);

        const allKnotsX = [dStart, ...xs.filter((x) => x > dStart + 1e-6 && x < dEnd - 1e-6), dEnd];
        const allKnotsY = allKnotsX.map((kx) => evalPiecewiseLinear(xs, drawn, kx));
        for (let k = 1; k < allKnotsY.length; k++) {
          const minStep = Math.max(0.5, (allKnotsX[k] - allKnotsX[k - 1]) * 0.2);
          if (allKnotsY[k] < allKnotsY[k - 1] + minStep) allKnotsY[k] = allKnotsY[k - 1] + minStep;
        }

        const shapeScale = Math.max(0.35, 3.2 - clampedParam * 2.5);
        for (let j = 0; j < gridX.length; j++) {
          const d = gridX[j];
          let seg = 0;
          for (let k = 0; k < allKnotsX.length - 1; k++) {
            if (d >= allKnotsX[k] && d <= allKnotsX[k + 1]) {
              seg = k;
              break;
            }
          }
          gridY[j] = evalPiecewiseLinear(allKnotsX, allKnotsY, d);
          if (seg < allKnotsX.length - 1 && j > 0 && d > allKnotsX[seg] && d < allKnotsX[seg + 1]) {
            const dz = allKnotsX[seg + 1] - allKnotsX[seg];
            const dt = allKnotsY[seg + 1] - allKnotsY[seg];
            const u = (d - allKnotsX[seg]) / Math.max(1e-6, dz);
            const pulses = rng.poisson(1.5 + clampedParam * 3.5);
            const jumpScale = pulses > 0 ? rng.gamma(shapeScale) / shapeScale : 0.4;
            const bridge = (u - 0.5) * 0.35 * (jumpScale - 1) * (4 * u * (1 - u)) * dt;
            gridY[j] = allKnotsY[seg] + u * dt + bridge;
          }
        }
        for (let j = 1; j < gridY.length; j++) {
          const minStep = 0.2 * (gridX[j] - gridX[j - 1]);
          if (gridY[j] < gridY[j - 1] + minStep) gridY[j] = gridY[j - 1] + minStep;
        }
        pathEval = (x: number) => evalPiecewiseLinear(gridX, gridY, x);
      } else if (method === 'oxcal_psequence') {
        const kRigidity = 0.08 * Math.pow(10, 2.0 * clampedParam);
        const subSteps = 36;
        const dStart = minDepth;
        const dEnd = Math.max(minDepth + 1, maxDepth);
        const gridX = Array.from({ length: subSteps + 1 }, (_, j) => dStart + (j / subSteps) * (dEnd - dStart));
        const gridY: number[] = new Array(subSteps + 1).fill(0);

        for (let j = 0; j <= subSteps; j++) {
          const d = gridX[j];
          const baseAge = evalPiecewiseLinear(xs, drawn, d);
          let bridgeNoise = 0;
          for (let a = 0; a < xs.length - 1; a++) {
            if (d > xs[a] && d < xs[a + 1]) {
              const dz = xs[a + 1] - xs[a];
              const dt = drawn[a + 1] - drawn[a];
              const u = (d - xs[a]) / Math.max(1e-6, dz);
              const sigmaBridge = (dt / Math.sqrt(Math.max(1, kRigidity * dz))) * Math.sqrt(u * (1 - u));
              bridgeNoise = rng.randn() * sigmaBridge;
              break;
            }
          }
          gridY[j] = baseAge + bridgeNoise;
        }
        for (let j = 1; j <= subSteps; j++) {
          const minStep = 0.2 * (gridX[j] - gridX[j - 1]);
          if (gridY[j] < gridY[j - 1] + minStep) gridY[j] = gridY[j - 1] + minStep;
        }
        pathEval = (x: number) => evalPiecewiseLinear(gridX, gridY, x);
      } else {
        pathEval = buildPCHIP(xs, drawn);
      }

      gridDepths.forEach((d, idx) => gridEnsemble[idx].push(Math.max(-75, pathEval(d))));
      segSamples.forEach((s, idx) => sampleEnsemble[idx].push(Math.max(-75, pathEval(s.depth))));
      xs.forEach((xd, idx) => anchorEnsemble[idx].push(Math.max(-75, pathEval(xd))));
    }

    const q = (arr: number[], p: number) => {
      const sorted = [...arr].sort((a, b) => a - b);
      const pos = Math.max(0, Math.min(sorted.length - 1, p * (sorted.length - 1)));
      const lo = Math.floor(pos);
      const hi = Math.ceil(pos);
      return sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo]);
    };

    const gridMedians = gridEnsemble.map((vals) => q(vals, 0.5));
    const curve: AgeModelPoint[] = gridDepths.map((d, i) => {
      const age = gridMedians[i];
      const lower95 = Math.max(-75, q(gridEnsemble[i], 0.025));
      const upper95 = q(gridEnsemble[i], 0.975);
      const dAge =
        i > 0 && i < gridDepths.length - 1
          ? (gridMedians[i + 1] - gridMedians[i - 1]) / Math.max(1e-3, gridDepths[i + 1] - gridDepths[i - 1])
          : i === 0 && gridDepths.length > 1
          ? (gridMedians[1] - gridMedians[0]) / Math.max(1e-3, gridDepths[1] - gridDepths[0])
          : gridDepths.length > 1
          ? (gridMedians[i] - gridMedians[i - 1]) / Math.max(1e-3, gridDepths[i] - gridDepths[i - 1])
          : fallbackDepTime;
      const depTime = Math.max(0.5, dAge);
      return { depth: d, age, lower95, upper95, sedRate: 1 / depTime, depTime, segment: segmentIdx };
    });

    const samplePredictions = segSamples.map((s, idx) => {
      const vals = sampleEnsemble[idx];
      const age = Math.round(q(vals, 0.5));
      const lower95 = Math.round(Math.max(-75, q(vals, 0.025)));
      const upper95 = Math.round(q(vals, 0.975));
      let nearest = curve[0];
      let bestDist = Infinity;
      for (const pt of curve) {
        const dist = Math.abs(pt.depth - s.depth);
        if (dist < bestDist) {
          bestDist = dist;
          nearest = pt;
        }
      }
      return {
        sampleId: s.id,
        depth: s.depth,
        age,
        lower95,
        upper95,
        sedRate: nearest?.sedRate ?? 0.05,
        depTime: nearest?.depTime ?? 20,
      };
    });

    const anchorPreds = xs.map((_, i) => q(anchorEnsemble[i], 0.5));
    return { curve, samplePredictions, anchorPreds, warnings };
  }

  let evalAge: (x: number) => number;
  if (method === 'linear') {
    evalAge = (x: number) => evalPiecewiseLinear(xs, ys, x);
  } else if (method === 'spline') {
    evalAge = buildNaturalCubicSpline(xs, ys);
  } else if (method === 'akima') {
    evalAge = buildAkimaSpline(xs, ys);
  } else if (method === 'pchip') {
    evalAge = buildPCHIP(xs, ys);
  } else if (method === 'loess') {
    evalAge = buildLOESS(xs, ys, halfErrs, modelParam);
  } else if (method === 'smooth_spline') {
    evalAge = buildPenalizedSmoothingSpline(xs, ys, halfErrs, modelParam);
  } else {
    const deg = method === 'wls_linear' ? 1 : Math.min(Math.max(1, polyDegree), Math.min(4, xs.length - 1));
    const xMin = xs[0];
    const xSpan = Math.max(1, xs[xs.length - 1] - xMin);
    const normX = (x: number) => (x - xMin) / xSpan;
    const weights = halfErrs.map((e) => 1 / Math.max(1, e * e));
    const m = deg + 1;
    const A = Array.from({ length: m }, () => new Array(m).fill(0));
    const b = new Array(m).fill(0);

    for (let k = 0; k < xs.length; k++) {
      const nx = normX(xs[k]);
      const w = weights[k];
      for (let i = 0; i < m; i++) {
        b[i] += w * ys[k] * Math.pow(nx, i);
        for (let j = 0; j < m; j++) A[i][j] += w * Math.pow(nx, i + j);
      }
    }
    const coeffs = solveLinearSystem(A, b);
    evalAge = (x: number) => {
      const nx = normX(x);
      let sum = 0;
      for (let i = 0; i < coeffs.length; i++) sum += coeffs[i] * Math.pow(nx, i);
      return sum;
    };
  }

  const evalError = (x: number): number => {
    if (x <= xs[0]) return halfErrs[0] + Math.abs(xs[0] - x) * 4;
    if (x >= xs[xs.length - 1]) return halfErrs[xs.length - 1] + Math.abs(x - xs[xs.length - 1]) * 4;
    for (let i = 0; i < xs.length - 1; i++) {
      if (x >= xs[i] && x <= xs[i + 1]) {
        const t = (x - xs[i]) / (xs[i + 1] - xs[i] || 1);
        const base = halfErrs[i] + t * (halfErrs[i + 1] - halfErrs[i]);
        const bow = 4 * t * (1 - t) * Math.min(250, Math.abs(ys[i + 1] - ys[i]) * 0.08);
        return base + bow;
      }
    }
    return halfErrs[0];
  };

  const curve: AgeModelPoint[] = [];
  let hasNegativeSlope = false;
  for (const d of gridDepths) {
    const age = Math.max(-75, evalAge(d));
    const err = evalError(d);
    const h = 0.5;
    const dAge = evalAge(d + h) - evalAge(d - h);
    const rawDepTime = dAge / (2 * h);
    if (rawDepTime <= 0) hasNegativeSlope = true;
    const depTime = Math.max(0.5, rawDepTime);
    const sedRate = 1 / depTime;
    curve.push({
      depth: d,
      age,
      lower95: Math.max(-75, age - err),
      upper95: age + err,
      sedRate,
      depTime,
      segment: segmentIdx,
    });
  }

  if (hasNegativeSlope) {
    warnings.push(
      `${method.toUpperCase()} produces a negative or zero age-depth slope (age reversal) at one or more depths. Consider Monotone PCHIP or Bayesian Monte Carlo.`
    );
  }

  const samplePredictions = segSamples.map((s) => {
    const age = Math.round(Math.max(-75, evalAge(s.depth)));
    const err = evalError(s.depth);
    const h = 0.5;
    const dAge = evalAge(s.depth + h) - evalAge(s.depth - h);
    const depTime = Math.max(0.5, dAge / (2 * h));
    const sedRate = 1 / depTime;
    return {
      sampleId: s.id,
      depth: s.depth,
      age,
      lower95: Math.round(Math.max(-75, age - err)),
      upper95: Math.round(age + err),
      sedRate,
      depTime,
    };
  });

  const anchorPreds = xs.map((x) => Math.max(-75, evalAge(x)));
  return { curve, samplePredictions, anchorPreds, warnings };
}

export function computeAgeDepthModel(
  dates: AgeAnchorDate[],
  samples: CoreSample[],
  method: AgeModelMethod,
  polyDegree: number = 2,
  modelParam: number = 0.6,
  hiatuses: CoreHiatus[] = []
): AgeModelResult {
  const activeDates = [...dates].filter((d) => d.active).sort((a, b) => a.depth - b.depth);
  const warnings: string[] = [];

  if (activeDates.length < 2) {
    warnings.push('At least 2 active chronological control points are required.');
    return {
      method,
      polyDegree,
      curve: [],
      samplePredictions: samples.map((s) => ({
        sampleId: s.id,
        depth: s.depth,
        age: s.age ?? 0,
        lower95: s.age ?? 0,
        upper95: s.age ?? 0,
        sedRate: 0.05,
        depTime: 20,
      })),
      rmse: 0,
      r2: 1,
      warnings,
      hiatusJumps: [],
    };
  }

  const xs = activeDates.map((d) => d.depth);
  const ys = activeDates.map((d) => d.calAge);
  const sampleDepths = samples.map((s) => s.depth);
  const minDepth = Math.min(...xs, ...(sampleDepths.length ? sampleDepths : xs));
  const maxDepth = Math.max(...xs, ...(sampleDepths.length ? sampleDepths : xs));
  const totalSpan = Math.max(1, maxDepth - minDepth);
  const globalFallbackDepTime = Math.max(
    1,
    (ys[ys.length - 1] - ys[0]) / Math.max(1, xs[xs.length - 1] - xs[0])
  );

  const activeHiatuses = [...hiatuses]
    .filter((h) => Number.isFinite(h.depth) && h.depth > minDepth + 0.01 && h.depth < maxDepth - 0.01)
    .sort((a, b) => a.depth - b.depth)
    .filter((h, idx, arr) => idx === 0 || Math.abs(h.depth - arr[idx - 1].depth) > 0.05);

  if (activeHiatuses.length === 0) {
    const nGrid = 90;
    const gridDepths = Array.from({ length: nGrid + 1 }, (_, i) => minDepth + (i / nGrid) * totalSpan);
    const res = solveAgeSegment(activeDates, gridDepths, samples, method, polyDegree, modelParam, 0, globalFallbackDepTime);
    const meanY = ys.reduce((a, c) => a + c, 0) / ys.length;
    let ssRes = 0;
    let ssTot = 0;
    for (let i = 0; i < ys.length; i++) {
      ssRes += Math.pow(ys[i] - res.anchorPreds[i], 2);
      ssTot += Math.pow(ys[i] - meanY, 2);
    }
    return {
      method,
      polyDegree,
      curve: res.curve,
      samplePredictions: res.samplePredictions,
      rmse: Math.sqrt(ssRes / ys.length),
      r2: ssTot > 0 ? Math.max(0, 1 - ssRes / ssTot) : 1,
      warnings: res.warnings,
      hiatusJumps: [],
    };
  }

  // Piecewise segmented modeling across defined sedimentary hiatus horizons
  const bounds = [minDepth, ...activeHiatuses.map((h) => h.depth), maxDepth];
  const combinedCurve: AgeModelPoint[] = [];
  const samplePredMap = new Map<string, AgeModelResult['samplePredictions'][number]>();
  const allAnchorObs: number[] = [];
  const allAnchorPred: number[] = [];
  const segLastAge: number[] = [];
  const segFirstAge: number[] = [];

  for (let seg = 0; seg < bounds.length - 1; seg++) {
    const d0 = bounds[seg];
    const d1 = bounds[seg + 1];
    const isLast = seg === bounds.length - 2;
    const segSpan = Math.max(0.5, d1 - d0);
    const nSegGrid = Math.max(12, Math.round((segSpan / totalSpan) * 96));
    const segGrid = Array.from({ length: nSegGrid + 1 }, (_, i) => d0 + (i / nSegGrid) * segSpan);

    const segDates = activeDates.filter((d) =>
      isLast ? d.depth >= d0 && d.depth <= d1 : d.depth >= d0 && d.depth < d1
    );
    const segSamples = samples.filter((s) =>
      isLast ? s.depth >= d0 && s.depth <= d1 : s.depth >= d0 && s.depth < d1
    );

    const prevBottom = seg > 0 ? segLastAge[seg - 1] : undefined;
    const hiatusAbove = seg > 0 ? activeHiatuses[seg - 1] : undefined;

    const segRes = solveAgeSegment(
      segDates,
      segGrid,
      segSamples,
      method,
      polyDegree,
      modelParam,
      seg,
      globalFallbackDepTime,
      prevBottom,
      hiatusAbove?.gapYears
    );

    combinedCurve.push(...segRes.curve);
    segRes.samplePredictions.forEach((p) => samplePredMap.set(p.sampleId, p));
    segDates.forEach((d, idx) => {
      allAnchorObs.push(d.calAge);
      allAnchorPred.push(segRes.anchorPreds[idx] ?? d.calAge);
    });
    warnings.push(...segRes.warnings);

    segFirstAge.push(segRes.curve[0]?.age ?? 0);
    segLastAge.push(segRes.curve[segRes.curve.length - 1]?.age ?? 0);
  }

  const hiatusJumps = activeHiatuses.map((h, idx) => {
    const topAge = Math.round(segLastAge[idx] ?? 0);
    const bottomAge = Math.round(segFirstAge[idx + 1] ?? topAge);
    const gapYears = Math.round(bottomAge - topAge);
    if (gapYears < 0) {
      warnings.push(
        `Hiatus at ${h.depth} cm (${h.label || 'Hiatus'}) shows an inverted age jump (${gapYears} yr); verify dating anchors above and below.`
      );
    }
    return {
      depth: h.depth,
      label: h.label || `Hiatus ${idx + 1}`,
      topAge,
      bottomAge,
      gapYears,
    };
  });

  const meanY =
    allAnchorObs.length > 0 ? allAnchorObs.reduce((a, c) => a + c, 0) / allAnchorObs.length : 0;
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < allAnchorObs.length; i++) {
    ssRes += Math.pow(allAnchorObs[i] - allAnchorPred[i], 2);
    ssTot += Math.pow(allAnchorObs[i] - meanY, 2);
  }

  return {
    method,
    polyDegree,
    curve: combinedCurve,
    samplePredictions: samples.map(
      (s) =>
        samplePredMap.get(s.id) ?? {
          sampleId: s.id,
          depth: s.depth,
          age: s.age ?? 0,
          lower95: s.age ?? 0,
          upper95: s.age ?? 0,
          sedRate: 0.05,
          depTime: 20,
        }
    ),
    rmse: allAnchorObs.length > 0 ? Math.sqrt(ssRes / allAnchorObs.length) : 0,
    r2: ssTot > 0 ? Math.max(0, 1 - ssRes / ssTot) : 1,
    warnings: Array.from(new Set(warnings)),
    hiatusJumps,
  };
}

function logGamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = p[0];
  for (let i = 1; i < g + 2; i++) x += p[i] / (z + i);
  const t = z + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

export function computeRarefaction(counts: number[], targetN: number): number {
  const valid = counts.filter((c) => c > 0);
  const N = valid.reduce((a, b) => a + b, 0);
  if (N <= 0) return 0;
  const n = Math.min(targetN, Math.floor(N));
  if (n <= 0) return 0;
  const logDenom = logChoose(N, n);
  let sum = 0;
  for (const ni of valid) {
    if (N - ni < n) sum += 1;
    else sum += 1 - Math.exp(logChoose(N - ni, n) - logDenom);
  }
  return sum;
}

export function computeDiversityAndRoC(
  samples: CoreSample[],
  taxa: TaxonMeta[],
  rarefactionTarget: number = 150
): DiversityMetricsRow[] {
  const sorted = [...samples].sort((a, b) => a.depth - b.depth);
  const bioTaxa = taxa.filter((t) => t.group !== 'Geochemistry');
  const sumTaxa = taxa.filter((t) => t.includeInSum);
  const sums = computeSampleSums(sorted, taxa);

  const rows: DiversityMetricsRow[] = [];
  let prevProbs: number[] | null = null;
  let prevSample: CoreSample | null = null;

  for (const s of sorted) {
    const counts = bioTaxa.map((t) => {
      const v = s.counts[t.id];
      return v !== null && v !== undefined && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
    });
    const totalCount = counts.reduce((a, b) => a + b, 0);
    const pollenSum = sums[s.id] ?? 0;
    const richness = counts.filter((c) => c > 0).length;
    const f1 = counts.filter((c) => c === 1).length;
    const f2 = counts.filter((c) => c === 2).length;
    const chao1 = f2 > 0 ? richness + (f1 * f1) / (2 * f2) : richness + (f1 * Math.max(0, f1 - 1)) / 2;

    let shannonH = 0;
    let simpsonSum = 0;
    let maxProb = 0;
    const probs = bioTaxa.map((t) => {
      const v = s.counts[t.id];
      const val = v !== null && v !== undefined && Number.isFinite(v) ? Math.max(0, v) : 0;
      return totalCount > 0 ? val / totalCount : 0;
    });

    for (const p of probs) {
      if (p > 0) {
        shannonH -= p * Math.log(p);
        simpsonSum += p * p;
        if (p > maxProb) maxProb = p;
      }
    }
    const simpson1D = totalCount > 0 ? 1 - simpsonSum : 0;
    const evennessJ = richness > 1 ? shannonH / Math.log(richness) : 0;
    const hillN1 = totalCount > 0 ? Math.exp(shannonH) : 0;
    const hillN2 = simpsonSum > 0 ? 1 / simpsonSum : 0;
    const rarefactionET = computeRarefaction(counts, rarefactionTarget);

    let rateOfChange: number | null = null;
    if (prevProbs && prevSample) {
      let scd = 0;
      for (let i = 0; i < probs.length; i++) {
        scd += Math.pow(Math.sqrt(probs[i]) - Math.sqrt(prevProbs[i]), 2);
      }
      const dt =
        s.age !== null && prevSample.age !== null
          ? Math.abs(s.age - prevSample.age)
          : Math.abs(s.depth - prevSample.depth) * 20;
      rateOfChange = dt > 0 ? (scd / dt) * 100 : null;
    }

    rows.push({
      sampleId: s.id,
      depth: s.depth,
      age: s.age,
      totalCount,
      pollenSum: sumTaxa.length > 0 ? pollenSum : totalCount,
      richness,
      shannonH,
      simpson1D,
      evennessJ,
      hillN1,
      hillN2,
      chao1,
      bergerParker: maxProb,
      rarefactionET,
      rateOfChange,
    });

    prevProbs = probs;
    prevSample = s;
  }

  return rows;
}

/**
 * rRatepol-style equal-time binned Rate-of-Change (RoC) with Chord dissimilarity & IQR peak detection.
 */
export function computeBinnedRateOfChange(
  samples: CoreSample[],
  taxa: TaxonMeta[],
  binWidthYr: number = 250
): BinnedRoCPoint[] {
  const bioTaxa = taxa.filter((t) => t.group !== 'Geochemistry');
  const activeTaxa = bioTaxa.length >= 2 ? bioTaxa : taxa;
  if (samples.length < 3 || activeTaxa.length === 0) return [];

  const bw = Math.max(50, Math.round(binWidthYr));
  const withAge = samples
    .map((s) => ({
      sample: s,
      age: s.age !== null && Number.isFinite(s.age) ? s.age : s.depth * 20,
    }))
    .sort((a, b) => a.age - b.age);

  const minAge = withAge[0].age;
  const maxAge = withAge[withAge.length - 1].age;
  if (maxAge - minAge < 10) return [];

  const startOrigin = Math.floor(minAge / bw) * bw;
  const binMap = new Map<number, typeof withAge>();
  for (const item of withAge) {
    const bIdx = Math.floor((item.age - startOrigin) / bw);
    if (!binMap.has(bIdx)) binMap.set(bIdx, []);
    binMap.get(bIdx)!.push(item);
  }

  const occupiedIndices = Array.from(binMap.keys()).sort((a, b) => a - b);
  if (occupiedIndices.length < 2) return [];

  const binProfiles = occupiedIndices.map((bIdx) => {
    const items = binMap.get(bIdx)!;
    const meanSqrtProbs = new Array(activeTaxa.length).fill(0);
    for (const { sample } of items) {
      let rowSum = 0;
      const vals = activeTaxa.map((t) => {
        const v = sample.counts[t.id];
        const clean = v !== null && v !== undefined && Number.isFinite(v) ? Math.max(0, v) : 0;
        rowSum += clean;
        return clean;
      });
      for (let k = 0; k < activeTaxa.length; k++) {
        meanSqrtProbs[k] += (rowSum > 0 ? Math.sqrt(vals[k] / rowSum) : 0) / items.length;
      }
    }
    const binStartAge = startOrigin + bIdx * bw;
    return {
      bIdx,
      binStartAge,
      binEndAge: binStartAge + bw,
      binMidAge: binStartAge + bw * 0.5,
      sampleCount: items.length,
      vec: meanSqrtProbs,
    };
  });

  const rawPoints: Omit<BinnedRoCPoint, 'isPeak'>[] = [];
  for (let i = 1; i < binProfiles.length; i++) {
    const prev = binProfiles[i - 1];
    const curr = binProfiles[i];
    let chordSq = 0;
    for (let k = 0; k < activeTaxa.length; k++) {
      chordSq += Math.pow(curr.vec[k] - prev.vec[k], 2);
    }
    const dt = Math.max(10, curr.binMidAge - prev.binMidAge);
    const rocPer100Yr = (Math.sqrt(chordSq) / dt) * 100;
    rawPoints.push({
      binIndex: curr.bIdx,
      binStartAge: curr.binStartAge,
      binEndAge: curr.binEndAge,
      binMidAge: 0.5 * (prev.binMidAge + curr.binMidAge),
      sampleCount: curr.sampleCount,
      rocPer100Yr,
    });
  }

  const vals = rawPoints.map((p) => p.rocPer100Yr).sort((a, b) => a - b);
  const q = (p: number) => {
    const pos = p * (vals.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return vals[lo] + (pos - lo) * (vals[hi] - vals[lo]);
  };
  const med = q(0.5);
  const iqr = Math.max(1e-6, q(0.75) - q(0.25));
  const peakCutoff = med + 1.25 * iqr;

  return rawPoints.map((pt) => ({
    ...pt,
    isPeak: rawPoints.length >= 4 && pt.rocPer100Yr > peakCutoff && pt.rocPer100Yr > med * 1.35,
  }));
}

function normalTwoTailedP(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  // Abramowitz & Stegun erfc approximation
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erfc = poly * Math.exp(-x * x);
  return Math.min(1, Math.max(0, erfc));
}

/**
 * Mann-Kendall monotonic trend test, Theil-Sen slope (per 100 cm towards core top / younger levels),
 * and Pettitt nonparametric change-point test across stratigraphic sequence.
 */
export function computeTrendAndChangePoints(
  samples: CoreSample[],
  taxa: TaxonMeta[],
  mode: ScaleMode = 'percentage'
): TrendTestRow[] {
  // Sort bottom-to-top (oldest to youngest) so positive trend = increasing toward surface
  const ordered = [...samples].sort((a, b) => b.depth - a.depth);
  const sums = computeSampleSums(ordered, taxa);
  const rates = estimateSampleSedRates(ordered);

  return taxa.map((t) => {
    const pts: { depth: number; val: number }[] = [];
    for (const s of ordered) {
      const v = getTransformedValueOrNull(s, t, mode, sums[s.id] ?? 0, rates[s.id] ?? 0.05);
      if (v !== null && Number.isFinite(v)) pts.push({ depth: s.depth, val: v });
    }
    const n = pts.length;
    if (n < 4) {
      return {
        taxonId: t.id,
        name: t.name,
        group: t.group,
        n,
        mannKendallS: 0,
        mannKendallZ: 0,
        mannKendallP: 1,
        sensSlope: 0,
        direction: 'No significant trend',
        pettittDepth: null,
        pettittU: 0,
        pettittP: 1,
      };
    }

    // Mann-Kendall S and Theil-Sen slopes
    let S = 0;
    const slopes: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const diff = pts[j].val - pts[i].val;
        if (diff > 1e-12) S += 1;
        else if (diff < -1e-12) S -= 1;
        // Positive time progression = decreasing depth from base to top
        const dDepth = Math.abs(pts[i].depth - pts[j].depth);
        if (dDepth > 1e-6) {
          slopes.push(((pts[j].val - pts[i].val) / dDepth) * 100);
        }
      }
    }

    // Tie correction for MK variance
    const freq = new Map<number, number>();
    for (const p of pts) {
      const key = Math.round(p.val * 1e6);
      freq.set(key, (freq.get(key) ?? 0) + 1);
    }
    let tieSum = 0;
    for (const tp of freq.values()) {
      if (tp > 1) tieSum += tp * (tp - 1) * (2 * tp + 5);
    }
    const varS = Math.max(1e-9, (n * (n - 1) * (2 * n + 5) - tieSum) / 18);
    const z = S > 0 ? (S - 1) / Math.sqrt(varS) : S < 0 ? (S + 1) / Math.sqrt(varS) : 0;
    const p = normalTwoTailedP(z);

    slopes.sort((a, b) => a - b);
    const sensSlope =
      slopes.length > 0
        ? slopes.length % 2 === 1
          ? slopes[(slopes.length - 1) / 2]
          : (slopes[slopes.length / 2 - 1] + slopes[slopes.length / 2]) / 2
        : 0;

    // Pettitt change-point test
    let maxU = 0;
    let bestK = -1;
    for (let k = 0; k < n - 1; k++) {
      let u = 0;
      for (let i = 0; i <= k; i++) {
        for (let j = k + 1; j < n; j++) {
          const d = pts[i].val - pts[j].val;
          if (d > 1e-12) u += 1;
          else if (d < -1e-12) u -= 1;
        }
      }
      if (Math.abs(u) > maxU) {
        maxU = Math.abs(u);
        bestK = k;
      }
    }
    const pettittP = Math.min(1, 2 * Math.exp((-6 * maxU * maxU) / (Math.pow(n, 3) + n * n)));
    const pettittDepth =
      bestK >= 0 && bestK + 1 < n
        ? Number(((pts[bestK].depth + pts[bestK + 1].depth) / 2).toFixed(1))
        : null;

    const direction: TrendTestRow['direction'] =
      p < 0.05 ? (S > 0 ? 'Increasing' : 'Decreasing') : 'No significant trend';

    return {
      taxonId: t.id,
      name: t.name,
      group: t.group,
      n,
      mannKendallS: S,
      mannKendallZ: z,
      mannKendallP: p,
      sensSlope,
      direction,
      pettittDepth,
      pettittU: maxU,
      pettittP,
    };
  });
}

/**
 * STA-001: Descriptive Statistics respecting Missing (null) vs Zero (0) values.
 */
export function computeDescriptiveStats(
  samples: CoreSample[],
  taxa: TaxonMeta[],
  mode: ScaleMode = 'raw'
): DescriptiveStatRow[] {
  const sums = computeSampleSums(samples, taxa);
  const rates = estimateSampleSedRates(samples);

  const quantile = (sorted: number[], q: number): number => {
    if (sorted.length === 0) return 0;
    const pos = (sorted.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    if (sorted[base + 1] !== undefined) {
      return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
    }
    return sorted[base];
  };

  return taxa.map((t) => {
    const valid: number[] = [];
    let nMissing = 0;
    let nZero = 0;
    for (const s of samples) {
      const val = getTransformedValueOrNull(s, t, mode, sums[s.id] ?? 0, rates[s.id] ?? 0.05);
      if (val === null) {
        nMissing++;
      } else {
        valid.push(val);
        if (val === 0) nZero++;
      }
    }
    valid.sort((a, b) => a - b);
    const nValid = valid.length;
    const sum = valid.reduce((a, b) => a + b, 0);
    const mean = nValid > 0 ? sum / nValid : 0;
    const variance =
      nValid > 1 ? valid.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (nValid - 1) : 0;
    return {
      taxonId: t.id,
      name: t.name,
      group: t.group,
      nValid,
      nMissing,
      nZero,
      sum,
      min: valid[0] ?? 0,
      q25: quantile(valid, 0.25),
      median: quantile(valid, 0.5),
      mean,
      q75: quantile(valid, 0.75),
      max: valid[nValid - 1] ?? 0,
      sd: Math.sqrt(variance),
    };
  });
}

function rankWithTies(vals: number[]): number[] {
  const indexed = vals.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array(vals.length).fill(0);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avgRank;
    i = j + 1;
  }
  return ranks;
}

/**
 * STA-002: Pairwise Pearson or Spearman correlation matrix across active taxa.
 */
export function computeCorrelationMatrix(
  samples: CoreSample[],
  taxa: TaxonMeta[],
  method: 'pearson' | 'spearman' = 'pearson'
): { labels: string[]; matrix: number[][]; sampleCounts: number[][] } {
  const activeTaxa = taxa.slice(0, 14);
  const m = activeTaxa.length;
  const matrix = Array.from({ length: m }, () => new Array(m).fill(0));
  const sampleCounts = Array.from({ length: m }, () => new Array(m).fill(0));

  for (let i = 0; i < m; i++) {
    for (let j = i; j < m; j++) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const s of samples) {
        const vx = s.counts[activeTaxa[i].id];
        const vy = s.counts[activeTaxa[j].id];
        if (vx !== null && vx !== undefined && vy !== null && vy !== undefined) {
          xs.push(vx);
          ys.push(vy);
        }
      }
      const n = xs.length;
      sampleCounts[i][j] = n;
      sampleCounts[j][i] = n;
      if (i === j) {
        matrix[i][j] = 1;
        continue;
      }
      if (n < 3) {
        matrix[i][j] = 0;
        matrix[j][i] = 0;
        continue;
      }
      const ax = method === 'spearman' ? rankWithTies(xs) : xs;
      const ay = method === 'spearman' ? rankWithTies(ys) : ys;
      const mx = ax.reduce((a, b) => a + b, 0) / n;
      const my = ay.reduce((a, b) => a + b, 0) / n;
      let num = 0;
      let dx2 = 0;
      let dy2 = 0;
      for (let k = 0; k < n; k++) {
        const dx = ax[k] - mx;
        const dy = ay[k] - my;
        num += dx * dy;
        dx2 += dx * dx;
        dy2 += dy * dy;
      }
      const r = dx2 > 1e-12 && dy2 > 1e-12 ? num / Math.sqrt(dx2 * dy2) : 0;
      matrix[i][j] = r;
      matrix[j][i] = r;
    }
  }
  return { labels: activeTaxa.map((t) => t.name), matrix, sampleCounts };
}

/**
 * DAT-007: Automated Quality Control & Validation Report.
 */
export function validateCoreDataset(core: CoreDataset): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const depthMap = new Map<number, number>();
  for (const s of core.samples) {
    depthMap.set(s.depth, (depthMap.get(s.depth) ?? 0) + 1);
  }
  for (const [depth, count] of depthMap.entries()) {
    if (count > 1) {
      issues.push({
        id: `dup_depth_${depth}`,
        severity: 'error',
        location: `Depth ${depth} cm`,
        message: `Duplicate sample depth (${count} rows at ${depth} cm).`,
        suggestion: 'Merge or adjust sample depths to prevent vertical plotting collisions.',
      });
    }
  }

  const sums = computeSampleSums(core.samples, core.taxa);
  const sumTaxa = core.taxa.filter((t) => t.includeInSum);
  const isMeasurementOnly =
    core.proxyType === 'geochemistry' ||
    core.proxyType === 'isotopes' ||
    sumTaxa.length === 0;

  const minCountThreshold =
    core.proxyType === 'chironomids' ||
    core.proxyType === 'foraminifera' ||
    core.proxyType === 'ostracods'
      ? 50
      : 100;

  const countUnitLabel =
    core.proxyType === 'diatoms'
      ? 'valves'
      : core.proxyType === 'chironomids'
      ? 'head capsules'
      : core.proxyType === 'foraminifera'
      ? 'tests'
      : core.proxyType === 'ostracods'
      ? 'valves'
      : 'grains';

  for (const s of core.samples) {
    const sum = sums[s.id] ?? 0;
    const hasAnyValue = core.taxa.some(
      (t) => s.counts[t.id] !== null && s.counts[t.id] !== undefined && Number.isFinite(s.counts[t.id])
    );

    if (!isMeasurementOnly && sum > 0 && sum < minCountThreshold) {
      issues.push({
        id: `low_sum_${s.id}`,
        severity: 'warning',
        location: `Depth ${s.depth} cm`,
        message: `Low ${core.proxyType} sum (${Math.round(sum)} ${countUnitLabel} < ${minCountThreshold} threshold).`,
        suggestion: 'Verify count completeness or treat low-count levels cautiously in transfer functions.',
      });
    }
    if (!isMeasurementOnly && sum === 0) {
      issues.push({
        id: `zero_sum_${s.id}`,
        severity: 'error',
        location: `Depth ${s.depth} cm`,
        message: 'Sample has zero included taxon counts.',
        suggestion: 'Inspect raw counts or verify whether taxa should be marked Include in Sum.',
      });
    }
    if (isMeasurementOnly && !hasAnyValue) {
      issues.push({
        id: `empty_meas_${s.id}`,
        severity: 'warning',
        location: `Depth ${s.depth} cm`,
        message: 'All proxy measurements are missing (NA) at this depth.',
        suggestion: 'Enter measured values or confirm hiatus/unsampled gap.',
      });
    }
    if (s.depth < 0) {
      issues.push({
        id: `neg_depth_${s.id}`,
        severity: 'error',
        location: `Depth ${s.depth} cm`,
        message: 'Negative sample depth.',
        suggestion: 'Verify core top datum (0 cm = sediment-water interface).',
      });
    }
  }

  const sortedDates = [...core.dates].filter((d) => d.active).sort((a, b) => a.depth - b.depth);
  for (let i = 1; i < sortedDates.length; i++) {
    if (sortedDates[i].calAge < sortedDates[i - 1].calAge) {
      issues.push({
        id: `date_inv_${sortedDates[i].id}`,
        severity: 'warning',
        location: `14C ${sortedDates[i].labId} (${sortedDates[i].depth} cm)`,
        message: `Age reversal: ${sortedDates[i].calAge} cal BP is younger than overlying ${sortedDates[i - 1].labId} (${sortedDates[i - 1].calAge} cal BP).`,
        suggestion: 'Check for reworked carbon, reservoir offset, or deactivate outlier date.',
      });
    }
  }

  for (const t of core.taxa) {
    const missing = core.samples.filter((s) => s.counts[t.id] === null || s.counts[t.id] === undefined).length;
    if (missing > 0) {
      issues.push({
        id: `na_${t.id}`,
        severity: 'info',
        location: `Taxon "${t.name}"`,
        message: `Contains ${missing} explicit missing (NA) cell(s) preserved distinctly from zeros.`,
        suggestion: 'Missing values are excluded pairwise in descriptive statistics.',
      });
    }
  }

  if (issues.length === 0) {
    issues.push({
      id: 'all_ok',
      severity: 'info',
      location: core.coreCode,
      message: 'All depth sequences, taxon sums, and chronological controls passed validation.',
      suggestion: 'Dataset is ready for stratigraphic plotting and modelling.',
    });
  }
  return issues;
}

/**
 * DAT-008 / DAT-009 / EXT-009: Apply documented transformation or custom derived variable to core.
 */
export function applyCoreTransformation(
  core: CoreDataset,
  type: TransformationRecord['type'],
  customParams?: { variableName: string; formula: string }
): CoreDataset {
  if (type === 'restore') {
    const rec: TransformationRecord = {
      id: `tr_${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: 'restore',
      formula: 'Restored immutable original snapshot',
      missingPolicy: 'Preserved NA',
      affectedCount: core.originalSnapshot.samples.length,
    };
    return {
      ...core,
      taxa: JSON.parse(JSON.stringify(core.originalSnapshot.taxa)),
      samples: JSON.parse(JSON.stringify(core.originalSnapshot.samples)),
      transformations: [...core.transformations, rec],
    };
  }

  if (type === 'custom' && customParams) {
    const newId = `drv_${Date.now()}`;
    const expr = customParams.formula.trim();
    const newTaxon: TaxonMeta = {
      id: newId,
      code: 'DRV',
      name: customParams.variableName.trim() || 'Derived Variable',
      group: 'Geochemistry',
      unit: 'derived',
      color: '#0284c7',
      includeInSum: false,
      showInDiagram: true,
      exaggeration: 1,
      plotStyle: 'line',
      lineWidth: 1.5,
    };

    const nextSamples = core.samples.map((s) => {
      // Build safe lookup map of taxon names & depth/loi
      let evaluated = expr;
      const tokens: [string, number][] = [
        ['Depth', s.depth],
        ['LOI', s.loi ?? 0],
        ['Volume', s.volume],
        ['Spike', s.exoticSpike],
        ...core.taxa.map((t): [string, number] => [t.name, s.counts[t.id] ?? 0]),
      ];
      // Sort longest names first so partial matches don't collide
      tokens.sort((a, b) => b[0].length - a[0].length);
      for (const [key, val] of tokens) {
        const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        evaluated = evaluated.replace(new RegExp(esc, 'gi'), String(val));
      }
      // Validate only arithmetic chars remain
      let result: number | null = null;
      if (/^[0-9+\-*/().\s]+$/.test(evaluated)) {
        try {
          const fn = new Function(`return (${evaluated});`);
          const v = Number(fn());
          if (Number.isFinite(v)) result = Number(v.toFixed(3));
        } catch {
          result = null;
        }
      }
      return { ...s, counts: { ...s.counts, [newId]: result } };
    });

    const rec: TransformationRecord = {
      id: `tr_${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: 'custom',
      formula: `${newTaxon.name} = ${expr}`,
      missingPolicy: 'Null on invalid expression',
      affectedCount: nextSamples.length,
    };
    return {
      ...core,
      taxa: [...core.taxa, newTaxon],
      samples: nextSamples,
      transformations: [...core.transformations, rec],
    };
  }

  const sums = computeSampleSums(core.samples, core.taxa);
  // Precompute column stats for z-score
  const colMeans: Record<string, number> = {};
  const colSDs: Record<string, number> = {};
  if (type === 'zscore') {
    for (const t of core.taxa) {
      const vals = core.samples
        .map((s) => s.counts[t.id])
        .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
      const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      const sd =
        vals.length > 1
          ? Math.sqrt(vals.reduce((a, v) => a + Math.pow(v - mean, 2), 0) / (vals.length - 1))
          : 1;
      colMeans[t.id] = mean;
      colSDs[t.id] = sd > 1e-9 ? sd : 1;
    }
  }

  const nextSamples = core.samples.map((s) => {
    const nextCounts: Record<string, number | null> = {};
    const sum = sums[s.id] ?? 0;
    for (const t of core.taxa) {
      const raw = s.counts[t.id];
      if (raw === null || raw === undefined || !Number.isFinite(raw)) {
        nextCounts[t.id] = null;
        continue;
      }
      if (type === 'percentage') {
        nextCounts[t.id] =
          t.group === 'Geochemistry'
            ? raw
            : sum > 0
            ? Number(((Math.max(0, raw) / sum) * 100).toFixed(2))
            : 0;
      } else if (type === 'hellinger') {
        nextCounts[t.id] =
          t.group === 'Geochemistry'
            ? raw
            : sum > 0
            ? Number(Math.sqrt(Math.max(0, raw) / sum).toFixed(4))
            : 0;
      } else if (type === 'sqrt') {
        nextCounts[t.id] =
          raw >= 0 ? Number(Math.sqrt(raw).toFixed(3)) : Number((-Math.sqrt(Math.abs(raw))).toFixed(3));
      } else if (type === 'log1p') {
        nextCounts[t.id] =
          raw >= 0 ? Number(Math.log1p(raw).toFixed(3)) : Number((-Math.log1p(Math.abs(raw))).toFixed(3));
      } else if (type === 'zscore') {
        nextCounts[t.id] = Number(((raw - colMeans[t.id]) / colSDs[t.id]).toFixed(3));
      } else {
        nextCounts[t.id] = raw;
      }
    }
    return { ...s, counts: nextCounts };
  });

  const formulas: Record<string, string> = {
    percentage: 'x_new = (x / sum_sample) * 100',
    hellinger: 'x_new = sqrt(x / sum_sample)',
    sqrt: 'x_new = sqrt(x)',
    log1p: 'x_new = ln(x + 1)',
    zscore: 'x_new = (x - mean_col) / sd_col',
  };

  const rec: TransformationRecord = {
    id: `tr_${Date.now()}`,
    timestamp: new Date().toISOString(),
    type,
    formula: formulas[type] ?? type,
    missingPolicy: 'Explicit missing (NA) cells preserved unchanged',
    affectedCount: nextSamples.length,
  };

  return {
    ...core,
    samples: nextSamples,
    transformations: [...core.transformations, rec],
  };
}

/**
 * DAT-010: Merge two taxa/columns (e.g. harmonising morphological synonyms) by summing counts and recording synonyms + lineage.
 */
export function mergeCoreTaxa(
  core: CoreDataset,
  sourceTaxonId: string,
  targetTaxonId: string
): CoreDataset {
  if (sourceTaxonId === targetTaxonId) return core;
  const source = core.taxa.find((t) => t.id === sourceTaxonId);
  const target = core.taxa.find((t) => t.id === targetTaxonId);
  if (!source || !target) return core;

  const nextTaxa = core.taxa
    .filter((t) => t.id !== sourceTaxonId)
    .map((t) => {
      if (t.id !== targetTaxonId) return t;
      const mergedSyns = Array.from(
        new Set([...(t.synonyms ?? []), source.name, ...(source.synonyms ?? [])].filter((s) => s !== t.name))
      );
      return { ...t, synonyms: mergedSyns };
    });

  const nextSamples = core.samples.map((s) => {
    const a = s.counts[targetTaxonId];
    const b = s.counts[sourceTaxonId];
    const merged =
      (a === null || a === undefined) && (b === null || b === undefined)
        ? null
        : (a ?? 0) + (b ?? 0);
    const { [sourceTaxonId]: _removed, ...restCounts } = s.counts;
    return {
      ...s,
      counts: {
        ...restCounts,
        [targetTaxonId]: merged,
      },
    };
  });

  const rec: TransformationRecord = {
    id: `tr_${Date.now()}`,
    timestamp: new Date().toISOString(),
    type: 'merge',
    formula: `Merged "${source.name}" into "${target.name}"`,
    missingPolicy: 'NA only if both source and target were NA',
    affectedCount: nextSamples.length,
  };

  return {
    ...core,
    taxa: nextTaxa,
    samples: nextSamples,
    transformations: [...core.transformations, rec],
  };
}

/**
 * Filter rare trace taxa below minimum occurrences or minimum peak % (keeps at least 2 taxa and preserves Geochemistry).
 */
export function filterRareTaxa(
  core: CoreDataset,
  minOccurrences: number = 2,
  minMaxPct: number = 1
): { nextCore: CoreDataset; removedNames: string[] } {
  const sums = computeSampleSums(core.samples, core.taxa);
  const kept: TaxonMeta[] = [];
  const removedNames: string[] = [];

  for (const t of core.taxa) {
    if (t.group === 'Geochemistry') {
      kept.push(t);
      continue;
    }
    let occ = 0;
    let maxPct = 0;
    for (const s of core.samples) {
      const v = s.counts[t.id];
      if (v !== null && v !== undefined && v > 0) {
        occ++;
        const sum = sums[s.id] ?? 0;
        const pct = sum > 0 ? (v / sum) * 100 : v;
        if (pct > maxPct) maxPct = pct;
      }
    }
    if (occ >= minOccurrences && maxPct >= minMaxPct) {
      kept.push(t);
    } else {
      removedNames.push(t.name);
    }
  }

  if (kept.length === 0 || removedNames.length === 0) {
    return { nextCore: core, removedNames: [] };
  }

  const keptIds = new Set(kept.map((t) => t.id));
  const nextSamples = core.samples.map((s) => {
    const nextCounts: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(s.counts)) {
      if (keptIds.has(k)) nextCounts[k] = v;
    }
    return { ...s, counts: nextCounts };
  });

  const rec: TransformationRecord = {
    id: `tr_${Date.now()}`,
    timestamp: new Date().toISOString(),
    type: 'filter_rare',
    formula: `Dropped ${removedNames.length} rare taxa (<${minOccurrences} occ or <${minMaxPct}% peak)`,
    missingPolicy: 'Preserved Geochemistry and retained taxa',
    affectedCount: removedNames.length,
  };

  return {
    nextCore: {
      ...core,
      taxa: kept,
      samples: nextSamples,
      transformations: [...core.transformations, rec],
    },
    removedNames,
  };
}

