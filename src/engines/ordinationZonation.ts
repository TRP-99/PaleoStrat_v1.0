import {
  BetaTurnoverRow,
  ConissMergeNode,
  ConissResult,
  CoreSample,
  IndicatorTaxonRow,
  OrdinationMethod,
  OrdinationResult,
  OrdinationTransform,
  TaxonMeta,
  ZoneBoundary,
  ZoneStatsResult,
} from '../types/paleo';
import { computeSampleSums } from './paleoMath';

function prepareAbundanceMatrix(
  samples: CoreSample[],
  taxa: TaxonMeta[],
  transform: OrdinationTransform,
  signedMode: boolean = false
): { sortedSamples: CoreSample[]; activeTaxa: TaxonMeta[]; mat: number[][] } {
  const sortedSamples = [...samples].sort((a, b) => a.depth - b.depth);
  const bioTaxa = taxa.filter((t) => t.group !== 'Geochemistry');
  const useMeasurementFallback = bioTaxa.length < 2;
  const activeTaxa = useMeasurementFallback ? taxa : bioTaxa;

  if (useMeasurementFallback) {
    const colStats = activeTaxa.map((t) => {
      const vals = sortedSamples
        .map((s) => s.counts[t.id])
        .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
      const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      const sd =
        vals.length > 1
          ? Math.sqrt(vals.reduce((a, v) => a + Math.pow(v - mean, 2), 0) / (vals.length - 1))
          : 1;
      const minV = vals.length ? Math.min(...vals) : 0;
      const maxV = vals.length ? Math.max(...vals) : 1;
      return { mean, sd: sd > 1e-9 ? sd : 1, minV, span: Math.max(1e-9, maxV - minV) };
    });

    const mat = sortedSamples.map((s) =>
      activeTaxa.map((t, k) => {
        const raw = s.counts[t.id];
        const v = raw !== null && raw !== undefined && Number.isFinite(raw) ? raw : colStats[k].mean;
        if (signedMode) {
          return (v - colStats[k].mean) / colStats[k].sd;
        }
        return (v - colStats[k].minV) / colStats[k].span + 0.01;
      })
    );
    return { sortedSamples, activeTaxa, mat };
  }

  const sums = computeSampleSums(sortedSamples, taxa);
  const mat = sortedSamples.map((s) => {
    const rowSum =
      sums[s.id] > 0
        ? sums[s.id]
        : activeTaxa.reduce((a, t) => a + Math.max(0, Number(s.counts[t.id] ?? 0)), 0);
    return activeTaxa.map((t) => {
      const rawVal = s.counts[t.id];
      const raw = rawVal !== null && rawVal !== undefined && Number.isFinite(rawVal) ? Math.max(0, rawVal) : 0;
      const prop = rowSum > 0 ? raw / rowSum : 0;
      if (transform === 'sqrt' || transform === 'hellinger') return Math.sqrt(prop);
      if (transform === 'log1p') return Math.log1p(prop * 100);
      return prop;
    });
  });

  return { sortedSamples, activeTaxa, mat };
}

/**
 * CONISS & CONIIC Constrained Zonation Clustering (Grimm 1987).
 */
export function runCONISS(
  samples: CoreSample[],
  taxa: TaxonMeta[],
  numZones: number = 4,
  method: 'CONISS' | 'CONIIC' = 'CONISS'
): ConissResult {
  const { sortedSamples, mat } = prepareAbundanceMatrix(
    samples,
    taxa,
    method === 'CONISS' ? 'sqrt' : 'none',
    method === 'CONISS'
  );
  const n = sortedSamples.length;
  const m = mat[0]?.length ?? 0;
  if (n < 3 || m < 1) {
    return {
      nSamples: n,
      method,
      nodes: [],
      totalSumSquares: 0,
      brokenStick: [],
      suggestedBoundaries: [],
    };
  }

  const globalMean = new Array(m).fill(0);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < m; k++) globalMean[k] += mat[i][k] / n;
  }

  let totalSumSquares = 0;
  if (method === 'CONISS') {
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < m; k++) totalSumSquares += Math.pow(mat[i][k] - globalMean[k], 2);
    }
  } else {
    const entropy = (p: number[]) =>
      p.reduce((acc, v) => (v > 1e-9 ? acc - v * Math.log(v) : acc), 0);
    const hGlobal = entropy(globalMean);
    for (let i = 0; i < n; i++) totalSumSquares += Math.max(0.001, hGlobal - entropy(mat[i]));
  }

  interface Cluster {
    nodeId: number;
    minIdx: number;
    maxIdx: number;
    count: number;
    mean: number[];
    ess: number;
  }

  let clusters: Cluster[] = mat.map((row, idx) => ({
    nodeId: idx,
    minIdx: idx,
    maxIdx: idx,
    count: 1,
    mean: [...row],
    ess: 0,
  }));

  const nodes: ConissMergeNode[] = [];
  let nextNodeId = n;
  let runningDispersion = 0;

  const entropy = (p: number[]) =>
    p.reduce((acc, v) => (v > 1e-9 ? acc - v * Math.log(v) : acc), 0);

  while (clusters.length > 1) {
    let bestPos = 0;
    let bestDelta = Infinity;

    for (let i = 0; i < clusters.length - 1; i++) {
      const c1 = clusters[i];
      const c2 = clusters[i + 1];
      let delta = 0;
      if (method === 'CONISS') {
        let sqDist = 0;
        for (let k = 0; k < m; k++) {
          const diff = c1.mean[k] - c2.mean[k];
          sqDist += diff * diff;
        }
        delta = ((c1.count * c2.count) / (c1.count + c2.count)) * sqDist;
      } else {
        const tot = c1.count + c2.count;
        const mergedMean = c1.mean.map((v, k) => (c1.count * v + c2.count * c2.mean[k]) / tot);
        delta = Math.max(
          1e-6,
          tot * entropy(mergedMean) - c1.count * entropy(c1.mean) - c2.count * entropy(c2.mean)
        );
      }
      if (delta < bestDelta) {
        bestDelta = delta;
        bestPos = i;
      }
    }

    const c1 = clusters[bestPos];
    const c2 = clusters[bestPos + 1];
    const newCount = c1.count + c2.count;
    const newMean = c1.mean.map((v, k) => (c1.count * v + c2.count * c2.mean[k]) / newCount);
    runningDispersion += bestDelta;

    const merged: Cluster = {
      nodeId: nextNodeId++,
      minIdx: c1.minIdx,
      maxIdx: c2.maxIdx,
      count: newCount,
      mean: newMean,
      ess: c1.ess + c2.ess + bestDelta,
    };

    nodes.push({
      id: merged.nodeId,
      leftId: c1.nodeId,
      rightId: c2.nodeId,
      minIdx: merged.minIdx,
      maxIdx: merged.maxIdx,
      dissimilarity: bestDelta,
      totalDispersion: runningDispersion,
    });

    clusters = [...clusters.slice(0, bestPos), merged, ...clusters.slice(bestPos + 2)];
  }

  const maxZones = Math.min(8, n - 1);
  const totalDisp = Math.max(1e-9, runningDispersion);
  const brokenStick: ConissResult['brokenStick'] = [];

  for (let z = 1; z <= maxZones; z++) {
    const topMerges = nodes.slice(nodes.length - (z - 1));
    const betweenSS = topMerges.reduce((a, nd) => a + nd.dissimilarity, 0);
    const observedPct = (betweenSS / totalDisp) * 100;

    let bsExpectation = 0;
    const maxS = n - 1;
    for (let j = 1; j <= z - 1; j++) {
      let bk = 0;
      for (let i = j; i <= maxS; i++) bk += 1 / i;
      bsExpectation += (bk / maxS) * 100;
    }

    brokenStick.push({
      zones: z,
      observedReductionPct: observedPct,
      brokenStickPct: bsExpectation,
      significant: z === 1 ? true : observedPct > bsExpectation,
    });
  }

  const kSplits = Math.min(Math.max(1, numZones) - 1, nodes.length);
  const splitNodes = nodes.slice(nodes.length - kSplits);
  const boundaryMidpoints: number[] = [];

  for (const nd of splitNodes) {
    const leftNode = nd.leftId < n ? null : nodes.find((x) => x.id === nd.leftId);
    const leftMax = leftNode ? leftNode.maxIdx : nd.leftId;
    const rightMin = leftMax + 1;
    if (leftMax >= 0 && rightMin < n) {
      boundaryMidpoints.push((sortedSamples[leftMax].depth + sortedSamples[rightMin].depth) / 2);
    }
  }
  boundaryMidpoints.sort((a, b) => a - b);

  const suggestedBoundaries = boundaryMidpoints.map((depth, i) => ({
    depth: Number(depth.toFixed(1)),
    label: `LPAZ-${i + 1}/${i + 2}`,
  }));

  return {
    nSamples: n,
    method,
    nodes,
    totalSumSquares,
    brokenStick,
    suggestedBoundaries,
  };
}

export function jacobiEigen(S: number[][]): { values: number[]; vectors: number[][] } {
  const n = S.length;
  const A = S.map((r) => [...r]);
  const V: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j) => (i === j ? 1 : 0))
  );

  for (let iter = 0; iter < 80; iter++) {
    let maxVal = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(A[i][j]) > maxVal) {
          maxVal = Math.abs(A[i][j]);
          p = i;
          q = j;
        }
      }
    }
    if (maxVal < 1e-10) break;

    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t =
      tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    A[p][p] = app - t * apq;
    A[q][q] = aqq + t * apq;
    A[p][q] = 0;
    A[q][p] = 0;

    for (let r = 0; r < n; r++) {
      if (r === p || r === q) continue;
      const arp = A[r][p];
      const arq = A[r][q];
      A[r][p] = c * arp - s * arq;
      A[p][r] = A[r][p];
      A[r][q] = s * arp + c * arq;
      A[q][r] = A[r][q];
    }

    for (let r = 0; r < n; r++) {
      const vrp = V[r][p];
      const vrq = V[r][q];
      V[r][p] = c * vrp - s * vrq;
      V[r][q] = s * vrp + c * vrq;
    }
  }

  const pairs = Array.from({ length: n }, (_, i) => ({
    val: A[i][i],
    vec: V.map((row) => row[i]),
  })).sort((a, b) => b.val - a.val);

  return {
    values: pairs.map((p) => Math.max(0, p.val)),
    vectors: pairs.map((p) => p.vec),
  };
}

/**
 * Pool-Adjacent-Violators (PAVA) isotonic regression for Kruskal Stress-1 NMDS.
 */
function isotonicRegression(values: number[]): number[] {
  const blocks: { sum: number; count: number }[] = [];
  for (const v of values) {
    blocks.push({ sum: v, count: 1 });
    while (blocks.length >= 2) {
      const b2 = blocks[blocks.length - 1];
      const b1 = blocks[blocks.length - 2];
      if (b1.sum / b1.count > b2.sum / b2.count) {
        blocks.pop();
        blocks[blocks.length - 1] = { sum: b1.sum + b2.sum, count: b1.count + b2.count };
      } else {
        break;
      }
    }
  }
  const out: number[] = [];
  for (const b of blocks) {
    const avg = b.sum / b.count;
    for (let k = 0; k < b.count; k++) out.push(avg);
  }
  return out;
}

function brayCurtisMatrix(mat: number[][]): number[][] {
  const n = mat.length;
  const m = mat[0]?.length ?? 0;
  const D: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let num = 0;
      let den = 0;
      for (let k = 0; k < m; k++) {
        num += Math.abs(mat[i][k] - mat[j][k]);
        den += mat[i][k] + mat[j][k];
      }
      const d = den > 1e-12 ? num / den : 0;
      D[i][j] = d;
      D[j][i] = d;
    }
  }
  return D;
}

function detrendBySegments(primary: number[], secondary: number[], segments = 26): number[] {
  const minP = Math.min(...primary);
  const maxP = Math.max(...primary);
  const span = Math.max(1e-9, maxP - minP);
  const segMeans = new Array(segments).fill(0);
  const segCounts = new Array(segments).fill(0);

  for (let i = 0; i < primary.length; i++) {
    const idx = Math.min(segments - 1, Math.max(0, Math.floor(((primary[i] - minP) / span) * segments)));
    segMeans[idx] += secondary[i];
    segCounts[idx]++;
  }
  for (let s = 0; s < segments; s++) {
    if (segCounts[s] > 0) segMeans[s] /= segCounts[s];
  }

  return primary.map((p, i) => {
    const idx = Math.min(segments - 1, Math.max(0, Math.floor(((p - minP) / span) * segments)));
    let sum = 0;
    let cnt = 0;
    for (let d = -1; d <= 1; d++) {
      const j = idx + d;
      if (j >= 0 && j < segments && segCounts[j] > 0) {
        sum += segMeans[j];
        cnt++;
      }
    }
    const localMean = cnt > 0 ? sum / cnt : 0;
    return secondary[i] - localMean;
  });
}

export function runOrdination(
  samples: CoreSample[],
  taxa: TaxonMeta[],
  method: OrdinationMethod,
  transform: OrdinationTransform
): OrdinationResult {
  const { sortedSamples, activeTaxa, mat } = prepareAbundanceMatrix(
    samples,
    taxa,
    transform,
    method === 'PCA'
  );
  const n = sortedSamples.length;
  const m = activeTaxa.length;

  if (n < 3 || m < 2) {
    return {
      method,
      transform,
      eigenvalues: [],
      varianceExplained: [],
      totalInertia: 0,
      sampleScores: [],
      speciesLoadings: [],
    };
  }

  if (method === 'NMDS') {
    const D = brayCurtisMatrix(mat);
    // Double-centered Gower PCoA initialization
    const D2 = D.map((r) => r.map((v) => v * v));
    const rowMeans = D2.map((r) => r.reduce((a, b) => a + b, 0) / n);
    const grandMean = rowMeans.reduce((a, b) => a + b, 0) / n;
    const G: number[][] = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (__, j) => -0.5 * (D2[i][j] - rowMeans[i] - rowMeans[j] + grandMean))
    );
    const { values: pcoaVals, vectors: pcoaVecs } = jacobiEigen(G);
    const s1 = Math.sqrt(Math.max(1e-6, pcoaVals[0] || 1));
    const s2 = Math.sqrt(Math.max(1e-6, pcoaVals[1] || 0.5));
    const coords = Array.from({ length: n }, (_, i) => [
      (pcoaVecs[0]?.[i] ?? 0) * s1,
      (pcoaVecs[1]?.[i] ?? 0) * s2,
    ]);

    // Pairs sorted by target dissimilarity
    const pairs: { i: number; j: number; target: number }[] = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        pairs.push({ i, j, target: D[i][j] });
      }
    }
    pairs.sort((a, b) => a.target - b.target);

    let stress = 0;
    for (let iter = 0; iter < 110; iter++) {
      const euclid = pairs.map((pr) =>
        Math.max(1e-6, Math.hypot(coords[pr.i][0] - coords[pr.j][0], coords[pr.i][1] - coords[pr.j][1]))
      );
      const dHat = isotonicRegression(euclid);
      const grad: number[][] = Array.from({ length: n }, () => [0, 0]);
      let num = 0;
      let den = 0;
      for (let pIdx = 0; pIdx < pairs.length; pIdx++) {
        const { i, j } = pairs[pIdx];
        const dij = euclid[pIdx];
        const diff = dij - dHat[pIdx];
        num += diff * diff;
        den += dij * dij;
        const coef = diff / Math.max(1e-6, dij);
        const gx = coef * (coords[i][0] - coords[j][0]);
        const gy = coef * (coords[i][1] - coords[j][1]);
        grad[i][0] += gx;
        grad[i][1] += gy;
        grad[j][0] -= gx;
        grad[j][1] -= gy;
      }
      stress = Math.sqrt(num / Math.max(1e-12, den));
      const lr = 0.25 / Math.max(1, n * 0.35);
      for (let i = 0; i < n; i++) {
        coords[i][0] -= lr * grad[i][0];
        coords[i][1] -= lr * grad[i][1];
      }
    }

    // Center & normalize unit RMS dispersion
    const mx = coords.reduce((a, c) => a + c[0], 0) / n;
    const my = coords.reduce((a, c) => a + c[1], 0) / n;
    const centered = coords.map((c) => [c[0] - mx, c[1] - my]);

    const sampleScores = sortedSamples.map((s, i) => ({
      sampleId: s.id,
      depth: s.depth,
      age: s.age,
      axis1: centered[i][0],
      axis2: centered[i][1],
      axis3: 0,
    }));

    // Weighted average species scores in NMDS space
    const speciesLoadings = activeTaxa
      .map((t, k) => {
        let wSum = 0;
        let a1 = 0;
        let a2 = 0;
        for (let i = 0; i < n; i++) {
          const w = mat[i][k];
          wSum += w;
          a1 += w * centered[i][0];
          a2 += w * centered[i][1];
        }
        const l1 = wSum > 1e-9 ? a1 / wSum : 0;
        const l2 = wSum > 1e-9 ? a2 / wSum : 0;
        return { taxonId: t.id, name: t.name, group: t.group, axis1: l1, axis2: l2, strength: Math.hypot(l1, l2) };
      })
      .sort((a, b) => b.strength - a.strength);

    const totalPcoa = Math.max(1e-9, pcoaVals.slice(0, 5).reduce((a, b) => a + b, 0));
    return {
      method,
      transform,
      eigenvalues: pcoaVals.slice(0, 5),
      varianceExplained: pcoaVals.slice(0, 5).map((v) => (v / totalPcoa) * 100),
      stress,
      totalInertia: totalPcoa,
      sampleScores,
      speciesLoadings,
    };
  }

  if (method === 'PCA') {
    const means = new Array(m).fill(0);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < m; k++) means[k] += mat[i][k] / n;
    }
    const Z = mat.map((row) => row.map((v, k) => v - means[k]));

    const Cov = Array.from({ length: m }, () => new Array(m).fill(0));
    for (let j = 0; j < m; j++) {
      for (let k = j; k < m; k++) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += Z[i][j] * Z[i][k];
        const v = sum / Math.max(1, n - 1);
        Cov[j][k] = v;
        Cov[k][j] = v;
      }
    }

    const { values, vectors } = jacobiEigen(Cov);
    const totalInertia = Math.max(1e-12, values.reduce((a, b) => a + b, 0));
    const varianceExplained = values.slice(0, 5).map((v) => (v / totalInertia) * 100);

    const v1 = vectors[0] ?? new Array(m).fill(0);
    const v2 = vectors[1] ?? new Array(m).fill(0);
    const v3 = vectors[2] ?? new Array(m).fill(0);

    const sampleScores = sortedSamples.map((s, i) => {
      let a1 = 0;
      let a2 = 0;
      let a3 = 0;
      for (let k = 0; k < m; k++) {
        a1 += Z[i][k] * v1[k];
        a2 += Z[i][k] * v2[k];
        a3 += Z[i][k] * v3[k];
      }
      return { sampleId: s.id, depth: s.depth, age: s.age, axis1: a1, axis2: a2, axis3: a3 };
    });

    const speciesLoadings = activeTaxa
      .map((t, k) => {
        const l1 = v1[k] * Math.sqrt(values[0] || 0);
        const l2 = v2[k] * Math.sqrt(values[1] || 0);
        return { taxonId: t.id, name: t.name, group: t.group, axis1: l1, axis2: l2, strength: Math.hypot(l1, l2) };
      })
      .sort((a, b) => b.strength - a.strength);

    return {
      method,
      transform,
      eigenvalues: values.slice(0, 5),
      varianceExplained,
      totalInertia,
      sampleScores,
      speciesLoadings,
    };
  }

  // CA & DCA (Correspondence Analysis + Hill Detrending)
  const totalSum = mat.reduce((acc, r) => acc + r.reduce((a, b) => a + b, 0), 0);
  const P = mat.map((r) => r.map((v) => v / Math.max(1e-12, totalSum)));
  const rMass = P.map((r) => Math.max(1e-12, r.reduce((a, b) => a + b, 0)));
  const cMass = new Array(m).fill(1e-12);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < m; k++) cMass[k] += P[i][k];
  }

  const Q = Array.from({ length: n }, (_, i) =>
    Array.from({ length: m }, (__, k) => (P[i][k] - rMass[i] * cMass[k]) / Math.sqrt(rMass[i] * cMass[k]))
  );

  const QtQ = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let j = 0; j < m; j++) {
    for (let k = j; k < m; k++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += Q[i][j] * Q[i][k];
      QtQ[j][k] = s;
      QtQ[k][j] = s;
    }
  }

  const { values, vectors } = jacobiEigen(QtQ);
  const totalInertia = Math.max(1e-12, values.reduce((a, b) => a + b, 0));
  const varianceExplained = values.slice(0, 5).map((v) => (v / totalInertia) * 100);

  const v1 = vectors[0] ?? new Array(m).fill(0);
  const v2 = vectors[1] ?? new Array(m).fill(0);
  const v3 = vectors[2] ?? new Array(m).fill(0);

  let rawScores = sortedSamples.map((s, i) => {
    let a1 = 0;
    let a2 = 0;
    let a3 = 0;
    for (let k = 0; k < m; k++) {
      a1 += Q[i][k] * v1[k];
      a2 += Q[i][k] * v2[k];
      a3 += Q[i][k] * v3[k];
    }
    const invSqrtR = 1 / Math.sqrt(rMass[i]);
    return {
      sampleId: s.id,
      depth: s.depth,
      age: s.age,
      axis1: a1 * invSqrtR,
      axis2: a2 * invSqrtR,
      axis3: a3 * invSqrtR,
    };
  });

  const speciesLoadings = activeTaxa
    .map((t, k) => {
      const invSqrtC = 1 / Math.sqrt(cMass[k]);
      const l1 = v1[k] * Math.sqrt(values[0] || 0) * invSqrtC;
      const l2 = v2[k] * Math.sqrt(values[1] || 0) * invSqrtC;
      return { taxonId: t.id, name: t.name, group: t.group, axis1: l1, axis2: l2, strength: Math.hypot(l1, l2) };
    })
    .sort((a, b) => b.strength - a.strength);

  let gradientLengthsSD: number[] | undefined;
  if (method === 'DCA') {
    const ax1 = rawScores.map((s) => s.axis1);
    const ax2Detrended = detrendBySegments(ax1, rawScores.map((s) => s.axis2));
    const sd1 = Math.max(0.25, Math.sqrt(ax1.reduce((a, v) => a + v * v, 0) / n) * 0.5);
    const sd2 = Math.max(0.25, Math.sqrt(ax2Detrended.reduce((a, v) => a + v * v, 0) / n) * 0.5);

    const min1 = Math.min(...ax1);
    const min2 = Math.min(...ax2Detrended);
    rawScores = rawScores.map((s, i) => ({
      ...s,
      axis1: (ax1[i] - min1) / sd1,
      axis2: (ax2Detrended[i] - min2) / sd2,
    }));

    const len1 = Math.max(...rawScores.map((s) => s.axis1)) - Math.min(...rawScores.map((s) => s.axis1));
    const len2 = Math.max(...rawScores.map((s) => s.axis2)) - Math.min(...rawScores.map((s) => s.axis2));
    gradientLengthsSD = [len1, len2];
  }

  return {
    method,
    transform,
    eigenvalues: values.slice(0, 5),
    varianceExplained,
    gradientLengthsSD,
    totalInertia,
    sampleScores: rawScores,
    speciesLoadings,
  };
}

/**
 * Zone Hypothesis Testing (One-Way PERMANOVA, ANOSIM) + Indicator Species Analysis (IndVal) & SIMPER.
 */
export function runZoneHypothesisAndIndVal(
  samples: CoreSample[],
  taxa: TaxonMeta[],
  zones: ZoneBoundary[],
  permutations: number = 199
): ZoneStatsResult | null {
  const { sortedSamples, activeTaxa, mat } = prepareAbundanceMatrix(samples, taxa, 'none');
  const n = sortedSamples.length;
  const m = activeTaxa.length;
  const sortedBounds = [...zones].sort((a, b) => a.depth - b.depth);
  if (n < 4 || m < 2 || sortedBounds.length === 0) return null;

  const zoneLabels = Array.from({ length: sortedBounds.length + 1 }, (_, i) => `Zone ${i + 1}`);
  const sampleGroups = sortedSamples.map((s) => {
    let zIdx = 0;
    for (const b of sortedBounds) {
      if (s.depth > b.depth) zIdx++;
    }
    return zIdx;
  });

  // Require at least 2 occupied groups
  const occupied = new Set(sampleGroups);
  if (occupied.size < 2) return null;

  const D = brayCurtisMatrix(mat);
  const kGroups = occupied.size;

  const computePermanova = (groups: number[]) => {
    let ssTotal = 0;
    let ssWithin = 0;
    const counts = new Map<number, number>();
    for (const g of groups) counts.set(g, (counts.get(g) ?? 0) + 1);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const d2 = D[i][j] * D[i][j];
        ssTotal += d2;
        if (groups[i] === groups[j]) {
          ssWithin += d2 / (counts.get(groups[i]) ?? 1);
        }
      }
    }
    ssTotal /= n;
    const ssBetween = Math.max(0, ssTotal - ssWithin);
    const r2 = ssTotal > 1e-12 ? ssBetween / ssTotal : 0;
    const df1 = Math.max(1, kGroups - 1);
    const df2 = Math.max(1, n - kGroups);
    const F = ssWithin > 1e-12 ? (ssBetween / df1) / (ssWithin / df2) : 0;
    return { F, r2 };
  };

  // Precompute rank-ordered pairs for ANOSIM
  const pairDists: { i: number; j: number; d: number }[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) pairDists.push({ i, j, d: D[i][j] });
  }
  pairDists.sort((a, b) => a.d - b.d);
  const ranks: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  let idxP = 0;
  while (idxP < pairDists.length) {
    let endP = idxP;
    while (endP + 1 < pairDists.length && pairDists[endP + 1].d === pairDists[idxP].d) endP++;
    const avgRank = (idxP + endP) / 2 + 1;
    for (let k = idxP; k <= endP; k++) {
      const { i, j } = pairDists[k];
      ranks[i][j] = avgRank;
      ranks[j][i] = avgRank;
    }
    idxP = endP + 1;
  }
  const M = (n * (n - 1)) / 2;
  const computeAnosim = (groups: number[]) => {
    let sumW = 0;
    let cntW = 0;
    let sumB = 0;
    let cntB = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (groups[i] === groups[j]) {
          sumW += ranks[i][j];
          cntW++;
        } else {
          sumB += ranks[i][j];
          cntB++;
        }
      }
    }
    if (cntW === 0 || cntB === 0) return 0;
    return (sumB / cntB - sumW / cntW) / (M / 2);
  };

  const obsPerm = computePermanova(sampleGroups);
  const obsAnosim = computeAnosim(sampleGroups);

  // Deterministic permutation test (Fisher-Yates with LCG seed)
  let seed = 4242;
  const rand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let permGE = 1;
  let anosimGE = 1;
  const shuffled = [...sampleGroups];
  for (let p = 0; p < permutations; p++) {
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    if (computePermanova(shuffled).F >= obsPerm.F) permGE++;
    if (computeAnosim(shuffled) >= obsAnosim) anosimGE++;
  }

  // IndVal & SIMPER % contribution across between-zone pairs
  const groupIndices = Array.from(occupied).sort((a, b) => a - b);
  const computeIndValForTaxon = (tIdx: number, groups: number[]) => {
    const groupMeans: Record<number, number> = {};
    const groupFid: Record<number, number> = {};
    let sumGroupMeans = 0;
    for (const g of groupIndices) {
      const mem = groups.map((gv, i) => (gv === g ? i : -1)).filter((i) => i >= 0);
      const mean = mem.reduce((a, i) => a + mat[i][tIdx], 0) / Math.max(1, mem.length);
      const pres = mem.filter((i) => mat[i][tIdx] > 1e-6).length / Math.max(1, mem.length);
      groupMeans[g] = mean;
      groupFid[g] = pres;
      sumGroupMeans += mean;
    }
    let bestG = groupIndices[0];
    let bestIndVal = -1;
    let bestSpec = 0;
    let bestFid = 0;
    for (const g of groupIndices) {
      const spec = sumGroupMeans > 1e-12 ? groupMeans[g] / sumGroupMeans : 0;
      const fid = groupFid[g];
      const iv = spec * fid * 100;
      if (iv > bestIndVal) {
        bestIndVal = iv;
        bestG = g;
        bestSpec = spec;
        bestFid = fid;
      }
    }
    return { bestG, indVal: bestIndVal, spec: bestSpec, fid: bestFid };
  };

  // Between-zone SIMPER contributions
  const simperSum = new Array(m).fill(0);
  let betweenPairCount = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (sampleGroups[i] === sampleGroups[j]) continue;
      betweenPairCount++;
      let denom = 0;
      for (let k = 0; k < m; k++) denom += mat[i][k] + mat[j][k];
      if (denom > 1e-12) {
        for (let k = 0; k < m; k++) {
          simperSum[k] += Math.abs(mat[i][k] - mat[j][k]) / denom;
        }
      }
    }
  }
  const totalSimper = Math.max(1e-9, simperSum.reduce((a, b) => a + b, 0));

  const indicatorTaxa: IndicatorTaxonRow[] = activeTaxa
    .map((t, k) => {
      const obs = computeIndValForTaxon(k, sampleGroups);
      let ge = 1;
      const permG = [...sampleGroups];
      for (let p = 0; p < 99; p++) {
        for (let i = permG.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [permG[i], permG[j]] = [permG[j], permG[i]];
        }
        if (computeIndValForTaxon(k, permG).indVal >= obs.indVal) ge++;
      }
      return {
        taxonId: t.id,
        name: t.name,
        group: t.group,
        bestZone: zoneLabels[obs.bestG] ?? `Zone ${obs.bestG + 1}`,
        indVal: obs.indVal,
        specificity: obs.spec,
        fidelity: obs.fid,
        pValue: ge / 100,
        simperPct: betweenPairCount > 0 ? (simperSum[k] / totalSimper) * 100 : 0,
      };
    })
    .sort((a, b) => b.indVal - a.indVal);

  return {
    zoneLabels,
    nSamples: n,
    permanovaF: obsPerm.F,
    permanovaR2: obsPerm.r2,
    permanovaP: permGE / (permutations + 1),
    anosimR: obsAnosim,
    anosimP: anosimGE / (permutations + 1),
    permutations,
    indicatorTaxa,
  };
}

/**
 * Baselga (2010) Temporal Beta-Diversity Partitioning (Jaccard Total = Replacement + Nestedness)
 * ordered chronologically from core base (oldest) to surface (youngest).
 */
export function computeTemporalBetaDiversity(
  samples: CoreSample[],
  taxa: TaxonMeta[]
): BetaTurnoverRow[] {
  const bioTaxa = taxa.filter((t) => t.group !== 'Geochemistry');
  const activeTaxa = bioTaxa.length >= 2 ? bioTaxa : taxa;
  if (samples.length < 2 || activeTaxa.length === 0) return [];

  // Oldest (deepest) -> youngest (shallowest)
  const chron = [...samples].sort((a, b) => b.depth - a.depth);
  const presMat = chron.map((s) =>
    activeTaxa.map((t) => {
      const v = s.counts[t.id];
      return v !== null && v !== undefined && Number.isFinite(v) && v > 0;
    })
  );

  const jaccardParts = (pA: boolean[], pB: boolean[]) => {
    let a = 0;
    let b = 0;
    let c = 0;
    for (let k = 0; k < activeTaxa.length; k++) {
      if (pA[k] && pB[k]) a++;
      else if (pA[k] && !pB[k]) b++;
      else if (!pA[k] && pB[k]) c++;
    }
    const denom = a + b + c;
    if (denom === 0) return { total: 0, repl: 0, nest: 0 };
    const total = (b + c) / denom;
    const repl = (2 * Math.min(b, c)) / denom;
    const nest = Math.max(0, total - repl);
    return { total, repl, nest };
  };

  const basal = presMat[0];
  return chron.map((s, idx) => {
    const seq = idx === 0 ? { total: 0, repl: 0, nest: 0 } : jaccardParts(presMat[idx - 1], presMat[idx]);
    const cum = idx === 0 ? { total: 0, repl: 0, nest: 0 } : jaccardParts(basal, presMat[idx]);
    return {
      depth: s.depth,
      age: s.age,
      seqTotal: seq.total,
      seqReplacement: seq.repl,
      seqNestedness: seq.nest,
      cumTotal: cum.total,
      cumReplacement: cum.repl,
      cumNestedness: cum.nest,
    };
  });
}
