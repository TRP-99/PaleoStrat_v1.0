import {
  CoreSample,
  CrossValidationMode,
  DissimilarityMetric,
  ModernSite,
  TaxonMeta,
  TransferFossilPrediction,
  TransferMethod,
  TransferModernDiagnostic,
  TransferResult,
  TransferSpeciesStat,
  TransferTimetrack,
  WAPLSComponentSummary,
} from '../types/paleo';
import { computeSampleSums } from './paleoMath';
import { jacobiEigen } from './ordinationZonation';

function vanDerVoetPValue(prevErrors: number[], currErrors: number[], seedInit = 9187): number {
  const n = Math.min(prevErrors.length, currErrors.length);
  if (n < 3) return 1;
  const diffs = new Array(n);
  let obsMean = 0;
  for (let i = 0; i < n; i++) {
    diffs[i] = currErrors[i] * currErrors[i] - prevErrors[i] * prevErrors[i];
    obsMean += diffs[i];
  }
  obsMean /= n;
  // Deterministic 999 sign-flip randomizations testing H0: E(e_c^2 - e_{c-1}^2) = 0 vs H1: < 0
  let s = seedInit >>> 0;
  const perms = 999;
  let leCount = 1;
  for (let p = 0; p < perms; p++) {
    let pSum = 0;
    for (let i = 0; i < n; i++) {
      s = (1664525 * s + 1013904223) >>> 0;
      const sign = (s & 1) === 0 ? 1 : -1;
      pSum += sign * diffs[i];
    }
    if (pSum / n <= obsMean) leCount++;
  }
  return leCount / (perms + 1);
}

function buildMatchedMatrices(
  modernSites: ModernSite[],
  fossilSamples: CoreSample[],
  taxa: TaxonMeta[],
  envKey: string
) {
  const modernSpeciesSet = new Set<string>();
  for (const site of modernSites) {
    for (const [k, v] of Object.entries(site.abundances)) {
      if (v !== null && v !== undefined && v > 0) modernSpeciesSet.add(k);
    }
  }

  const bioTaxa = taxa.filter((t) => t.group !== 'Geochemistry');
  const fossilActiveTaxa = bioTaxa.length > 0 ? bioTaxa : taxa;

  const lookupTaxon = new Map<string, TaxonMeta>();
  const registerKey = (key: string | undefined, t: TaxonMeta) => {
    const clean = key?.trim().toLowerCase();
    if (clean && !lookupTaxon.has(clean)) lookupTaxon.set(clean, t);
  };
  for (const t of fossilActiveTaxa) {
    registerKey(t.name, t);
    registerKey(t.code, t);
    for (const syn of t.synonyms ?? []) {
      registerKey(syn, t);
    }
  }

  const modernKeyByTaxonId = new Map<string, string>();
  const modernNamesLower = new Map<string, string>();
  for (const mName of modernSpeciesSet) {
    modernNamesLower.set(mName.trim().toLowerCase(), mName);
  }
  for (const t of fossilActiveTaxa) {
    const candidates = [t.name, t.code ?? '', ...(t.synonyms ?? [])];
    for (const c of candidates) {
      const matchedModern = modernNamesLower.get(c.trim().toLowerCase());
      if (matchedModern) {
        modernKeyByTaxonId.set(t.id, matchedModern);
        break;
      }
    }
  }

  const unmatchedFossilTaxa = fossilActiveTaxa
    .filter((t) => !modernKeyByTaxonId.has(t.id))
    .map((t) => t.name);

  const canonicalCols: { key: string; modernKey?: string; fossilTaxon?: TaxonMeta }[] = [];
  const addedModernKeys = new Set<string>();

  for (const t of fossilActiveTaxa) {
    const mKey = modernKeyByTaxonId.get(t.id);
    if (mKey) addedModernKeys.add(mKey);
    canonicalCols.push({
      key: mKey ?? t.name,
      modernKey: mKey,
      fossilTaxon: t,
    });
  }
  for (const mKey of modernSpeciesSet) {
    if (!addedModernKeys.has(mKey)) {
      canonicalCols.push({
        key: mKey,
        modernKey: mKey,
        fossilTaxon: lookupTaxon.get(mKey.trim().toLowerCase()),
      });
    }
  }

  const taxonNames = canonicalCols.map((c) => c.key);
  const fossilSums = computeSampleSums(fossilSamples, taxa);

  const Y: number[] = [];
  const X: number[][] = [];
  const validSites: ModernSite[] = [];

  for (const site of modernSites) {
    const envVal = site.env[envKey];
    if (envVal === undefined || !Number.isFinite(envVal)) continue;
    const row = canonicalCols.map((col) => {
      const val = col.modernKey ? site.abundances[col.modernKey] : 0;
      return val !== null && val !== undefined && Number.isFinite(val) ? Math.max(0, val) : 0;
    });
    const rowSum = row.reduce((a, b) => a + b, 0);
    if (rowSum <= 0) continue;
    validSites.push(site);
    Y.push(envVal);
    X.push(row.map((v) => v / rowSum));
  }

  const sortedFossil = [...fossilSamples].sort((a, b) => a.depth - b.depth);
  const Xf: number[][] = sortedFossil.map((s) => {
    const row = canonicalCols.map((col) => {
      const t = col.fossilTaxon;
      const v = t ? s.counts[t.id] : 0;
      return v !== null && v !== undefined && Number.isFinite(v) ? Math.max(0, v) : 0;
    });
    const sum = fossilSums[s.id] > 0 ? fossilSums[s.id] : row.reduce((a, b) => a + b, 0);
    return row.map((v) => (sum > 0 ? v / sum : 0));
  });

  return { taxonNames, validSites, Y, X, sortedFossil, Xf, unmatchedFossilTaxa };
}

function linearRegression(pred: number[], obs: number[]): { slope: number; intercept: number } {
  const n = pred.length;
  if (n < 2) return { slope: 1, intercept: 0 };
  const mx = pred.reduce((a, b) => a + b, 0) / n;
  const my = obs.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (pred[i] - mx) * (obs[i] - my);
    den += (pred[i] - mx) * (pred[i] - mx);
  }
  const slope = den > 1e-12 ? num / den : 1;
  const intercept = my - slope * mx;
  return { slope, intercept };
}

function computeStats(obs: number[], pred: number[]) {
  const n = obs.length;
  if (n === 0) return { rmse: 0, r2: 0, aveBias: 0, maxBias: 0 };
  const meanObs = obs.reduce((a, b) => a + b, 0) / n;
  let ssRes = 0;
  let ssTot = 0;
  let biasSum = 0;
  for (let i = 0; i < n; i++) {
    const err = pred[i] - obs[i];
    ssRes += err * err;
    ssTot += (obs[i] - meanObs) * (obs[i] - meanObs);
    biasSum += err;
  }
  const rmse = Math.sqrt(ssRes / n);
  const r2 = ssTot > 1e-12 ? Math.max(0, 1 - ssRes / ssTot) : 0;
  const aveBias = biasSum / n;

  const minY = Math.min(...obs);
  const maxY = Math.max(...obs);
  const span = Math.max(1e-9, maxY - minY);
  let maxBias = 0;
  const bins = 10;
  for (let b = 0; b < bins; b++) {
    const lo = minY + (b / bins) * span;
    const hi = minY + ((b + 1) / bins) * span + (b === bins - 1 ? 1e-9 : 0);
    const errs: number[] = [];
    for (let i = 0; i < n; i++) {
      if (obs[i] >= lo && obs[i] < hi) errs.push(pred[i] - obs[i]);
    }
    if (errs.length > 0) {
      const meanBinErr = Math.abs(errs.reduce((a, c) => a + c, 0) / errs.length);
      if (meanBinErr > maxBias) maxBias = meanBinErr;
    }
  }
  return { rmse, r2, aveBias, maxBias };
}

function solveLinearOLS(Xmat: number[][], yVec: number[]): number[] {
  const n = Xmat.length;
  const p = Xmat[0]?.length ?? 0;
  const A = Array.from({ length: p }, () => new Array(p).fill(0));
  const rhs = new Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < p; a++) {
      rhs[a] += Xmat[i][a] * yVec[i];
      for (let b = 0; b < p; b++) A[a][b] += Xmat[i][a] * Xmat[i][b];
    }
  }
  for (let a = 1; a < p; a++) A[a][a] += 1e-8;
  const M = A.map((r, idx) => [...r, rhs[idx]]);
  for (let k = 0; k < p; k++) {
    let maxR = k;
    for (let i = k + 1; i < p; i++) {
      if (Math.abs(M[i][k]) > Math.abs(M[maxR][k])) maxR = i;
    }
    [M[k], M[maxR]] = [M[maxR], M[k]];
    const piv = Math.abs(M[k][k]) < 1e-12 ? 1e-12 : M[k][k];
    for (let j = k; j <= p; j++) M[k][j] /= piv;
    for (let i = 0; i < p; i++) {
      if (i === k) continue;
      const f = M[i][k];
      for (let j = k; j <= p; j++) M[i][j] -= f * M[k][j];
    }
  }
  return M.map((r) => r[p]);
}

function fitWA(
  X: number[][],
  Y: number[],
  toleranceDownweight: boolean,
  classicalDeshrinking: boolean
) {
  const n = X.length;
  const m = X[0]?.length ?? 0;
  const yMean = Y.reduce((a, b) => a + b, 0) / Math.max(1, n);

  const optima = new Array(m).fill(yMean);
  const tolerances = new Array(m).fill(1);
  const occurrences = new Array(m).fill(0);
  const hillN2 = new Array(m).fill(0);

  for (let k = 0; k < m; k++) {
    let sumW = 0;
    let sumWY = 0;
    let sumW2 = 0;
    let occ = 0;
    for (let i = 0; i < n; i++) {
      const w = X[i][k];
      if (w > 0) {
        occ++;
        sumW += w;
        sumWY += w * Y[i];
        sumW2 += w * w;
      }
    }
    occurrences[k] = occ;
    hillN2[k] = sumW2 > 0 ? (sumW * sumW) / sumW2 : 0;
    if (sumW > 0) optima[k] = sumWY / sumW;

    if (occ > 1 && sumW > 0) {
      let varSum = 0;
      for (let i = 0; i < n; i++) {
        const w = X[i][k];
        if (w > 0) varSum += w * Math.pow(Y[i] - optima[k], 2);
      }
      const n2 = hillN2[k];
      const corr = n2 > 1 ? 1 / (1 - 1 / n2) : 1;
      tolerances[k] = Math.max(1e-4, Math.sqrt((varSum / sumW) * corr));
    } else {
      tolerances[k] = 1;
    }
  }

  const validTols = tolerances.filter((_, k) => occurrences[k] >= 3).sort((a, b) => a - b);
  const meanTol = validTols.length > 0 ? validTols[Math.floor(validTols.length / 2)] : 1;
  for (let k = 0; k < m; k++) {
    if (occurrences[k] < 2 || tolerances[k] < meanTol * 0.1) tolerances[k] = meanTol;
  }

  const rawPredict = (row: number[]): number => {
    let num = 0;
    let den = 0;
    for (let k = 0; k < m; k++) {
      const w = row[k];
      if (w > 0 && occurrences[k] > 0) {
        const wt = toleranceDownweight ? w / (tolerances[k] * tolerances[k]) : w;
        num += wt * optima[k];
        den += wt;
      }
    }
    return den > 0 ? num / den : yMean;
  };

  const rawModern = X.map(rawPredict);
  let predictFn: (row: number[]) => number;
  if (classicalDeshrinking) {
    const { slope, intercept } = linearRegression(Y, rawModern);
    const safeSlope = Math.abs(slope) > 1e-6 ? slope : 1;
    predictFn = (row: number[]) => (rawPredict(row) - intercept) / safeSlope;
  } else {
    const { slope, intercept } = linearRegression(rawModern, Y);
    predictFn = (row: number[]) => intercept + slope * rawPredict(row);
  }

  return { optima, tolerances, occurrences, hillN2, predict: predictFn };
}

function fitWAPLS(X: number[][], Y: number[], maxComp: number) {
  const n = X.length;
  const m = X[0]?.length ?? 0;

  const rSum = X.map((row) => Math.max(1e-12, row.reduce((a, b) => a + b, 0)));
  const cSum = new Array(m).fill(0);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < m; k++) cSum[k] += X[i][k];
  }

  const totalW = rSum.reduce((a, b) => a + b, 0);
  const yMean = Y.reduce((acc, y, i) => acc + y * rSum[i], 0) / totalW;
  let yRes = Y.map((y) => y - yMean);

  const components: { u: number[] }[] = [];
  const Tmat: number[][] = Array.from({ length: n }, () => []);

  for (let comp = 0; comp < maxComp; comp++) {
    const u = new Array(m).fill(0);
    for (let k = 0; k < m; k++) {
      if (cSum[k] > 1e-12) {
        let s = 0;
        for (let i = 0; i < n; i++) s += X[i][k] * yRes[i];
        u[k] = s / cSum[k];
      }
    }

    const r = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = 0; k < m; k++) s += X[i][k] * u[k];
      r[i] = s / rSum[i];
    }

    const orth = [...r];
    for (let p = 0; p < comp; p++) {
      const tp = Tmat.map((row) => row[p]);
      let num = 0;
      let den = 0;
      for (let i = 0; i < n; i++) {
        num += rSum[i] * orth[i] * tp[i];
        den += rSum[i] * tp[i] * tp[i];
      }
      const alpha = den > 1e-12 ? num / den : 0;
      for (let i = 0; i < n; i++) orth[i] -= alpha * tp[i];
    }

    const tMean = orth.reduce((a, v, i) => a + rSum[i] * v, 0) / totalW;
    const tCentered = orth.map((v) => v - tMean);
    let tNorm = 0;
    for (let i = 0; i < n; i++) tNorm += rSum[i] * tCentered[i] * tCentered[i];
    tNorm = Math.sqrt(Math.max(1e-12, tNorm / totalW));
    const tFinal = tCentered.map((v) => v / tNorm);

    for (let i = 0; i < n; i++) Tmat[i].push(tFinal[i]);

    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += rSum[i] * yRes[i] * tFinal[i];
      den += rSum[i] * tFinal[i] * tFinal[i];
    }
    const b = den > 1e-12 ? num / den : 0;
    for (let i = 0; i < n; i++) yRes[i] -= b * tFinal[i];
    components.push({ u });
  }

  const predictWithComps = (row: number[], nComps: number): number => {
    const rowSum = Math.max(1e-12, row.reduce((a, b) => a + b, 0));
    const rScores: number[] = [];
    for (let c = 0; c < nComps; c++) {
      let s = 0;
      for (let k = 0; k < m; k++) s += row[k] * components[c].u[k];
      rScores.push(s / rowSum);
    }

    const modScores = X.map((mRow, i) => {
      const arr: number[] = [1];
      for (let c = 0; c < nComps; c++) {
        let s = 0;
        for (let k = 0; k < m; k++) s += mRow[k] * components[c].u[k];
        arr.push(s / rSum[i]);
      }
      return arr;
    });

    const beta = solveLinearOLS(modScores, Y);
    let pred = beta[0];
    for (let c = 0; c < nComps; c++) pred += beta[c + 1] * rScores[c];
    return pred;
  };

  return { predictWithComps };
}

/**
 * TRF-003: Standard Linear Partial Least Squares (PLS / NIPALS) fit & predict.
 */
function fitPLS(X: number[][], Y: number[], maxComp: number) {
  const n = X.length;
  const m = X[0]?.length ?? 0;
  const xMeans = new Array(m).fill(0);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < m; k++) xMeans[k] += X[i][k] / n;
  }
  const yMean = Y.reduce((a, b) => a + b, 0) / n;

  const Xc = X.map((row) => row.map((v, k) => v - xMeans[k]));
  let yRes = Y.map((y) => y - yMean);

  const weights: number[][] = [];
  const xLoadings: number[][] = [];
  const yLoadings: number[] = [];

  const Xcur = Xc.map((r) => [...r]);

  for (let comp = 0; comp < maxComp; comp++) {
    const w = new Array(m).fill(0);
    for (let k = 0; k < m; k++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += Xcur[i][k] * yRes[i];
      w[k] = s;
    }
    const wNorm = Math.sqrt(w.reduce((a, v) => a + v * v, 0));
    if (wNorm > 1e-12) for (let k = 0; k < m; k++) w[k] /= wNorm;

    const t = Xcur.map((row) => row.reduce((a, v, k) => a + v * w[k], 0));
    const tNormSq = Math.max(1e-12, t.reduce((a, v) => a + v * v, 0));

    const p = new Array(m).fill(0);
    for (let k = 0; k < m; k++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += Xcur[i][k] * t[i];
      p[k] = s / tNormSq;
    }

    let q = 0;
    for (let i = 0; i < n; i++) q += yRes[i] * t[i];
    q /= tNormSq;

    for (let i = 0; i < n; i++) {
      yRes[i] -= q * t[i];
      for (let k = 0; k < m; k++) Xcur[i][k] -= t[i] * p[k];
    }

    weights.push(w);
    xLoadings.push(p);
    yLoadings.push(q);
  }

  const predictWithComps = (row: number[], nComps: number): number => {
    const x = row.map((v, k) => v - xMeans[k]);
    let yHat = yMean;
    for (let c = 0; c < nComps; c++) {
      const tVal = x.reduce((a, v, k) => a + v * weights[c][k], 0);
      yHat += yLoadings[c] * tVal;
      for (let k = 0; k < m; k++) x[k] -= tVal * xLoadings[c][k];
    }
    return yHat;
  };

  return { predictWithComps };
}

function calcDistance(a: number[], b: number[], metric: DissimilarityMetric): number {
  if (metric === 'SCD') {
    let s = 0;
    for (let i = 0; i < a.length; i++) {
      const d = Math.sqrt(Math.max(0, a[i])) - Math.sqrt(Math.max(0, b[i]));
      s += d * d;
    }
    return s;
  }
  if (metric === 'bray-curtis') {
    let num = 0;
    let den = 0;
    for (let i = 0; i < a.length; i++) {
      num += Math.abs(a[i] - b[i]);
      den += a[i] + b[i];
    }
    return den > 0 ? num / den : 1;
  }
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

export function runTransferFunction(params: {
  modernSites: ModernSite[];
  fossilSamples: CoreSample[];
  taxa: TaxonMeta[];
  envVar: string;
  envUnit: string;
  method: TransferMethod;
  cvMode?: CrossValidationMode;
  components?: number;
  kAnalogues?: number;
  metric?: DissimilarityMetric;
  bootstrapCycles?: number;
}): TransferResult {
  const {
    modernSites,
    fossilSamples,
    taxa,
    envVar,
    envUnit,
    method,
    cvMode = 'LOO',
    components = 2,
    kAnalogues = 5,
    metric = 'SCD',
    bootstrapCycles = 60,
  } = params;

  const { taxonNames, validSites, Y, X, sortedFossil, Xf, unmatchedFossilTaxa } =
    buildMatchedMatrices(modernSites, fossilSamples, taxa, envVar);

  const n = X.length;
  if (n < 3) {
    return {
      method,
      cvMode,
      envVar,
      unit: envUnit,
      components,
      kAnalogues,
      metric,
      bootstrapCycles,
      apparentR2: 0,
      apparentRMSE: 0,
      cvR2: 0,
      cvRMSEP: 0,
      aveBias: 0,
      maxBias: 0,
      unmatchedFossilTaxa,
      speciesStats: [],
      modernDiagnostics: [],
      fossilPredictions: [],
    };
  }

  const waSummary = fitWA(X, Y, false, false);
  const speciesStats: TransferSpeciesStat[] = taxonNames
    .map((name, k) => ({
      taxonName: name,
      occurrences: waSummary.occurrences[k],
      hillN2: waSummary.hillN2[k],
      optimum: waSummary.optima[k],
      tolerance: waSummary.tolerances[k],
    }))
    .filter((s) => s.occurrences > 0)
    .sort((a, b) => b.hillN2 - a.hillN2);

  const makePredictor = (
    Xsub: number[][],
    Ysub: number[],
    compOverride?: number
  ): ((row: number[], excludeSelfIdx?: number) => number) => {
    if (method === 'WA_INV' || method === 'WA_CLA' || method === 'WATOL_INV' || method === 'WATOL_CLA') {
      const tol = method === 'WATOL_INV' || method === 'WATOL_CLA';
      const cla = method === 'WA_CLA' || method === 'WATOL_CLA';
      const model = fitWA(Xsub, Ysub, tol, cla);
      return (row) => model.predict(row);
    }
    if (method === 'WAPLS') {
      const comp = Math.min(5, Math.max(1, compOverride ?? components));
      const model = fitWAPLS(Xsub, Ysub, comp);
      return (row) => model.predictWithComps(row, comp);
    }
    if (method === 'PLS') {
      const comp = Math.min(5, Math.max(1, compOverride ?? components));
      const model = fitPLS(Xsub, Ysub, comp);
      return (row) => model.predictWithComps(row, comp);
    }
    return (row, excludeIdx = -1) => {
      const dists: { idx: number; d: number }[] = [];
      for (let i = 0; i < Xsub.length; i++) {
        if (i === excludeIdx) continue;
        dists.push({ idx: i, d: calcDistance(row, Xsub[i], metric) });
      }
      dists.sort((a, b) => a.d - b.d);
      const topK = dists.slice(0, Math.min(kAnalogues, dists.length));
      let num = 0;
      let den = 0;
      for (const item of topK) {
        const w = 1 / Math.max(1e-5, item.d);
        num += w * Ysub[item.idx];
        den += w;
      }
      return den > 0 ? num / den : Ysub[0];
    };
  };

  const fullPredict = makePredictor(X, Y);
  const apparentPred = X.map((row) => fullPredict(row));
  const apparentStats = computeStats(Y, apparentPred);

  // Cross-validation (LOO or k-fold)
  const cvPred = new Array(n).fill(0);
  if (cvMode === 'LOO') {
    for (let i = 0; i < n; i++) {
      if (method === 'MAT') {
        cvPred[i] = fullPredict(X[i], i);
      } else {
        const Xloo = X.filter((_, idx) => idx !== i);
        const Yloo = Y.filter((_, idx) => idx !== i);
        cvPred[i] = makePredictor(Xloo, Yloo)(X[i]);
      }
    }
  } else {
    const kFolds = cvMode === 'kfold-5' ? 5 : 10;
    const indices = Array.from({ length: n }, (_, i) => i);
    for (let f = 0; f < kFolds; f++) {
      const testIdx = new Set(indices.filter((idx) => idx % kFolds === f));
      const Xtrain = X.filter((_, idx) => !testIdx.has(idx));
      const Ytrain = Y.filter((_, idx) => !testIdx.has(idx));
      const pFold = makePredictor(Xtrain, Ytrain);
      for (const idx of testIdx) {
        cvPred[idx] = pFold(X[idx]);
      }
    }
  }
  const cvStats = computeStats(Y, cvPred);

  let waplsSummary: WAPLSComponentSummary[] | undefined;
  if (method === 'WAPLS' || method === 'PLS') {
    waplsSummary = [];
    let prevRmsep = 0;
    let prevResids: number[] | null = null;
    const maxC = Math.min(5, Math.max(1, n - 4));
    for (let c = 1; c <= maxC; c++) {
      const cPred: number[] = [];
      for (let i = 0; i < n; i++) {
        const Xloo = X.filter((_, idx) => idx !== i);
        const Yloo = Y.filter((_, idx) => idx !== i);
        cPred.push(makePredictor(Xloo, Yloo, c)(X[i]));
      }
      const st = computeStats(Y, cPred);
      const resids = cPred.map((p, i) => p - Y[i]);
      const pctChange = c === 1 ? 0 : prevRmsep > 0 ? ((st.rmse - prevRmsep) / prevRmsep) * 100 : 0;
      const pValue = c === 1 || !prevResids ? undefined : vanDerVoetPValue(prevResids, resids, 9187 + c * 17);
      waplsSummary.push({
        component: c,
        rmsep: st.rmse,
        r2: st.r2,
        aveBias: st.aveBias,
        maxBias: st.maxBias,
        pctChange,
        pValue,
      });
      prevRmsep = st.rmse;
      prevResids = resids;
    }
  }

  const modernMinDists: number[] = [];
  for (let i = 0; i < n; i++) {
    let minD = Infinity;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = calcDistance(X[i], X[j], metric);
      if (d < minD) minD = d;
    }
    modernMinDists.push(minD);
  }
  modernMinDists.sort((a, b) => a - b);
  const p5Threshold = modernMinDists[Math.max(0, Math.floor(0.05 * modernMinDists.length))];
  const p10Threshold = modernMinDists[Math.max(0, Math.floor(0.1 * modernMinDists.length))];

  const nFossil = Xf.length;
  const bootPreds: number[][] = Array.from({ length: nFossil }, () => []);
  const cycles = Math.min(120, Math.max(15, bootstrapCycles));

  let seed = 42197;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let b = 0; b < cycles; b++) {
    const Xb: number[][] = [];
    const Yb: number[] = [];
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rand() * n);
      Xb.push(X[idx]);
      Yb.push(Y[idx]);
    }
    const pBoot = makePredictor(Xb, Yb);
    for (let f = 0; f < nFossil; f++) bootPreds[f].push(pBoot(Xf[f]));
  }

  const modernDiagnostics: TransferModernDiagnostic[] = validSites.map((site, i) => ({
    siteId: site.id,
    siteName: site.siteName,
    observed: Y[i],
    predicted: apparentPred[i],
    cvPredicted: cvPred[i],
    residual: cvPred[i] - Y[i],
  }));

  const minModernY = Math.min(...Y);
  const maxModernY = Math.max(...Y);

  const fossilPredictions: TransferFossilPrediction[] = sortedFossil.map((s, fIdx) => {
    const row = Xf[fIdx];
    const predicted = fullPredict(row);

    const bArr = bootPreds[fIdx];
    const bMean = bArr.reduce((a, b) => a + b, 0) / bArr.length;
    const s1 = Math.sqrt(bArr.reduce((acc, v) => acc + Math.pow(v - bMean, 2), 0) / bArr.length);
    const sampleErr = Math.sqrt(s1 * s1 + Math.pow(cvStats.rmse * 0.55, 2));

    const dists = validSites
      .map((site, i) => ({
        siteName: site.siteName,
        distance: calcDistance(row, X[i], metric),
        envValue: Y[i],
      }))
      .sort((a, b) => a.distance - b.distance);

    const minDC = dists[0]?.distance ?? 0;
    const analogueQuality: 'Good' | 'Fair' | 'Poor' =
      minDC <= p5Threshold ? 'Good' : minDC <= p10Threshold ? 'Fair' : 'Poor';

    let extrapolationWarning: string | undefined;
    if (predicted < minModernY || predicted > maxModernY) {
      extrapolationWarning = `Extrapolated outside training range [${minModernY.toFixed(1)}, ${maxModernY.toFixed(1)}]`;
    } else if (analogueQuality === 'Poor') {
      extrapolationWarning = 'No close modern analogue (MinDC > 10th percentile)';
    }

    return {
      sampleId: s.id,
      depth: s.depth,
      age: s.age,
      predicted,
      error: sampleErr,
      minDC,
      analogueQuality,
      extrapolationWarning,
      closestAnalogues: dists.slice(0, 3),
    };
  });

  // analogue::timetrack — Hellinger PCA of modern calibration sites with passive projection of fossil core trajectory
  let timetrack: TransferTimetrack | undefined;
  const mCols = X[0]?.length ?? 0;
  if (n >= 3 && mCols >= 2) {
    const Hmod = X.map((r) => r.map((v) => Math.sqrt(Math.max(0, v))));
    const Hfos = Xf.map((r) => r.map((v) => Math.sqrt(Math.max(0, v))));
    const colMeans = new Array(mCols).fill(0);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < mCols; k++) colMeans[k] += Hmod[i][k] / n;
    }
    const Zmod = Hmod.map((r) => r.map((v, k) => v - colMeans[k]));
    const Zfos = Hfos.map((r) => r.map((v, k) => v - colMeans[k]));

    // Dual Gram matrix G = Z * Z^T (n x n) so eigensolver stays fast regardless of species count
    const G: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = i; j < n; j++) {
        let dot = 0;
        for (let k = 0; k < mCols; k++) dot += Zmod[i][k] * Zmod[j][k];
        G[i][j] = dot;
        G[j][i] = dot;
      }
    }
    const { values, vectors } = jacobiEigen(G);
    const totalVar = Math.max(1e-9, values.reduce((a, b) => a + b, 0));
    const l1 = Math.max(1e-9, values[0] ?? 1);
    const l2 = Math.max(1e-9, values[1] ?? 1);
    const u1 = vectors[0] ?? new Array(n).fill(0);
    const u2 = vectors[1] ?? new Array(n).fill(0);

    // Species loadings v_a = (Z^T u_a) / sqrt(lambda_a)
    const v1 = new Array(mCols).fill(0);
    const v2 = new Array(mCols).fill(0);
    const invS1 = 1 / Math.sqrt(l1);
    const invS2 = 1 / Math.sqrt(l2);
    for (let k = 0; k < mCols; k++) {
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < n; i++) {
        s1 += Zmod[i][k] * u1[i];
        s2 += Zmod[i][k] * u2[i];
      }
      v1[k] = s1 * invS1;
      v2[k] = s2 * invS2;
    }

    const modernPoints = validSites.map((site, i) => ({
      siteName: site.siteName,
      envValue: Y[i],
      axis1: u1[i] * Math.sqrt(l1),
      axis2: u2[i] * Math.sqrt(l2),
    }));

    // Order trajectory chronologically (base/oldest -> surface/youngest)
    const fossilWithIdx = fossilPredictions.map((fp, fIdx) => ({ fp, z: Zfos[fIdx] }));
    fossilWithIdx.sort((a, b) => b.fp.depth - a.fp.depth);

    const fossilTrajectory = fossilWithIdx.map(({ fp, z }) => {
      let a1 = 0;
      let a2 = 0;
      for (let k = 0; k < mCols; k++) {
        a1 += z[k] * v1[k];
        a2 += z[k] * v2[k];
      }
      return {
        depth: fp.depth,
        age: fp.age,
        axis1: a1,
        axis2: a2,
        analogueQuality: fp.analogueQuality,
      };
    });

    timetrack = {
      axis1VarPct: (l1 / totalVar) * 100,
      axis2VarPct: (l2 / totalVar) * 100,
      modernPoints,
      fossilTrajectory,
    };
  }

  return {
    method,
    cvMode,
    envVar,
    unit: envUnit,
    components,
    kAnalogues,
    metric,
    bootstrapCycles: cycles,
    apparentR2: apparentStats.r2,
    apparentRMSE: apparentStats.rmse,
    cvR2: cvStats.r2,
    cvRMSEP: cvStats.rmse,
    aveBias: cvStats.aveBias,
    maxBias: cvStats.maxBias,
    p5Threshold,
    p10Threshold,
    unmatchedFossilTaxa,
    speciesStats,
    waplsSummary,
    modernDiagnostics,
    fossilPredictions,
    timetrack,
  };
}

/**
 * Lightweight Minimum Dissimilarity Coefficient (MinDC) calculator for stratigraphic plotting.
 * Computes Squared Chord Distance (or Bray-Curtis / Euclidean) between each fossil level and its
 * closest modern site, plus the 5th and 10th percentile modern pairwise dissimilarity cutoffs.
 */
export function computeSampleMinDC(params: {
  modernSites: ModernSite[];
  fossilSamples: CoreSample[];
  taxa: TaxonMeta[];
  metric?: DissimilarityMetric;
}): {
  p5Threshold: number;
  p10Threshold: number;
  values: { depth: number; minDC: number; quality: 'Good' | 'Fair' | 'Poor' }[];
} | null {
  const { modernSites, fossilSamples, taxa, metric = 'SCD' } = params;
  if (modernSites.length < 3 || fossilSamples.length === 0) return null;

  const bioTaxa = taxa.filter((t) => t.group !== 'Geochemistry');
  const fossilActiveTaxa = bioTaxa.length > 0 ? bioTaxa : taxa;
  const modernSpeciesSet = new Set<string>();
  for (const site of modernSites) {
    for (const [k, v] of Object.entries(site.abundances)) {
      if (v !== null && v !== undefined && v > 0) modernSpeciesSet.add(k);
    }
  }

  const modernNamesLower = new Map<string, string>();
  for (const mName of modernSpeciesSet) {
    modernNamesLower.set(mName.trim().toLowerCase(), mName);
  }

  const modernKeyByTaxonId = new Map<string, string>();
  for (const t of fossilActiveTaxa) {
    for (const cand of [t.name, t.code ?? '', ...(t.synonyms ?? [])]) {
      const mKey = modernNamesLower.get(cand.trim().toLowerCase());
      if (mKey) {
        modernKeyByTaxonId.set(t.id, mKey);
        break;
      }
    }
  }

  const canonicalCols: { modernKey?: string; fossilTaxon?: TaxonMeta }[] = [];
  const addedModern = new Set<string>();
  for (const t of fossilActiveTaxa) {
    const mKey = modernKeyByTaxonId.get(t.id);
    if (mKey) addedModern.add(mKey);
    canonicalCols.push({ modernKey: mKey, fossilTaxon: t });
  }
  for (const mKey of modernSpeciesSet) {
    if (!addedModern.has(mKey)) {
      canonicalCols.push({ modernKey: mKey });
    }
  }

  const X: number[][] = [];
  for (const site of modernSites) {
    const row = canonicalCols.map((c) => {
      const v = c.modernKey ? site.abundances[c.modernKey] : 0;
      return v !== null && v !== undefined && Number.isFinite(v) ? Math.max(0, v) : 0;
    });
    const sum = row.reduce((a, b) => a + b, 0);
    if (sum > 0) X.push(row.map((v) => v / sum));
  }
  if (X.length < 3) return null;

  const modernMinDists: number[] = [];
  for (let i = 0; i < X.length; i++) {
    let minD = Infinity;
    for (let j = 0; j < X.length; j++) {
      if (i === j) continue;
      const d = calcDistance(X[i], X[j], metric);
      if (d < minD) minD = d;
    }
    modernMinDists.push(minD);
  }
  modernMinDists.sort((a, b) => a - b);
  const p5Threshold = modernMinDists[Math.max(0, Math.floor(0.05 * modernMinDists.length))];
  const p10Threshold = modernMinDists[Math.max(0, Math.floor(0.1 * modernMinDists.length))];

  const fossilSums = computeSampleSums(fossilSamples, taxa);
  const sortedFossil = [...fossilSamples].sort((a, b) => a.depth - b.depth);
  const values = sortedFossil.map((s) => {
    const row = canonicalCols.map((c) => {
      const t = c.fossilTaxon;
      const v = t ? s.counts[t.id] : 0;
      return v !== null && v !== undefined && Number.isFinite(v) ? Math.max(0, v) : 0;
    });
    const sum = fossilSums[s.id] > 0 ? fossilSums[s.id] : row.reduce((a, b) => a + b, 0);
    const xf = row.map((v) => (sum > 0 ? v / sum : 0));

    let minDC = Infinity;
    for (let i = 0; i < X.length; i++) {
      const d = calcDistance(xf, X[i], metric);
      if (d < minDC) minDC = d;
    }
    if (!Number.isFinite(minDC)) minDC = 0;
    const quality: 'Good' | 'Fair' | 'Poor' =
      minDC <= p5Threshold ? 'Good' : minDC <= p10Threshold ? 'Fair' : 'Poor';
    return { depth: s.depth, minDC, quality };
  });

  return { p5Threshold, p10Threshold, values };
}

