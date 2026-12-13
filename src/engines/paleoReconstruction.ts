import {
  CoreDataset,
  SavedReconstruction,
  SeaLevelDatumConfig,
  TransferFossilPrediction,
  TransferResult,
} from '../types/paleo';
import { computeDiversityAndRoC, computeSampleSums } from './paleoMath';
import { runOrdination } from './ordinationZonation';

export const DEFAULT_SEA_LEVEL_DATUM: SeaLevelDatumConfig = {
  coreSurfaceElevM: 2.35,
  mtlM: 0.0,
  mhhwM: 2.4,
  mllwM: -2.4,
  surveyErrM: 0.05,
  compactionFactor: 1.0,
  compactionErrM: 0.03,
  trainingUnit: 'swli',
};

export interface SeaLevelIndexPoint {
  sampleId: string;
  depthCm: number;
  ageCalBP: number | null;
  swliOrRaw: number;
  swliErr: number;
  sampleAltM: number;
  pmeM: number;
  pmeErrM: number;
  rslM: number;
  rslErr1SigmaM: number;
  rslErr2SigmaM: number;
  rateMmYr: number | null;
  indicativeZone: string;
  minDC?: number;
  analogueQuality: 'Good' | 'Fair' | 'Poor';
}

export interface SeaLevelReconstructionOutput {
  slips: SeaLevelIndexPoint[];
  meanRateMmYr: number | null;
  recentRateMmYr: number | null;
  netRslChangeM: number;
  minRslM: number;
  maxRslM: number;
  goodAnaloguePct: number;
  tidalRangeM: number;
}

function classifyMarshZone(swli: number): string {
  if (swli >= 210) return 'Supratidal / Upland Edge';
  if (swli >= 180) return 'High Salt Marsh';
  if (swli >= 145) return 'Middle Salt Marsh';
  if (swli >= 110) return 'Low Marsh / Pioneer';
  return 'Tidal Flat / Subtidal';
}

/**
 * Converts Transfer Function predictions (SWLI or direct elevation m MSL) into
 * Paleo-Marsh Elevation (PME) and Relative Sea Level (RSL) with propagated HOLSEA-style errors.
 *
 * Formulas follow Horton & Edwards (2006), Shennan & Horton (2002), Kemp et al. (2009/2013):
 *   PME = ((SWLI - 100) / 100) * (MHHW - MTL) + MTL
 *   RSL = CoreSurfaceElevM - (Depth_cm / 100) * compactionFactor - PME
 *   sigma_RSL = sqrt(sigma_PME^2 + sigma_survey^2 + (Depth_m * compactionErrM)^2)
 */
export function computeSeaLevelReconstruction(params: {
  predictions: TransferFossilPrediction[];
  datum: SeaLevelDatumConfig;
}): SeaLevelReconstructionOutput {
  const { predictions, datum } = params;
  const sorted = [...predictions].sort((a, b) => a.depth - b.depth);
  const tidalHalfRange = Math.max(0.1, datum.mhhwM - datum.mtlM);
  const tidalRangeM = Math.max(0.2, datum.mhhwM - datum.mllwM);

  const rawSlips: SeaLevelIndexPoint[] = sorted.map((fp) => {
    const depthM = fp.depth / 100;
    const sampleAltM = datum.coreSurfaceElevM - depthM * datum.compactionFactor;

    let pmeM: number;
    let pmeErrM: number;
    let swliEquiv: number;

    if (datum.trainingUnit === 'swli') {
      pmeM = ((fp.predicted - 100) / 100) * tidalHalfRange + datum.mtlM;
      pmeErrM = (fp.error / 100) * tidalHalfRange;
      swliEquiv = fp.predicted;
    } else {
      pmeM = fp.predicted;
      pmeErrM = fp.error;
      swliEquiv = ((fp.predicted - datum.mtlM) / tidalHalfRange) * 100 + 100;
    }

    const rslM = sampleAltM - pmeM;
    const compErr = Math.max(0, depthM * datum.compactionErrM);
    const rslErr1SigmaM = Math.sqrt(
      pmeErrM * pmeErrM + datum.surveyErrM * datum.surveyErrM + compErr * compErr
    );

    return {
      sampleId: fp.sampleId,
      depthCm: fp.depth,
      ageCalBP: fp.age,
      swliOrRaw: fp.predicted,
      swliErr: fp.error,
      sampleAltM,
      pmeM,
      pmeErrM,
      rslM,
      rslErr1SigmaM,
      rslErr2SigmaM: rslErr1SigmaM * 1.96,
      rateMmYr: null,
      indicativeZone: classifyMarshZone(swliEquiv),
      minDC: fp.minDC,
      analogueQuality: fp.analogueQuality ?? 'Fair',
    };
  });

  // Compute instantaneous RSL rates (mm/yr) using age differences (older -> younger = positive rise)
  for (let i = 0; i < rawSlips.length - 1; i++) {
    const upper = rawSlips[i]; // shallower / younger
    const lower = rawSlips[i + 1]; // deeper / older
    if (upper.ageCalBP !== null && lower.ageCalBP !== null) {
      const dt = lower.ageCalBP - upper.ageCalBP; // years elapsed from older to younger
      if (dt > 5) {
        upper.rateMmYr = ((upper.rslM - lower.rslM) * 1000) / dt;
      }
    }
  }

  const aged = rawSlips.filter((s) => s.ageCalBP !== null);
  let meanRateMmYr: number | null = null;
  let recentRateMmYr: number | null = null;
  if (aged.length >= 2) {
    const youngest = aged[0];
    const oldest = aged[aged.length - 1];
    const totalDt = (oldest.ageCalBP ?? 0) - (youngest.ageCalBP ?? 0);
    if (totalDt > 10) {
      meanRateMmYr = ((youngest.rslM - oldest.rslM) * 1000) / totalDt;
    }
    const recentSubset = aged.slice(0, Math.min(4, aged.length));
    const rYoung = recentSubset[0];
    const rOld = recentSubset[recentSubset.length - 1];
    const rDt = (rOld.ageCalBP ?? 0) - (rYoung.ageCalBP ?? 0);
    if (rDt > 10) {
      recentRateMmYr = ((rYoung.rslM - rOld.rslM) * 1000) / rDt;
    }
  }

  const rslVals = rawSlips.map((s) => s.rslM);
  const minRslM = rslVals.length ? Math.min(...rslVals) : 0;
  const maxRslM = rslVals.length ? Math.max(...rslVals) : 0;
  const netRslChangeM =
    rawSlips.length >= 2 ? rawSlips[0].rslM - rawSlips[rawSlips.length - 1].rslM : 0;
  const goodCount = rawSlips.filter((s) => s.analogueQuality === 'Good').length;
  const goodAnaloguePct = rawSlips.length ? (goodCount / rawSlips.length) * 100 : 0;

  return {
    slips: rawSlips,
    meanRateMmYr,
    recentRateMmYr,
    netRslChangeM,
    minRslM,
    maxRslM,
    goodAnaloguePct,
    tidalRangeM,
  };
}

export function buildSeaLevelSavedReconstructions(params: {
  transferResult: TransferResult;
  rslOutput: SeaLevelReconstructionOutput;
  datum: SeaLevelDatumConfig;
}): { rslRec: SavedReconstruction; pmeRec: SavedReconstruction } {
  const { transferResult, rslOutput, datum } = params;
  const methodLabel =
    transferResult.method === 'WAPLS' || transferResult.method === 'PLS'
      ? `${transferResult.method} C${transferResult.components}`
      : transferResult.method;
  const tidalHalfRange = Math.max(0.1, datum.mhhwM - datum.mtlM);
  const pmeRmsep =
    datum.trainingUnit === 'swli'
      ? (transferResult.cvRMSEP / 100) * tidalHalfRange
      : transferResult.cvRMSEP;
  const rslRmsep = Math.sqrt(pmeRmsep * pmeRmsep + datum.surveyErrM * datum.surveyErrM);

  const stamp = Date.now();
  const rslRec: SavedReconstruction = {
    id: `rec_rsl_${stamp}`,
    label: 'Relative Sea Level',
    envVar: 'RSL',
    unit: 'm MSL',
    method: `${methodLabel} SLIP`,
    rmsep: rslRmsep,
    r2: transferResult.cvR2,
    p5Threshold: transferResult.p5Threshold,
    p10Threshold: transferResult.p10Threshold,
    kind: 'rsl',
    showOnDiagram: true,
    values: rslOutput.slips.map((s) => ({
      depth: s.depthCm,
      predicted: Number(s.rslM.toFixed(3)),
      error: Number(s.rslErr1SigmaM.toFixed(3)),
      minDC: s.minDC,
    })),
  };

  const pmeRec: SavedReconstruction = {
    id: `rec_pme_${stamp + 1}`,
    label: 'Paleo-Marsh Elev',
    envVar: 'PME',
    unit: 'm MSL',
    method: methodLabel,
    rmsep: pmeRmsep,
    r2: transferResult.cvR2,
    p5Threshold: transferResult.p5Threshold,
    p10Threshold: transferResult.p10Threshold,
    kind: 'pme',
    showOnDiagram: true,
    values: rslOutput.slips.map((s) => ({
      depth: s.depthCm,
      predicted: Number(s.pmeM.toFixed(3)),
      error: Number(s.pmeErrM.toFixed(3)),
      minDC: s.minDC,
    })),
  };

  return { rslRec, pmeRec };
}

export interface GuildSampleRow {
  depth: number;
  age: number | null;
  guilds: Record<string, number>;
  shannonH: number;
  dominantTaxon: string;
}

export interface ZoneEnvironmentSummary {
  zoneLabel: string;
  topDepth: number;
  bottomDepth: number;
  ageRange: string;
  nSamples: number;
  dominantTaxa: string[];
  meanShannonH: number;
  envMeans: { label: string; unit: string; mean: number }[];
  interpretation: string;
}

export interface PaleoEnvironmentSynthesis {
  dcaAxis1SD: number;
  recommendedModelFamily: 'unimodal' | 'linear';
  guildNames: string[];
  guildColors: Record<string, string>;
  sampleGuilds: GuildSampleRow[];
  zoneSummaries: ZoneEnvironmentSummary[];
}

const FORAM_HIGH_MARSH_RE = /jadammina|trochammina|tiphotrocha|arenoparrella|balticammina|haplophragmoides|pseudothurammina/i;
const FORAM_LOW_MARSH_RE = /miliammina|ammotium|ammobaculites|reophax/i;
const FORAM_CALCAREOUS_RE = /ammonia|elphidium|haynesina|quiqueloculina|cibicides|bulimina|cassidulina/i;

export function computePaleoEnvironmentSynthesis(
  core: CoreDataset,
  reconstructions: SavedReconstruction[]
): PaleoEnvironmentSynthesis {
  const sorted = [...core.samples].sort((a, b) => a.depth - b.depth);
  const dca = runOrdination(sorted, core.taxa, 'DCA', 'none');
  const dcaAxis1SD = dca.gradientLengthsSD?.[0] ?? 0;
  const recommendedModelFamily: 'unimodal' | 'linear' = dcaAxis1SD >= 3.0 ? 'unimodal' : 'linear';

  const diversityRows = computeDiversityAndRoC(sorted, core.taxa);
  const divById = new Map(diversityRows.map((r) => [r.sampleId, r]));
  const sums = computeSampleSums(sorted, core.taxa);

  // Determine ecological guilds adapted to proxyType
  let guildNames: string[] = [];
  let guildColors: Record<string, string> = {};
  const bioTaxa = core.taxa.filter((t) => t.group !== 'Geochemistry');
  const activeTaxa = bioTaxa.length > 0 ? bioTaxa : core.taxa;

  const classifyTaxonGuild = (name: string, group: string): string => {
    if (core.proxyType === 'foraminifera') {
      if (FORAM_HIGH_MARSH_RE.test(name)) return 'High / Mid Marsh (Agglutinated)';
      if (FORAM_LOW_MARSH_RE.test(name)) return 'Low Marsh / Brackish';
      if (FORAM_CALCAREOUS_RE.test(name)) return 'Tidal Flat / Marine Calcareous';
      return 'Other Foraminifera';
    }
    if (core.proxyType === 'pollen') {
      if (group === 'Trees') return 'Arboreal Forest (Trees)';
      if (group === 'Shrubs') return 'Shrub / Heath';
      if (group === 'Herbs') return 'Open Ground (Herbs)';
      return 'Aquatics & Spores';
    }
    return group;
  };

  const guildColorPalette: Record<string, string> = {
    'High / Mid Marsh (Agglutinated)': '#0f766e',
    'Low Marsh / Brackish': '#d97706',
    'Tidal Flat / Marine Calcareous': '#0284c7',
    'Other Foraminifera': '#64748b',
    'Arboreal Forest (Trees)': '#15803d',
    'Shrub / Heath': '#0d9488',
    'Open Ground (Herbs)': '#d97706',
    'Aquatics & Spores': '#0284c7',
    Diatoms: '#0369a1',
    Chironomids: '#7c3aed',
    Geochemistry: '#475569',
    Charcoal: '#991b1b',
    Other: '#64748b',
  };

  const foundGuilds = new Set<string>();
  for (const t of activeTaxa) {
    const g = classifyTaxonGuild(t.name, t.group);
    foundGuilds.add(g);
    if (!guildColorPalette[g]) {
      guildColorPalette[g] = t.color || '#64748b';
    }
  }
  guildNames = Array.from(foundGuilds);
  guildColors = guildColorPalette;

  const sampleGuilds: GuildSampleRow[] = sorted.map((s) => {
    const guilds: Record<string, number> = {};
    for (const g of guildNames) guilds[g] = 0;

    let total = 0;
    let bestTaxon = '—';
    let bestCount = -1;
    for (const t of activeTaxa) {
      const v = Math.max(0, Number(s.counts[t.id] ?? 0));
      total += v;
      if (v > bestCount) {
        bestCount = v;
        bestTaxon = t.name;
      }
      const g = classifyTaxonGuild(t.name, t.group);
      guilds[g] = (guilds[g] ?? 0) + v;
    }
    const denom = total > 0 ? total : Math.max(1, sums[s.id] ?? 1);
    for (const g of guildNames) {
      guilds[g] = Number(((guilds[g] / denom) * 100).toFixed(1));
    }

    return {
      depth: s.depth,
      age: s.age,
      guilds,
      shannonH: divById.get(s.id)?.shannonH ?? 0,
      dominantTaxon: bestTaxon,
    };
  });

  // Stratigraphic zone synthesis
  const zoneCuts = [...core.zones]
    .map((z) => z.depth)
    .filter((d) => Number.isFinite(d))
    .sort((a, b) => a - b);

  const minDepth = sorted[0]?.depth ?? 0;
  const maxDepth = sorted[sorted.length - 1]?.depth ?? 0;
  const intervals: { top: number; bottom: number; label: string }[] = [];
  let prevD = minDepth - 0.001;
  zoneCuts.forEach((cut, idx) => {
    intervals.push({ top: prevD, bottom: cut, label: `Zone ${zoneCuts.length + 1 - idx} (0–${cut} cm)` });
    prevD = cut;
  });
  intervals.push({
    top: prevD,
    bottom: maxDepth + 0.001,
    label: zoneCuts.length > 0 ? `Basal Zone (>${prevD.toFixed(0)} cm)` : 'Full Core Profile',
  });

  const zoneSummaries: ZoneEnvironmentSummary[] = intervals
    .map((iv, idx) => {
      const inSamples = sorted.filter((s) => s.depth >= iv.top && s.depth <= iv.bottom);
      if (inSamples.length === 0) return null;
      const inGuildRows = sampleGuilds.filter((g) => g.depth >= iv.top && g.depth <= iv.bottom);

      const taxonTotals = new Map<string, number>();
      for (const s of inSamples) {
        for (const t of activeTaxa) {
          taxonTotals.set(t.name, (taxonTotals.get(t.name) ?? 0) + Math.max(0, Number(s.counts[t.id] ?? 0)));
        }
      }
      const dominantTaxa = Array.from(taxonTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([n]) => n);

      const meanShannonH =
        inGuildRows.reduce((acc, r) => acc + r.shannonH, 0) / Math.max(1, inGuildRows.length);

      const envMeans = reconstructions
        .map((rec) => {
          const vals = rec.values.filter((v) => v.depth >= iv.top && v.depth <= iv.bottom);
          if (vals.length === 0) return null;
          const m = vals.reduce((a, b) => a + b.predicted, 0) / vals.length;
          return { label: rec.label, unit: rec.unit, mean: m };
        })
        .filter((x): x is { label: string; unit: string; mean: number } => x !== null);

      const ages = inSamples.map((s) => s.age).filter((a): a is number => a !== null);
      const ageRange =
        ages.length > 0
          ? `${Math.round(Math.min(...ages))}–${Math.round(Math.max(...ages))} cal BP`
          : 'Undated';

      // Build plain-English paleoscience interpretation
      const guildAvgs = guildNames.map((g) => ({
        g,
        pct: inGuildRows.reduce((a, r) => a + (r.guilds[g] ?? 0), 0) / Math.max(1, inGuildRows.length),
      }));
      guildAvgs.sort((a, b) => b.pct - a.pct);
      const topGuild = guildAvgs[0];
      const envDesc = envMeans
        .map((e) => `${e.label}: ${e.mean.toFixed(2)} ${e.unit}`)
        .join(' · ');

      const interpretation = `${topGuild ? `${topGuild.g} (${topGuild.pct.toFixed(0)}%)` : 'Mixed assemblage'} dominated by ${dominantTaxa.slice(0, 2).join(' & ')}${envDesc ? ` — Mean ${envDesc}` : ''}.`;

      return {
        zoneLabel:
          core.zones[idx]?.label
            ? `Above ${core.zones[idx].label}`
            : zoneCuts.length === 0
            ? 'Complete Core'
            : `Zone ${intervals.length - idx}`,
        topDepth: Math.min(...inSamples.map((s) => s.depth)),
        bottomDepth: Math.max(...inSamples.map((s) => s.depth)),
        ageRange,
        nSamples: inSamples.length,
        dominantTaxa,
        meanShannonH,
        envMeans,
        interpretation,
      };
    })
    .filter((z): z is ZoneEnvironmentSummary => z !== null);

  return {
    dcaAxis1SD,
    recommendedModelFamily,
    guildNames,
    guildColors,
    sampleGuilds,
    zoneSummaries,
  };
}

export type GeochemModelId =
  | 'd18o_epstein'
  | 'd18o_kim_oneil'
  | 'd18o_bemis'
  | 'mgca_anand'
  | 'uk37_muller'
  | 'tex86_kim'
  | 'linear_custom';

export interface GeochemModelMeta {
  id: GeochemModelId;
  label: string;
  citation: string;
  equationText: string;
  defaultUnit: string;
  defaultRmse: number;
  defaultMeasErr: number;
  defaultWaterD18O: number;
  defaultExpA: number;
  defaultExpB: number;
  description: string;
}

export const GEOCHEM_MODELS: GeochemModelMeta[] = [
  {
    id: 'd18o_epstein',
    label: 'δ18O Carbonate SST (Epstein / Shackleton)',
    citation: 'Epstein et al. (1953); Shackleton (1974)',
    equationText: 'T = 16.9 − 4.38(δc − δw) + 0.10(δc − δw)²',
    defaultUnit: '°C',
    defaultRmse: 0.8,
    defaultMeasErr: 0.08,
    defaultWaterD18O: 0.0,
    defaultExpA: 0.09,
    defaultExpB: 0.38,
    description: 'Classic marine biogenic calcite/foraminifera paleotemperature equation (δc in ‰ VPDB, δw in ‰ VSMOW).',
  },
  {
    id: 'd18o_kim_oneil',
    label: 'δ18O Lacustrine / Inorganic Calcite (Kim & O’Neil)',
    citation: "Kim & O'Neil (1997) Geochim. Cosmochim. Acta",
    equationText: '1000 ln α = 18.03(10³/T_K) − 32.42',
    defaultUnit: '°C',
    defaultRmse: 1.0,
    defaultMeasErr: 0.1,
    defaultWaterD18O: -7.5,
    defaultExpA: 0.09,
    defaultExpB: 0.38,
    description: 'Equilibrium inorganic/lacustrine calcite thermometer; set δw to lake water δ18O VSMOW (typically -6 to -10‰).',
  },
  {
    id: 'd18o_bemis',
    label: 'δ18O Planktic Foraminifera (Bemis et al.)',
    citation: 'Bemis et al. (1998) Paleoceanography',
    equationText: 'T = 16.5 − 4.80(δc − δw)',
    defaultUnit: '°C',
    defaultRmse: 0.9,
    defaultMeasErr: 0.08,
    defaultWaterD18O: 0.0,
    defaultExpA: 0.09,
    defaultExpB: 0.38,
    description: 'Linearized paleotemperature equation calibrated on Globigerina bulloides / Orbulina universa.',
  },
  {
    id: 'mgca_anand',
    label: 'Mg/Ca Foraminiferal Paleothermometer (Anand / Elderfield)',
    citation: 'Anand et al. (2003); Elderfield & Ganssen (2000)',
    equationText: 'Mg/Ca (mmol/mol) = B · exp(A · T)',
    defaultUnit: '°C',
    defaultRmse: 1.1,
    defaultMeasErr: 0.12,
    defaultWaterD18O: 0.0,
    defaultExpA: 0.09,
    defaultExpB: 0.38,
    description: 'Multi-species planktic default A=0.090, B=0.38 (or Cibicidoides benthic A=0.109, B=0.867).',
  },
  {
    id: 'uk37_muller',
    label: "U^K'_37 Alkenone SST (Müller et al.)",
    citation: 'Müller et al. (1998) Geochim. Cosmochim. Acta',
    equationText: "SST = (U^K'_37 − 0.044) / 0.033",
    defaultUnit: '°C',
    defaultRmse: 1.5,
    defaultMeasErr: 0.02,
    defaultWaterD18O: 0.0,
    defaultExpA: 0.09,
    defaultExpB: 0.38,
    description: 'Global core-top haptophyte alkenone unsaturation index (valid ~0–29 °C).',
  },
  {
    id: 'tex86_kim',
    label: 'TEX86^H GDGT Marine SST (Kim et al.)',
    citation: 'Kim et al. (2010) Geochim. Cosmochim. Acta',
    equationText: 'SST = 68.4 · log10(TEX86) + 38.6',
    defaultUnit: '°C',
    defaultRmse: 2.5,
    defaultMeasErr: 0.02,
    defaultWaterD18O: 0.0,
    defaultExpA: 0.09,
    defaultExpB: 0.38,
    description: 'Thaumarchaeotal membrane lipid paleothermometer calibrated for subtropical/tropical & temperate oceans (5–30 °C).',
  },
  {
    id: 'linear_custom',
    label: 'Custom Linear Calibration (Y = m·X + c)',
    citation: 'User Empirical Linear Regression',
    equationText: 'Y = slope · X + intercept',
    defaultUnit: 'units',
    defaultRmse: 0.5,
    defaultMeasErr: 0.05,
    defaultWaterD18O: 0.0,
    defaultExpA: 0.09,
    defaultExpB: 0.38,
    description: 'Calibrate any geochemical ratio (XRF Ti/Ca, BSi, TOC, δ13C) into runoff, productivity, or temperature.',
  },
];

export interface GeochemPoint {
  sampleId: string;
  depth: number;
  age: number | null;
  rawValue: number;
  predicted: number;
  error: number;
}

export function computeGeochemPaleocalibration(params: {
  core: CoreDataset;
  taxonId: string;
  modelId: GeochemModelId;
  waterD18O?: number;
  expA?: number;
  expB?: number;
  slope?: number;
  intercept?: number;
  measError?: number;
  calRmse?: number;
}): {
  points: GeochemPoint[];
  minPred: number;
  maxPred: number;
  meanPred: number;
  unit: string;
} {
  const {
    core,
    taxonId,
    modelId,
    waterD18O = 0,
    expA = 0.09,
    expB = 0.38,
    slope = 1,
    intercept = 0,
    measError = 0.08,
    calRmse = 1.0,
  } = params;

  const sorted = [...core.samples].sort((a, b) => a.depth - b.depth);
  const points: GeochemPoint[] = [];

  for (const s of sorted) {
    const raw = s.counts[taxonId];
    if (raw === null || raw === undefined || !Number.isFinite(raw)) continue;

    let pred = 0;
    let dTdX = 1;

    if (modelId === 'd18o_epstein') {
      const diff = raw - waterD18O;
      pred = 16.9 - 4.38 * diff + 0.1 * diff * diff;
      dTdX = Math.abs(-4.38 + 0.2 * diff);
    } else if (modelId === 'd18o_kim_oneil') {
      // Convert δc (VPDB) to VSMOW: δc_VSMOW = 1.03091 * δc_VPDB + 30.91
      const dcVsmow = 1.03091 * raw + 30.91;
      const alpha = Math.max(1.001, (1000 + dcVsmow) / (1000 + waterD18O));
      const ln1000 = 1000 * Math.log(alpha);
      const tempK = 18030 / Math.max(10, ln1000 + 32.42);
      pred = tempK - 273.15;
      dTdX = 4.5;
    } else if (modelId === 'd18o_bemis') {
      pred = 16.5 - 4.8 * (raw - waterD18O);
      dTdX = 4.8;
    } else if (modelId === 'mgca_anand') {
      const safeRaw = Math.max(0.05, raw);
      const safeA = Math.max(0.01, expA);
      const safeB = Math.max(0.01, expB);
      pred = Math.log(safeRaw / safeB) / safeA;
      dTdX = 1 / (safeA * safeRaw);
    } else if (modelId === 'uk37_muller') {
      pred = (raw - 0.044) / 0.033;
      dTdX = 1 / 0.033;
    } else if (modelId === 'tex86_kim') {
      const safeTex = Math.max(0.05, raw);
      pred = 68.4 * Math.log10(safeTex) + 38.6;
      dTdX = 68.4 / (safeTex * Math.LN10);
    } else {
      pred = slope * raw + intercept;
      dTdX = Math.abs(slope);
    }

    const err = Math.sqrt(calRmse * calRmse + Math.pow(dTdX * measError, 2));
    points.push({
      sampleId: s.id,
      depth: s.depth,
      age: s.age,
      rawValue: raw,
      predicted: pred,
      error: err,
    });
  }

  const preds = points.map((p) => p.predicted);
  const minPred = preds.length ? Math.min(...preds) : 0;
  const maxPred = preds.length ? Math.max(...preds) : 1;
  const meanPred = preds.length ? preds.reduce((a, b) => a + b, 0) / preds.length : 0;

  return {
    points,
    minPred,
    maxPred,
    meanPred,
    unit: modelId === 'linear_custom' ? 'units' : '°C',
  };
}

export type BiomeCode = 'TUND' | 'CLDE' | 'TAIG' | 'COCO' | 'COMX' | 'TEMF' | 'STEP' | 'XERO';

export const BIOME_CATALOG: { code: BiomeCode; name: string; color: string }[] = [
  { code: 'TUND', name: 'Tundra', color: '#0ea5e9' },
  { code: 'CLDE', name: 'Cold Deciduous Forest', color: '#0d9488' },
  { code: 'TAIG', name: 'Taiga / Boreal Forest', color: '#14532d' },
  { code: 'COCO', name: 'Cool Conifer Forest', color: '#15803d' },
  { code: 'COMX', name: 'Cool Mixed Forest', color: '#16a34a' },
  { code: 'TEMF', name: 'Temperate Deciduous', color: '#65a30d' },
  { code: 'STEP', name: 'Steppe / Grassland', color: '#d97706' },
  { code: 'XERO', name: 'Heath / Shrubland', color: '#9333ea' },
];

const TAXON_BIOME_RULES: { pattern: RegExp; biomes: BiomeCode[] }[] = [
  { pattern: /salix|dryas|saxifraga|empetrum|betula nana/i, biomes: ['TUND', 'XERO'] },
  { pattern: /betula/i, biomes: ['TUND', 'CLDE', 'TAIG', 'COMX'] },
  { pattern: /picea|larix/i, biomes: ['TAIG', 'COCO', 'COMX'] },
  { pattern: /pinus/i, biomes: ['TAIG', 'COCO', 'COMX', 'TEMF'] },
  { pattern: /abies/i, biomes: ['COCO', 'COMX'] },
  { pattern: /quercus|ulmus|tilia|fraxinus|carpinus|fagus|castanea/i, biomes: ['TEMF', 'COMX'] },
  { pattern: /alnus|corylus/i, biomes: ['CLDE', 'COMX', 'TEMF'] },
  { pattern: /calluna|erica|ericaceae|vaccinium/i, biomes: ['XERO', 'TUND', 'COCO'] },
  { pattern: /juniperus/i, biomes: ['XERO', 'STEP', 'COCO'] },
  { pattern: /poaceae|gramineae|plantago|rumex/i, biomes: ['STEP', 'TUND', 'XERO'] },
  { pattern: /cyperaceae/i, biomes: ['TUND', 'STEP'] },
  { pattern: /artemisia|chenopodiaceae|amaranthaceae|ephedra/i, biomes: ['STEP', 'XERO', 'TUND'] },
];

export interface BiomeSampleScore {
  sampleId: string;
  depth: number;
  age: number | null;
  scores: Record<BiomeCode, number>;
  dominantBiome: BiomeCode;
  dominantBiomeName: string;
  arborealIndexPct: number;
}

/**
 * Prentice et al. (1996) / Peyron et al. (1998) Pollen Biomization:
 * Computes Plant Functional Type -> Biome affinity scores using square-root transformed
 * abundances above the universal 0.5% threshold.
 */
export function computePollenBiomization(core: CoreDataset): {
  samples: BiomeSampleScore[];
  matchedTaxaCount: number;
  dominantSummary: { biome: BiomeCode; name: string; count: number; pct: number }[];
} {
  const sorted = [...core.samples].sort((a, b) => a.depth - b.depth);
  const bioTaxa = core.taxa.filter((t) => t.includeInSum && t.group !== 'Geochemistry');
  const activeTaxa = bioTaxa.length > 0 ? bioTaxa : core.taxa;
  const sums = computeSampleSums(sorted, core.taxa);

  const matchedIds = new Set<string>();
  const sampleScores: BiomeSampleScore[] = sorted.map((s) => {
    const scores: Record<BiomeCode, number> = {
      TUND: 0,
      CLDE: 0,
      TAIG: 0,
      COCO: 0,
      COMX: 0,
      TEMF: 0,
      STEP: 0,
      XERO: 0,
    };

    const denom = Math.max(1e-6, sums[s.id] ?? 0);
    for (const t of activeTaxa) {
      const val = Math.max(0, Number(s.counts[t.id] ?? 0));
      const pct = denom > 0 ? (val / denom) * 100 : 0;
      if (pct <= 0.5) continue;
      const weight = Math.sqrt(pct - 0.5);
      const rule = TAXON_BIOME_RULES.find((r) => r.pattern.test(t.name));
      if (rule) {
        matchedIds.add(t.id);
        for (const b of rule.biomes) {
          scores[b] += weight;
        }
      }
    }

    let dominantBiome: BiomeCode = 'TEMF';
    let bestScore = -1;
    for (const b of BIOME_CATALOG) {
      if (scores[b.code] > bestScore) {
        bestScore = scores[b.code];
        dominantBiome = b.code;
      }
    }

    const forestSum = scores.TAIG + scores.COCO + scores.COMX + scores.TEMF + scores.CLDE;
    const totalSum = Math.max(1e-6, forestSum + scores.TUND + scores.STEP + scores.XERO);
    const arborealIndexPct = (forestSum / totalSum) * 100;
    const meta = BIOME_CATALOG.find((b) => b.code === dominantBiome);

    return {
      sampleId: s.id,
      depth: s.depth,
      age: s.age,
      scores,
      dominantBiome,
      dominantBiomeName: meta?.name ?? dominantBiome,
      arborealIndexPct,
    };
  });

  const counts = new Map<BiomeCode, number>();
  for (const row of sampleScores) {
    counts.set(row.dominantBiome, (counts.get(row.dominantBiome) ?? 0) + 1);
  }
  const dominantSummary = BIOME_CATALOG.filter((b) => (counts.get(b.code) ?? 0) > 0).map((b) => {
    const c = counts.get(b.code) ?? 0;
    return {
      biome: b.code,
      name: b.name,
      count: c,
      pct: sampleScores.length > 0 ? (c / sampleScores.length) * 100 : 0,
    };
  });

  return {
    samples: sampleScores,
    matchedTaxaCount: matchedIds.size,
    dominantSummary,
  };
}

