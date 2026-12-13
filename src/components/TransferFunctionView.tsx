import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Compass,
  Download,
  FileSpreadsheet,
  FlaskConical,
  ImageDown,
  Info,
  Layers,
  Sliders,
  Trees,
  Waves,
  Trash2,
} from 'lucide-react';
import {
  CoreDataset,
  CoreSample,
  CrossValidationMode,
  DissimilarityMetric,
  ModernSite,
  ResearchProject,
  SavedReconstruction,
  SeaLevelDatumConfig,
  TaxonMeta,
  TransferMethod,
} from '../types/paleo';
import { runTransferFunction } from '../engines/transferFunctions';
import {
  BIOME_CATALOG,
  buildSeaLevelSavedReconstructions,
  computeGeochemPaleocalibration,
  computePaleoEnvironmentSynthesis,
  computePollenBiomization,
  computeSeaLevelReconstruction,
  DEFAULT_SEA_LEVEL_DATUM,
  GEOCHEM_MODELS,
  GeochemModelId,
} from '../engines/paleoReconstruction';
import { generateReproducibleRScript } from '../engines/rScriptGenerator';
import { downloadTextFile, exportSvgChart } from '../utils/fileParsers';
import { InfoTip } from './InfoTip';
import { RScriptModal } from './RScriptModal';
import { SpreadsheetImportModal } from './SpreadsheetImportModal';

interface TransferFunctionViewProps {
  project: ResearchProject;
  core: CoreDataset;
  onUpdateProject: (updated: ResearchProject) => void;
  onLogAnalysis: (record: {
    module: 'Transfer Function';
    method: string;
    parameters: Record<string, string | number | boolean>;
    summaryMetrics: Record<string, string | number>;
    warnings: string[];
  }) => void;
}

type StudioTab = 'transfer' | 'sealevel' | 'geochem' | 'biomization' | 'environment';

export const TransferFunctionView: React.FC<TransferFunctionViewProps> = ({
  project,
  core,
  onUpdateProject,
  onLogAnalysis,
}) => {
  const [studioTab, setStudioTab] = useState<StudioTab>(() => {
    if (project.modernSites.length >= 3) {
      if (core.proxyType === 'foraminifera' || project.modernEnvVars.some((e) => e.key.toLowerCase() === 'swli')) {
        return 'sealevel';
      }
      return 'transfer';
    }
    if (core.proxyType === 'geochemistry' || core.proxyType === 'isotopes') return 'geochem';
    if (core.proxyType === 'pollen') return 'biomization';
    return 'environment';
  });
  const [envKey, setEnvKey] = useState<string>(project.modernEnvVars[0]?.key ?? 'TJuly');
  const [method, setMethod] = useState<TransferMethod>('WAPLS');
  const [cvMode, setCvMode] = useState<CrossValidationMode>('LOO');
  const [waplsComps, setWaplsComps] = useState(2);
  const [kAnalogues, setKAnalogues] = useState(5);
  const [matMetric, setMatMetric] = useState<DissimilarityMetric>('SCD');
  const [bootCycles, setBootCycles] = useState(50);
  const [savedFlash, setSavedFlash] = useState(false);
  const [rslSavedFlash, setRslSavedFlash] = useState(false);
  const [geoSavedFlash, setGeoSavedFlash] = useState(false);
  const [biomeSavedFlash, setBiomeSavedFlash] = useState(false);
  const [calibPlotMode, setCalibPlotMode] = useState<'scatter' | 'residuals'>('scatter');
  const [rslXAxis, setRslXAxis] = useState<'age' | 'depth'>('age');

  // Geochemistry & Biomarker paleocalibration state
  const defaultGeochemTaxon =
    core.taxa.find((t) => t.group === 'Geochemistry')?.id ?? core.taxa[0]?.id ?? '';
  const [geoTaxonId, setGeoTaxonId] = useState<string>(defaultGeochemTaxon);
  const [geoModelId, setGeoModelId] = useState<GeochemModelId>('d18o_epstein');
  const [geoWaterD18O, setGeoWaterD18O] = useState<number>(0);
  const [geoExpA, setGeoExpA] = useState<number>(0.09);
  const [geoExpB, setGeoExpB] = useState<number>(0.38);
  const [geoSlope, setGeoSlope] = useState<number>(1);
  const [geoIntercept, setGeoIntercept] = useState<number>(0);
  const [geoCustomUnit, setGeoCustomUnit] = useState<string>('°C');
  const [geoMeasErr, setGeoMeasErr] = useState<number>(0.08);
  const [geoCalRmse, setGeoCalRmse] = useState<number>(1.0);
  const [geoXAxis, setGeoXAxis] = useState<'age' | 'depth'>('age');

  // Direct Excel Import & Optional R Script modal state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importTarget, setImportTarget] = useState<'core' | 'modern'>('core');
  const [rModalOpen, setRModalOpen] = useState(false);

  const calibSvgRef = useRef<SVGSVGElement | null>(null);
  const reconSvgRef = useRef<SVGSVGElement | null>(null);
  const minDcSvgRef = useRef<SVGSVGElement | null>(null);
  const timetrackSvgRef = useRef<SVGSVGElement | null>(null);
  const rslSvgRef = useRef<SVGSVGElement | null>(null);
  const rslRateSvgRef = useRef<SVGSVGElement | null>(null);
  const multiEnvSvgRef = useRef<SVGSVGElement | null>(null);
  const guildSvgRef = useRef<SVGSVGElement | null>(null);
  const geochemSvgRef = useRef<SVGSVGElement | null>(null);
  const biomeSvgRef = useRef<SVGSVGElement | null>(null);

  // Sync envKey and default geochemistry variable when user switches project/core
  useEffect(() => {
    if (!project.modernEnvVars.some((e) => e.key === envKey)) {
      setEnvKey(project.modernEnvVars[0]?.key ?? '');
    }
  }, [project.id, project.modernEnvVars, envKey]);

  useEffect(() => {
    if (!core.taxa.some((t) => t.id === geoTaxonId)) {
      const next = core.taxa.find((t) => t.group === 'Geochemistry')?.id ?? core.taxa[0]?.id ?? '';
      setGeoTaxonId(next);
    }
  }, [core.id, core.taxa, geoTaxonId]);

  const selectGeochemTaxon = (id: string) => {
    setGeoTaxonId(id);
    const tx = core.taxa.find((t) => t.id === id);
    const lower = (tx?.name ?? '').toLowerCase();
    if (/mg\/ca|mgca/.test(lower)) {
      const m = GEOCHEM_MODELS.find((x) => x.id === 'mgca_anand')!;
      setGeoModelId('mgca_anand');
      setGeoCalRmse(m.defaultRmse);
      setGeoMeasErr(m.defaultMeasErr);
    } else if (/uk37|uk'37|alkenone/.test(lower)) {
      const m = GEOCHEM_MODELS.find((x) => x.id === 'uk37_muller')!;
      setGeoModelId('uk37_muller');
      setGeoCalRmse(m.defaultRmse);
      setGeoMeasErr(m.defaultMeasErr);
    } else if (/tex86/.test(lower)) {
      const m = GEOCHEM_MODELS.find((x) => x.id === 'tex86_kim')!;
      setGeoModelId('tex86_kim');
      setGeoCalRmse(m.defaultRmse);
      setGeoMeasErr(m.defaultMeasErr);
    } else if (/d18o|δ18/.test(lower)) {
      const m = GEOCHEM_MODELS.find((x) => x.id === 'd18o_epstein')!;
      setGeoModelId('d18o_epstein');
      setGeoCalRmse(m.defaultRmse);
      setGeoMeasErr(m.defaultMeasErr);
    }
  };

  const selectedEnv = project.modernEnvVars.find((e) => e.key === envKey) ?? project.modernEnvVars[0];

  const seaLevelDatum: SeaLevelDatumConfig = core.seaLevelDatum ?? DEFAULT_SEA_LEVEL_DATUM;

  const updateSeaLevelDatum = (patch: Partial<SeaLevelDatumConfig>) => {
    const nextDatum = { ...seaLevelDatum, ...patch };
    onUpdateProject({
      ...project,
      updatedAt: new Date().toISOString(),
      cores: project.cores.map((c) =>
        c.id === core.id ? { ...c, seaLevelDatum: nextDatum } : c
      ),
    });
  };

  const result = useMemo(() => {
    if (!selectedEnv || project.modernSites.length < 3) return null;
    return runTransferFunction({
      modernSites: project.modernSites,
      fossilSamples: core.samples,
      taxa: core.taxa,
      envVar: selectedEnv.key,
      envUnit: selectedEnv.unit,
      method,
      cvMode,
      components: waplsComps,
      kAnalogues,
      metric: matMetric,
      bootstrapCycles: bootCycles,
    });
  }, [
    project.modernSites,
    core.samples,
    core.taxa,
    selectedEnv,
    method,
    cvMode,
    waplsComps,
    kAnalogues,
    matMetric,
    bootCycles,
  ]);

  const rslOutput = useMemo(() => {
    if (!result || result.fossilPredictions.length === 0) return null;
    return computeSeaLevelReconstruction({
      predictions: result.fossilPredictions,
      datum: seaLevelDatum,
    });
  }, [result, seaLevelDatum]);

  const envSynthesis = useMemo(
    () => computePaleoEnvironmentSynthesis(core, project.reconstructions),
    [core, project.reconstructions]
  );

  const selectedGeoModel =
    GEOCHEM_MODELS.find((m) => m.id === geoModelId) ?? GEOCHEM_MODELS[0];
  const selectedGeoTaxon = core.taxa.find((t) => t.id === geoTaxonId) ?? core.taxa[0];

  const geochemResult = useMemo(() => {
    if (!geoTaxonId) return null;
    return computeGeochemPaleocalibration({
      core,
      taxonId: geoTaxonId,
      modelId: geoModelId,
      waterD18O: geoWaterD18O,
      expA: geoExpA,
      expB: geoExpB,
      slope: geoSlope,
      intercept: geoIntercept,
      measError: geoMeasErr,
      calRmse: geoCalRmse,
    });
  }, [
    core,
    geoTaxonId,
    geoModelId,
    geoWaterD18O,
    geoExpA,
    geoExpB,
    geoSlope,
    geoIntercept,
    geoMeasErr,
    geoCalRmse,
  ]);

  const biomeResult = useMemo(() => computePollenBiomization(core), [core]);

  const rScriptMode: 'transfer' | 'sealevel' | 'geochem' | 'biomization' =
    studioTab === 'sealevel'
      ? 'sealevel'
      : studioTab === 'geochem'
      ? 'geochem'
      : studioTab === 'biomization'
      ? 'biomization'
      : 'transfer';

  const rScriptCode = useMemo(
    () =>
      generateReproducibleRScript({
        project,
        core,
        mode: rScriptMode,
        envKey: selectedEnv?.key,
        method,
        components: waplsComps,
        kAnalogues,
        seaLevelDatum,
        geochemModel: geoModelId,
        geochemTaxonName: selectedGeoTaxon?.name ?? 'Proxy',
      }),
    [
      project,
      core,
      rScriptMode,
      selectedEnv?.key,
      method,
      waplsComps,
      kAnalogues,
      seaLevelDatum,
      geoModelId,
      selectedGeoTaxon?.name,
    ]
  );

  const handleApplyCoreImport = (
    mode: 'replace' | 'new',
    coreTitle: string,
    proxyType: CoreDataset['proxyType'],
    taxa: TaxonMeta[],
    samples: CoreSample[]
  ) => {
    const now = new Date().toISOString();
    if (mode === 'replace') {
      const nextCores = project.cores.map((c) =>
        c.id === core.id
          ? {
              ...c,
              proxyType,
              taxa,
              samples,
              originalSnapshot: {
                capturedAt: now,
                sourceLabel: `${coreTitle} Excel/CSV Import`,
                taxa: JSON.parse(JSON.stringify(taxa)),
                samples: JSON.parse(JSON.stringify(samples)),
              },
            }
          : c
      );
      onUpdateProject({ ...project, updatedAt: now, cores: nextCores });
    } else {
      const newCore: CoreDataset = {
        id: `core_${Date.now()}`,
        name: coreTitle,
        coreCode: `IMP-${project.cores.length + 1}`,
        proxyType,
        taxa,
        samples,
        dates: [],
        lithology: [],
        zones: [],
        originalSnapshot: {
          capturedAt: now,
          sourceLabel: `${coreTitle} Excel/CSV Import`,
          taxa: JSON.parse(JSON.stringify(taxa)),
          samples: JSON.parse(JSON.stringify(samples)),
        },
        transformations: [],
      };
      onUpdateProject({
        ...project,
        updatedAt: now,
        cores: [...project.cores, newCore],
        activeCoreId: newCore.id,
      });
    }
    if (proxyType === 'geochemistry' || proxyType === 'isotopes') {
      setStudioTab('geochem');
    }
  };

  const handleApplyModernImport = (
    modernEnvVars: { key: string; label: string; unit: string }[],
    modernSites: ModernSite[]
  ) => {
    onUpdateProject({
      ...project,
      updatedAt: new Date().toISOString(),
      modernEnvVars,
      modernSites,
    });
    if (modernEnvVars[0]?.key) setEnvKey(modernEnvVars[0].key);
  };

  const saveGeochemToDiagram = () => {
    if (!geochemResult || !selectedGeoTaxon || geochemResult.points.length === 0) return;
    const unit = geoModelId === 'linear_custom' ? geoCustomUnit : geochemResult.unit;
    const envVarKey = `GEO_${selectedGeoTaxon.code || selectedGeoTaxon.id}_${geoModelId}`;
    const rec: SavedReconstruction = {
      id: `rec_${Date.now()}`,
      label: `${selectedGeoTaxon.name} (${selectedGeoModel.label.split(' ')[0]})`,
      envVar: envVarKey,
      unit,
      method: selectedGeoModel.citation.split(';')[0],
      rmsep: geoCalRmse,
      r2: 0.9,
      kind: 'env',
      showOnDiagram: true,
      values: geochemResult.points.map((p) => ({
        depth: p.depth,
        predicted: p.predicted,
        error: p.error,
      })),
    };
    onUpdateProject({
      ...project,
      reconstructions: [rec, ...project.reconstructions.filter((r) => r.envVar !== envVarKey)],
      activeReconstructionId: rec.id,
    });
    onLogAnalysis({
      module: 'Transfer Function',
      method: selectedGeoModel.label,
      parameters: { proxy: selectedGeoTaxon.name, modelId: geoModelId, calRmse: geoCalRmse },
      summaryMetrics: {
        meanPredicted: Number(geochemResult.meanPred.toFixed(3)),
        minPredicted: Number(geochemResult.minPred.toFixed(3)),
        maxPredicted: Number(geochemResult.maxPred.toFixed(3)),
      },
      warnings: [],
    });
    setGeoSavedFlash(true);
    setTimeout(() => setGeoSavedFlash(false), 2400);
  };

  const saveBiomeIndexToDiagram = () => {
    if (biomeResult.samples.length === 0) return;
    const rec: SavedReconstruction = {
      id: `rec_${Date.now()}`,
      label: 'Arboreal Forest Biome Index',
      envVar: 'BIOME_ARBOREAL_PCT',
      unit: '%',
      method: 'Prentice Biomization',
      rmsep: 5,
      r2: 0.85,
      kind: 'env',
      showOnDiagram: true,
      values: biomeResult.samples.map((s) => ({
        depth: s.depth,
        predicted: s.arborealIndexPct,
        error: 5,
      })),
    };
    onUpdateProject({
      ...project,
      reconstructions: [
        rec,
        ...project.reconstructions.filter((r) => r.envVar !== 'BIOME_ARBOREAL_PCT'),
      ],
      activeReconstructionId: rec.id,
    });
    setBiomeSavedFlash(true);
    setTimeout(() => setBiomeSavedFlash(false), 2400);
  };

  const exportGeochemCSV = () => {
    if (!geochemResult || !selectedGeoTaxon) return;
    const unit = geoModelId === 'linear_custom' ? geoCustomUnit : geochemResult.unit;
    const header = [
      'Depth_cm',
      'Age_calBP',
      `Raw_${selectedGeoTaxon.name}`,
      `Reconstructed_${unit}`,
      'Error_1Sigma',
    ].join(',');
    const rows = geochemResult.points.map((p) =>
      [p.depth, p.age ?? 'NA', p.rawValue, p.predicted.toFixed(4), p.error.toFixed(4)].join(',')
    );
    downloadTextFile(
      `${core.coreCode}_${selectedGeoTaxon.code || 'geo'}_${geoModelId}.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
  };

  const exportBiomizationCSV = () => {
    const header = [
      'Depth_cm',
      'Age_calBP',
      'Dominant_Biome',
      'Biome_Name',
      'Arboreal_Forest_Index_Pct',
      ...BIOME_CATALOG.map((b) => b.code),
    ].join(',');
    const rows = biomeResult.samples.map((s) =>
      [
        s.depth,
        s.age ?? 'NA',
        s.dominantBiome,
        `"${s.dominantBiomeName}"`,
        s.arborealIndexPct.toFixed(2),
        ...BIOME_CATALOG.map((b) => s.scores[b.code].toFixed(3)),
      ].join(',')
    );
    downloadTextFile(
      `${core.coreCode}_pollen_biomization.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
  };

  const saveToDiagram = () => {
    if (!result || !selectedEnv) return;
    const rec: SavedReconstruction = {
      id: `rec_${Date.now()}`,
      label: selectedEnv.label,
      envVar: selectedEnv.key,
      unit: selectedEnv.unit,
      method: method === 'WAPLS' || method === 'PLS' ? `${method} C${waplsComps}` : method,
      rmsep: result.cvRMSEP,
      r2: result.cvR2,
      p5Threshold: result.p5Threshold,
      p10Threshold: result.p10Threshold,
      kind: selectedEnv.key.toLowerCase().includes('swli') ? 'swli' : 'env',
      showOnDiagram: true,
      values: result.fossilPredictions.map((fp) => ({
        depth: fp.depth,
        predicted: fp.predicted,
        error: fp.error,
        minDC: fp.minDC,
      })),
    };
    const nextPages = project.diagramPages.map((pg) =>
      pg.id === project.activeDiagramPageId ? { ...pg, showAnalogueMinDC: true } : pg
    );
    onUpdateProject({
      ...project,
      reconstructions: [rec, ...project.reconstructions.filter((r) => r.envVar !== rec.envVar)],
      activeReconstructionId: rec.id,
      diagramPages: nextPages,
    });

    const warnings: string[] = [];
    if (result.unmatchedFossilTaxa.length > 0) {
      warnings.push(`Unmatched fossil taxa: ${result.unmatchedFossilTaxa.join(', ')}`);
    }
    const poorCount = result.fossilPredictions.filter((f) => f.analogueQuality === 'Poor').length;
    if (poorCount > 0) warnings.push(`${poorCount} fossil sample(s) have Poor modern analogues.`);

    onLogAnalysis({
      module: 'Transfer Function',
      method: `${rec.method} (${cvMode})`,
      parameters: {
        envVar: selectedEnv.key,
        cvMode,
        bootstrapCycles: bootCycles,
        modernSites: project.modernSites.length,
      },
      summaryMetrics: {
        cvR2: Number(result.cvR2.toFixed(4)),
        cvRMSEP: Number(result.cvRMSEP.toFixed(4)),
        maxBias: Number(result.maxBias.toFixed(4)),
      },
      warnings,
    });
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 2400);
  };

  const saveRslToDiagram = () => {
    if (!result || !rslOutput) return;
    const { rslRec, pmeRec } = buildSeaLevelSavedReconstructions({
      transferResult: result,
      rslOutput,
      datum: seaLevelDatum,
    });
    const remaining = project.reconstructions.filter(
      (r) => r.envVar !== 'RSL' && r.envVar !== 'PME'
    );
    const nextPages = project.diagramPages.map((pg) =>
      pg.id === project.activeDiagramPageId ? { ...pg, showAnalogueMinDC: true } : pg
    );
    onUpdateProject({
      ...project,
      reconstructions: [rslRec, pmeRec, ...remaining],
      activeReconstructionId: rslRec.id,
      diagramPages: nextPages,
    });
    onLogAnalysis({
      module: 'Transfer Function',
      method: `${rslRec.method} (RSL / SWLI)`,
      parameters: {
        coreSurfaceElevM: seaLevelDatum.coreSurfaceElevM,
        mhhwM: seaLevelDatum.mhhwM,
        mtlM: seaLevelDatum.mtlM,
        trainingUnit: seaLevelDatum.trainingUnit,
      },
      summaryMetrics: {
        netRslChangeM: Number(rslOutput.netRslChangeM.toFixed(3)),
        meanRateMmYr: Number((rslOutput.meanRateMmYr ?? 0).toFixed(2)),
        goodAnaloguePct: Number(rslOutput.goodAnaloguePct.toFixed(1)),
      },
      warnings: [],
    });
    setRslSavedFlash(true);
    setTimeout(() => setRslSavedFlash(false), 2400);
  };

  const exportPredictionsCSV = () => {
    if (!result || !selectedEnv) return;
    const header = [
      'Depth_cm',
      'Age_calBP',
      `Predicted_${selectedEnv.key}`,
      'Error_Bootstrap',
      'MinDC',
      'Analogue_Quality',
      'Warning',
    ].join(',');
    const rows = result.fossilPredictions.map((fp) =>
      [
        fp.depth,
        fp.age ?? 'NA',
        fp.predicted.toFixed(4),
        fp.error.toFixed(4),
        fp.minDC?.toFixed(4) ?? 'NA',
        fp.analogueQuality ?? '',
        `"${fp.extrapolationWarning ?? ''}"`,
      ].join(',')
    );
    downloadTextFile(
      `${core.coreCode}_${selectedEnv.key}_${method}_reconstruction.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
  };

  const exportHolseaSlipsCSV = () => {
    if (!rslOutput) return;
    const header = [
      'CoreCode',
      'SiteName',
      'Latitude',
      'Longitude',
      'Depth_cm',
      'Age_calBP',
      'Sample_Altitude_m_MSL',
      'SWLI_or_Input',
      'SWLI_1Sigma',
      'PME_m_MSL',
      'PME_1Sigma_m',
      'RSL_m_MSL',
      'RSL_1Sigma_m',
      'RSL_2Sigma_m',
      'Rate_mm_yr',
      'Indicative_Zone',
      'MinDC',
      'Analogue_Quality',
    ].join(',');
    const rows = rslOutput.slips.map((s) =>
      [
        core.coreCode,
        `"${project.siteName}"`,
        project.latitude ?? 'NA',
        project.longitude ?? 'NA',
        s.depthCm,
        s.ageCalBP ?? 'NA',
        s.sampleAltM.toFixed(3),
        s.swliOrRaw.toFixed(2),
        s.swliErr.toFixed(2),
        s.pmeM.toFixed(3),
        s.pmeErrM.toFixed(3),
        s.rslM.toFixed(3),
        s.rslErr1SigmaM.toFixed(3),
        s.rslErr2SigmaM.toFixed(3),
        s.rateMmYr !== null ? s.rateMmYr.toFixed(2) : 'NA',
        `"${s.indicativeZone}"`,
        s.minDC?.toFixed(4) ?? 'NA',
        s.analogueQuality,
      ].join(',')
    );
    downloadTextFile(
      `${core.coreCode}_HOLSEA_SLIPs_RSL.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
  };

  const exportEnvironmentSynthesisCSV = () => {
    const header = [
      'Zone',
      'Top_cm',
      'Bottom_cm',
      'Age_Range',
      'Samples',
      'Mean_Shannon_H',
      'Dominant_Taxa',
      'Interpretation',
    ].join(',');
    const rows = envSynthesis.zoneSummaries.map((z) =>
      [
        `"${z.zoneLabel}"`,
        z.topDepth,
        z.bottomDepth,
        `"${z.ageRange}"`,
        z.nSamples,
        z.meanShannonH.toFixed(3),
        `"${z.dominantTaxa.join('; ')}"`,
        `"${z.interpretation.replace(/"/g, '""')}"`,
      ].join(',')
    );
    downloadTextFile(
      `${core.coreCode}_paleoenvironment_synthesis.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
  };

  const CW = 380;
  const CH = 310;
  const CPAD = { top: 22, right: 20, bottom: 42, left: 52 };
  const obsVals = result?.modernDiagnostics.map((d) => d.observed) ?? [0, 1];
  const cvVals = result?.modernDiagnostics.map((d) => d.cvPredicted) ?? [0, 1];
  const cMin = Math.min(...obsVals, ...cvVals);
  const cMax = Math.max(...obsVals, ...cvVals);
  const cSpan = Math.max(1e-6, cMax - cMin);
  const cxPx = (v: number) => CPAD.left + ((v - cMin) / cSpan) * (CW - CPAD.left - CPAD.right);
  const cyPx = (v: number) =>
    CPAD.top + (CH - CPAD.top - CPAD.bottom) - ((v - cMin) / cSpan) * (CH - CPAD.top - CPAD.bottom);

  const RW = 520;
  const RH = 310;
  const RPAD = { top: 22, right: 20, bottom: 42, left: 56 };
  const fDepths = result?.fossilPredictions.map((f) => f.depth) ?? [0, 100];
  const fMinD = Math.min(...fDepths);
  const fMaxD = Math.max(...fDepths);
  const fLow = result?.fossilPredictions.map((f) => f.predicted - f.error) ?? [0];
  const fHigh = result?.fossilPredictions.map((f) => f.predicted + f.error) ?? [1];
  const fMinV = Math.min(...fLow);
  const fMaxV = Math.max(...fHigh);
  const rxPx = (d: number) =>
    RPAD.left + ((d - fMinD) / Math.max(1e-6, fMaxD - fMinD)) * (RW - RPAD.left - RPAD.right);
  const ryPx = (v: number) =>
    RPAD.top + (RH - RPAD.top - RPAD.bottom) - ((v - fMinV) / Math.max(1e-6, fMaxV - fMinV)) * (RH - RPAD.top - RPAD.bottom);

  const residuals = result?.modernDiagnostics.map((d) => d.cvPredicted - d.observed) ?? [0];
  const resAbsMax = Math.max(0.1, ...residuals.map((r) => Math.abs(r))) * 1.15;
  const ryResPx = (res: number) =>
    CPAD.top + (CH - CPAD.top - CPAD.bottom) - ((res + resAbsMax) / (2 * resAbsMax)) * (CH - CPAD.top - CPAD.bottom);

  const minDCVals = result?.fossilPredictions.map((f) => f.minDC ?? 0) ?? [0];
  const mdMax =
    Math.max(0.1, ...minDCVals, result?.p10Threshold ?? 0, result?.p5Threshold ?? 0) * 1.15;
  const MH = 210;
  const MPAD = { top: 20, right: 24, bottom: 38, left: 54 };
  const mxPx = (d: number) =>
    MPAD.left + ((d - fMinD) / Math.max(1e-6, fMaxD - fMinD)) * (860 - MPAD.left - MPAD.right);
  const myPx = (val: number) =>
    MPAD.top + (MH - MPAD.top - MPAD.bottom) - (val / Math.max(1e-6, mdMax)) * (MH - MPAD.top - MPAD.bottom);

  const hasModernTraining = project.modernSites.length >= 3;

  return (
    <div className="flex flex-col gap-4">
      {/* Studio Mode Ribbon */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-md">
          <button
            type="button"
            onClick={() => setStudioTab('transfer')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              studioTab === 'transfer'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            Transfer Functions
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('sealevel')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              studioTab === 'sealevel'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Waves className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            Sea Level (RSL)
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('geochem')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              studioTab === 'geochem'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            Isotopes &amp; Biomarkers
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('biomization')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              studioTab === 'biomization'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Trees className="w-3.5 h-3.5 text-lime-600 dark:text-lime-400" />
            Pollen Biomization
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('environment')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              studioTab === 'environment'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Environment Synthesis
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setImportTarget('core');
              setImportModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            Import Excel Core
          </button>
          <button
            type="button"
            onClick={() => {
              setImportTarget('modern');
              setImportModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            Import Training Set
          </button>
          <button
            type="button"
            onClick={() => setRModalOpen(true)}
            title="Optional reproducible R script matching these settings"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Code2 className="w-3.5 h-3.5" />
            R Script
          </button>
        </div>
      </div>

      {/* TAB 1 & TAB 2 share the left calibration sidebar when modern training sites exist */}
      {(studioTab === 'transfer' || studioTab === 'sealevel') && !hasModernTraining && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center space-y-3">
          <Sliders className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Modern Calibration Set Required for WA-PLS / MAT / SWLI
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
            Import any Excel (<code>.xlsx</code>, <code>.xls</code>, <code>.ods</code>) or CSV modern training set right here, or switch to{' '}
            <button
              type="button"
              onClick={() => setStudioTab('geochem')}
              className="text-sky-600 dark:text-sky-400 underline cursor-pointer"
            >
              Isotopes &amp; Biomarkers
            </button>{' '}
            /{' '}
            <button
              type="button"
              onClick={() => setStudioTab('biomization')}
              className="text-sky-600 dark:text-sky-400 underline cursor-pointer"
            >
              Pollen Biomization
            </button>{' '}
            which reconstruct directly from your core without a modern training set.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setImportTarget('modern');
                setImportModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Import Modern Training Set (.xlsx / .csv)
            </button>
            <button
              type="button"
              onClick={() => {
                setImportTarget('core');
                setImportModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Import Core Samples (.xlsx / .csv)
            </button>
          </div>
        </div>
      )}

      {(studioTab === 'transfer' || studioTab === 'sealevel') && hasModernTraining && (
        <div className="flex flex-col lg:flex-row gap-4">
          <aside className="w-full lg:w-[310px] shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
                Environmental Target
              </h3>
              <select
                value={selectedEnv?.key ?? ''}
                onChange={(e) => setEnvKey(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 font-medium text-slate-800 dark:text-slate-200"
              >
                {project.modernEnvVars.map((ev) => (
                  <option key={ev.key} value={ev.key}>
                    {ev.label} ({ev.unit || 'units'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <span>Transfer Function Model</span>
                <InfoTip
                  title="Selecting a Transfer Model"
                  text="Use WA-PLS or WA for biological assemblages spanning ≥3 SD (unimodal niche responses). Use PLS for short linear gradients (<3 SD), and MAT for analogue similarity diagnostics."
                />
              </h3>
              <div className="space-y-1.5 text-xs">
                {(
                  [
                    { id: 'WAPLS', label: 'WA-PLS (Unimodal PLS)' },
                    { id: 'PLS', label: 'PLS (Linear Partial Least Squares)' },
                    { id: 'WA_INV', label: 'WA (Inverse Deshrinking)' },
                    { id: 'WA_CLA', label: 'WA (Classical Deshrinking)' },
                    { id: 'WATOL_INV', label: 'WA-Tol (Inverse Deshrinking)' },
                    { id: 'WATOL_CLA', label: 'WA-Tol (Classical Deshrinking)' },
                    { id: 'MAT', label: 'MAT (Modern Analogue Technique)' },
                  ] as { id: TransferMethod; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMethod(opt.id)}
                    className={`w-full text-left px-3 py-2 rounded border transition-colors cursor-pointer ${
                      method === opt.id
                        ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500 text-sky-950 dark:text-sky-100 font-semibold'
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cross-Validation Strategy
              </label>
              <select
                value={cvMode}
                onChange={(e) => setCvMode(e.target.value as CrossValidationMode)}
                className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                <option value="LOO">Leave-One-Out (LOO)</option>
                <option value="kfold-5">5-Fold Cross-Validation</option>
                <option value="kfold-10">10-Fold Cross-Validation</option>
              </select>
            </div>

            {(method === 'WAPLS' || method === 'PLS') && (
              <div className="text-xs">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {method} Components ({waplsComps})
                </label>
                <input
                  type="range"
                  min={1}
                  max={5}
                  value={waplsComps}
                  onChange={(e) => setWaplsComps(Number(e.target.value))}
                  className="w-full accent-sky-600"
                />
              </div>
            )}

            {method === 'MAT' && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Closest Analogues k = {kAnalogues}
                  </label>
                  <input
                    type="range"
                    min={2}
                    max={10}
                    value={kAnalogues}
                    onChange={(e) => setKAnalogues(Number(e.target.value))}
                    className="w-full accent-sky-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Dissimilarity Coefficient
                  </label>
                  <select
                    value={matMetric}
                    onChange={(e) => setMatMetric(e.target.value as DissimilarityMetric)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                  >
                    <option value="SCD">Squared Chord Distance (SCD)</option>
                    <option value="bray-curtis">Bray-Curtis Dissimilarity</option>
                    <option value="euclidean">Euclidean Distance</option>
                  </select>
                </div>
              </div>
            )}

            <div className="text-xs">
              <label className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300 mb-1">
                <span>Bootstrap Cycles ({bootCycles})</span>
                <InfoTip text="Number of training-set resampling iterations used to compute sample-specific reconstruction error bars (±SE)." />
              </label>
              <input
                type="range"
                min={20}
                max={100}
                step={10}
                value={bootCycles}
                onChange={(e) => setBootCycles(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </div>

            {studioTab === 'transfer' ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={saveToDiagram}
                  disabled={!result}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 transition-colors cursor-pointer"
                >
                  {savedFlash ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      Saved &amp; Plotted
                    </>
                  ) : (
                    <>
                      <Layers className="w-4 h-4" />
                      Plot on Stratigraphic Diagram
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={exportPredictionsCSV}
                  disabled={!result}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Predictions CSV
                </button>
              </div>
            ) : (
              <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs">
                <div className="font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                  <span>Tidal Datum &amp; Levelling</span>
                  <InfoTip
                    title="SWLI → PME → RSL Conversion"
                    text="Converts Standardized Water Level Index (SWLI: 100 = MTL, 200 = MHHW) or direct elevation (m MSL) into Paleo-Marsh Elevation (PME) and Relative Sea Level (RSL = Sample Altitude − PME) with propagated survey and compaction errors (Horton & Edwards 2006; Shennan & Horton 2002)."
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                    Training Set Elevation Units
                  </label>
                  <select
                    value={seaLevelDatum.trainingUnit}
                    onChange={(e) =>
                      updateSeaLevelDatum({
                        trainingUnit: e.target.value as 'swli' | 'elevation_m',
                      })
                    }
                    className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                  >
                    <option value="swli">SWLI (100 = MTL, 200 = MHHW)</option>
                    <option value="elevation_m">Direct Elevation (m MSL / OD)</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Core Surface (m MSL)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      value={seaLevelDatum.coreSurfaceElevM}
                      onChange={(e) =>
                        updateSeaLevelDatum({ coreSurfaceElevM: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2 py-1 font-mono text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Survey ±Err (m)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={seaLevelDatum.surveyErrM}
                      onChange={(e) =>
                        updateSeaLevelDatum({ surveyErrM: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full px-2 py-1 font-mono text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      MHHW / MHWST (m)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      value={seaLevelDatum.mhhwM}
                      onChange={(e) => updateSeaLevelDatum({ mhhwM: Number(e.target.value) || 0 })}
                      className="w-full px-2 py-1 font-mono text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      MTL (m MSL)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      value={seaLevelDatum.mtlM}
                      onChange={(e) => updateSeaLevelDatum({ mtlM: Number(e.target.value) || 0 })}
                      className="w-full px-2 py-1 font-mono text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      MLLW / MLWS (m)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      value={seaLevelDatum.mllwM}
                      onChange={(e) => updateSeaLevelDatum({ mllwM: Number(e.target.value) || 0 })}
                      className="w-full px-2 py-1 font-mono text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Decompaction ×
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.5"
                      max="2.5"
                      value={seaLevelDatum.compactionFactor}
                      onChange={(e) =>
                        updateSeaLevelDatum({
                          compactionFactor: Math.max(0.5, Number(e.target.value) || 1),
                        })
                      }
                      className="w-full px-2 py-1 font-mono text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={saveRslToDiagram}
                  disabled={!rslOutput}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-600 rounded-md transition-colors cursor-pointer"
                >
                  {rslSavedFlash ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                      RSL &amp; PME Plotted
                    </>
                  ) : (
                    <>
                      <Layers className="w-4 h-4" />
                      Plot RSL + PME + MinDC on Diagram
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={exportHolseaSlipsCSV}
                  disabled={!rslOutput}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export HOLSEA SLIP CSV
                </button>
              </div>
            )}

            <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                <Info className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                Model &amp; Diagnostics Guide
              </div>
              <p>
                Use <strong>WA-PLS</strong> or <strong>WA</strong> when DCA Axis 1 ≥ 3 SD (unimodal response: pollen, diatoms, foraminifera, chironomids); pick the fewest components with ≥5% RMSEP reduction. Use <strong>PLS</strong> for short linear gradients (&lt; 3 SD). <strong>MAT</strong> flags no-analogue samples via MinDC percentiles.
              </p>
            </div>
          </aside>

          {/* RIGHT MAIN WORKSPACE FOR TAB 1 (Transfer Functions) */}
          {studioTab === 'transfer' && result && (
            <div className="flex-1 flex flex-col gap-4 min-w-0">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <span>CV R² ({cvMode})</span>
                    <InfoTip text="Cross-validated coefficient of determination between observed and predicted modern environment." />
                  </div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {result.cvR2.toFixed(3)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <span>RMSEP ({cvMode})</span>
                    <InfoTip text="Root Mean Square Error of Prediction under cross-validation. Lower RMSEP = higher reconstruction precision." />
                  </div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-sky-700 dark:text-sky-400">
                    {result.cvRMSEP.toFixed(3)}{' '}
                    <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                      {result.unit}
                    </span>
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Apparent R²</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {result.apparentR2.toFixed(3)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <span>Average Bias</span>
                    <InfoTip text="Mean cross-validated residual (Predicted - Observed) across modern sites. Should be close to 0." />
                  </div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {result.aveBias.toFixed(3)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <span>Max Bias</span>
                    <InfoTip text="Largest mean error across 10 equal gradient segments; low Max Bias prevents edge-compression artifacts." />
                  </div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {result.maxBias.toFixed(3)}
                  </div>
                </div>
              </div>

              {result.unmatchedFossilTaxa.length > 0 && (
                <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg p-3 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <strong>Training-Set Coverage Notice:</strong> {result.unmatchedFossilTaxa.length}{' '}
                    fossil taxon/taxa (
                    <span className="italic">{result.unmatchedFossilTaxa.join(', ')}</span>) are absent
                    from the modern training set. Add matching names or codes under{' '}
                    <strong>Data Matrix → Taxa Dictionary → Synonyms</strong> to link them automatically.
                  </div>
                </div>
              )}

              {result.waplsSummary && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                      <span>{method} Component Selection (LOO Cross-Validation + van der Voet Test)</span>
                      <InfoTip
                        title="van der Voet (1994) Randomization t-test"
                        text="Randomization t-test evaluating whether adding component k significantly reduces LOO squared prediction error compared to component k-1. Stop when p > 0.05 or RMSEP reduction < 5%."
                      />
                    </h3>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Select lowest significant component (p ≤ 0.05 or ≥5% RMSEP reduction)
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs font-mono tabular-nums border-collapse">
                      <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-1.5 text-left">Component</th>
                          <th className="px-3 py-1.5 text-right">RMSEP</th>
                          <th className="px-3 py-1.5 text-right">R²</th>
                          <th className="px-3 py-1.5 text-right">Ave Bias</th>
                          <th className="px-3 py-1.5 text-right">Max Bias</th>
                          <th className="px-3 py-1.5 text-right">% Δ RMSEP</th>
                          <th className="px-3 py-1.5 text-right">van der Voet p</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {result.waplsSummary.map((row) => (
                          <tr
                            key={row.component}
                            onClick={() => setWaplsComps(row.component)}
                            className={`cursor-pointer transition-colors ${
                              row.component === waplsComps
                                ? 'bg-sky-50 dark:bg-sky-950/50 font-semibold text-sky-950 dark:text-sky-100'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <td className="px-3 py-1.5 font-sans">
                              Component {row.component}
                              {row.component === waplsComps ? ' (Active)' : ''}
                            </td>
                            <td className="px-3 py-1.5 text-right">{row.rmsep.toFixed(4)}</td>
                            <td className="px-3 py-1.5 text-right">{row.r2.toFixed(3)}</td>
                            <td className="px-3 py-1.5 text-right">{row.aveBias.toFixed(4)}</td>
                            <td className="px-3 py-1.5 text-right">{row.maxBias.toFixed(4)}</td>
                            <td className="px-3 py-1.5 text-right">
                              {row.component === 1 ? '—' : `${row.pctChange.toFixed(1)}%`}
                            </td>
                            <td
                              className={`px-3 py-1.5 text-right ${
                                row.pValue !== undefined && row.pValue <= 0.05
                                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {row.pValue === undefined ? '—' : row.pValue.toFixed(3)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCalibPlotMode('scatter')}
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded border cursor-pointer ${
                          calibPlotMode === 'scatter'
                            ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-500 text-sky-900 dark:text-sky-200'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Obs vs. CV Pred
                      </button>
                      <button
                        type="button"
                        onClick={() => setCalibPlotMode('residuals')}
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded border cursor-pointer ${
                          calibPlotMode === 'residuals'
                            ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-500 text-sky-900 dark:text-sky-200'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        CV Residuals
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          exportSvgChart(
                            calibSvgRef.current,
                            `${core.coreCode}_${selectedEnv?.key}_${method}_${calibPlotMode}`,
                            'svg'
                          )
                        }
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> SVG
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportSvgChart(
                            calibSvgRef.current,
                            `${core.coreCode}_${selectedEnv?.key}_${method}_${calibPlotMode}`,
                            'png'
                          )
                        }
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <ImageDown className="w-3 h-3" /> PNG
                      </button>
                    </div>
                  </div>
                  <svg ref={calibSvgRef} viewBox={`0 0 ${CW} ${CH}`} className="w-full h-auto">
                    <rect
                      x={CPAD.left}
                      y={CPAD.top}
                      width={CW - CPAD.left - CPAD.right}
                      height={CH - CPAD.top - CPAD.bottom}
                      className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                    />
                    {calibPlotMode === 'scatter' ? (
                      <>
                        <line
                          x1={cxPx(cMin)}
                          y1={cyPx(cMin)}
                          x2={cxPx(cMax)}
                          y2={cyPx(cMax)}
                          stroke="#94a3b8"
                          strokeDasharray="4 4"
                          strokeWidth="1.2"
                        />
                        {result.modernDiagnostics.map((pt) => (
                          <circle
                            key={pt.siteId}
                            cx={cxPx(pt.observed)}
                            cy={cyPx(pt.cvPredicted)}
                            r={3.5}
                            fill="#0284c7"
                            fillOpacity="0.78"
                            className="stroke-white dark:stroke-slate-950"
                            strokeWidth="0.7"
                          >
                            <title>
                              {pt.siteName}: Obs {pt.observed.toFixed(2)}, CV {pt.cvPredicted.toFixed(2)}
                            </title>
                          </circle>
                        ))}
                        {[0, 0.5, 1].map((t) => {
                          const v = cMin + t * cSpan;
                          return (
                            <g key={t}>
                              <text
                                x={cxPx(v)}
                                y={CH - 24}
                                textAnchor="middle"
                                fontFamily="JetBrains Mono"
                                fontSize="9.5"
                                className="fill-slate-600 dark:fill-slate-400"
                              >
                                {v.toFixed(1)}
                              </text>
                              <text
                                x={CPAD.left - 6}
                                y={cyPx(v) + 3}
                                textAnchor="end"
                                fontFamily="JetBrains Mono"
                                fontSize="9.5"
                                className="fill-slate-600 dark:fill-slate-400"
                              >
                                {v.toFixed(1)}
                              </text>
                            </g>
                          );
                        })}
                        <text
                          x={14}
                          y={CPAD.top + (CH - CPAD.top - CPAD.bottom) / 2}
                          transform={`rotate(-90, 14, ${CPAD.top + (CH - CPAD.top - CPAD.bottom) / 2})`}
                          textAnchor="middle"
                          fontSize="10"
                          className="fill-slate-700 dark:fill-slate-200"
                        >
                          CV Predicted
                        </text>
                      </>
                    ) : (
                      <>
                        <line
                          x1={CPAD.left}
                          y1={ryResPx(0)}
                          x2={CW - CPAD.right}
                          y2={ryResPx(0)}
                          stroke="#64748b"
                          strokeDasharray="4 4"
                          strokeWidth="1.2"
                        />
                        {result.modernDiagnostics.map((pt) => {
                          const res = pt.cvPredicted - pt.observed;
                          return (
                            <circle
                              key={pt.siteId}
                              cx={cxPx(pt.observed)}
                              cy={ryResPx(res)}
                              r={3.5}
                              fill={res >= 0 ? '#0284c7' : '#d97706'}
                              fillOpacity="0.8"
                              className="stroke-white dark:stroke-slate-950"
                              strokeWidth="0.7"
                            >
                              <title>
                                {pt.siteName}: Residual {res >= 0 ? '+' : ''}
                                {res.toFixed(2)} (Obs {pt.observed.toFixed(2)})
                              </title>
                            </circle>
                          );
                        })}
                        {[0, 0.5, 1].map((t) => {
                          const v = cMin + t * cSpan;
                          return (
                            <text
                              key={t}
                              x={cxPx(v)}
                              y={CH - 24}
                              textAnchor="middle"
                              fontFamily="JetBrains Mono"
                              fontSize="9.5"
                              className="fill-slate-600 dark:fill-slate-400"
                            >
                              {v.toFixed(1)}
                            </text>
                          );
                        })}
                        {[-resAbsMax, 0, resAbsMax].map((rv, idx) => (
                          <text
                            key={idx}
                            x={CPAD.left - 6}
                            y={ryResPx(rv) + 3}
                            textAnchor="end"
                            fontFamily="JetBrains Mono"
                            fontSize="9.5"
                            className="fill-slate-600 dark:fill-slate-400"
                          >
                            {rv.toFixed(1)}
                          </text>
                        ))}
                        <text
                          x={14}
                          y={CPAD.top + (CH - CPAD.top - CPAD.bottom) / 2}
                          transform={`rotate(-90, 14, ${CPAD.top + (CH - CPAD.top - CPAD.bottom) / 2})`}
                          textAnchor="middle"
                          fontSize="10"
                          className="fill-slate-700 dark:fill-slate-200"
                        >
                          CV Residual (Pred − Obs)
                        </text>
                      </>
                    )}
                    <text
                      x={CPAD.left + (CW - CPAD.left - CPAD.right) / 2}
                      y={CH - 6}
                      textAnchor="middle"
                      fontSize="10"
                      className="fill-slate-700 dark:fill-slate-200"
                    >
                      Observed {selectedEnv?.label} ({selectedEnv?.unit})
                    </text>
                  </svg>
                </div>

                <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Downcore Reconstruction: {selectedEnv?.label} (±Bootstrap Error)
                      </h3>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                        <span>
                          Analogues: Good ≤ {result.p5Threshold?.toFixed(2)} · Fair ≤{' '}
                          {result.p10Threshold?.toFixed(2)}
                        </span>
                        <InfoTip
                          title="MinDC Analogue Quality"
                          text="Minimum Dissimilarity Coefficient (Squared Chord Distance) to the nearest modern training site. Samples above the 10th percentile have Poor modern analogues."
                        />
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          exportSvgChart(
                            reconSvgRef.current,
                            `${core.coreCode}_${selectedEnv?.key}_${method}_reconstruction`,
                            'svg'
                          )
                        }
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> SVG
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportSvgChart(
                            reconSvgRef.current,
                            `${core.coreCode}_${selectedEnv?.key}_${method}_reconstruction`,
                            'png'
                          )
                        }
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <ImageDown className="w-3 h-3" /> PNG
                      </button>
                    </div>
                  </div>
                  <svg ref={reconSvgRef} viewBox={`0 0 ${RW} ${RH}`} className="w-full h-auto">
                    <rect
                      x={RPAD.left}
                      y={RPAD.top}
                      width={RW - RPAD.left - RPAD.right}
                      height={RH - RPAD.top - RPAD.bottom}
                      className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                    />
                    {result.fossilPredictions.length > 0 && (
                      <>
                        <polygon
                          fill="#0284c7"
                          fillOpacity="0.18"
                          points={
                            result.fossilPredictions
                              .map((p) => `${rxPx(p.depth).toFixed(1)},${ryPx(p.predicted + p.error).toFixed(1)}`)
                              .join(' ') +
                            ' ' +
                            [...result.fossilPredictions]
                              .reverse()
                              .map((p) => `${rxPx(p.depth).toFixed(1)},${ryPx(p.predicted - p.error).toFixed(1)}`)
                              .join(' ')
                          }
                        />
                        <polyline
                          fill="none"
                          stroke="#0284c7"
                          strokeWidth="2"
                          points={result.fossilPredictions
                            .map((p) => `${rxPx(p.depth).toFixed(1)},${ryPx(p.predicted).toFixed(1)}`)
                            .join(' ')}
                        />
                        {result.fossilPredictions.map((p) => {
                          const col =
                            p.analogueQuality === 'Good'
                              ? '#16a34a'
                              : p.analogueQuality === 'Fair'
                              ? '#d97706'
                              : '#dc2626';
                          return (
                            <circle
                              key={p.sampleId}
                              cx={rxPx(p.depth)}
                              cy={ryPx(p.predicted)}
                              r={3.2}
                              fill={col}
                              className="stroke-white dark:stroke-slate-950"
                              strokeWidth="1"
                            >
                              <title>
                                Depth {p.depth} cm: {p.predicted.toFixed(2)} ± {p.error.toFixed(2)} (
                                {p.analogueQuality}, MinDC={p.minDC?.toFixed(3)})
                              </title>
                            </circle>
                          );
                        })}
                      </>
                    )}
                    {[0, 0.5, 1].map((t) => {
                      const dVal = fMinD + t * (fMaxD - fMinD);
                      const vVal = fMinV + t * (fMaxV - fMinV);
                      return (
                        <g key={t}>
                          <text
                            x={rxPx(dVal)}
                            y={RH - 24}
                            textAnchor="middle"
                            fontFamily="JetBrains Mono"
                            fontSize="9.5"
                            className="fill-slate-600 dark:fill-slate-400"
                          >
                            {Math.round(dVal)}
                          </text>
                          <text
                            x={RPAD.left - 6}
                            y={ryPx(vVal) + 3}
                            textAnchor="end"
                            fontFamily="JetBrains Mono"
                            fontSize="9.5"
                            className="fill-slate-600 dark:fill-slate-400"
                          >
                            {vVal.toFixed(1)}
                          </text>
                        </g>
                      );
                    })}
                    <text
                      x={RPAD.left + (RW - RPAD.left - RPAD.right) / 2}
                      y={RH - 6}
                      textAnchor="middle"
                      fontSize="10"
                      className="fill-slate-700 dark:fill-slate-200"
                    >
                      Core Depth (cm) — Green/Amber/Red = Good/Fair/Poor Modern Analogue
                    </text>
                    <text
                      x={14}
                      y={RPAD.top + (RH - RPAD.top - RPAD.bottom) / 2}
                      transform={`rotate(-90, 14, ${RPAD.top + (RH - RPAD.top - RPAD.bottom) / 2})`}
                      textAnchor="middle"
                      fontSize="10"
                      className="fill-slate-700 dark:fill-slate-200"
                    >
                      Reconstructed {selectedEnv?.label}
                    </text>
                  </svg>
                </div>
              </div>

              {result.fossilPredictions.some((fp) => fp.minDC !== undefined) && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                        <span>Modern Analogue Dissimilarity Profile (MinDC vs. Depth)</span>
                        <InfoTip
                          title="Minimum Dissimilarity Coefficient (MinDC)"
                          text="Squared Chord Distance between each fossil assemblage and its closest modern training site. Samples below the 5th percentile line (green) are close modern analogues; samples above the 10th percentile line (red) indicate no-analogue assemblages."
                        />
                      </h3>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        5th percentile = {result.p5Threshold?.toFixed(3)} (Good) · 10th percentile ={' '}
                        {result.p10Threshold?.toFixed(3)} (Poor cutoff) — Toggle anytime in Stratigraphic Plot → Columns &amp; Zones
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          exportSvgChart(minDcSvgRef.current, `${core.coreCode}_minDC_analogue`, 'svg')
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> SVG
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportSvgChart(minDcSvgRef.current, `${core.coreCode}_minDC_analogue`, 'png')
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <ImageDown className="w-3 h-3" /> PNG
                      </button>
                    </div>
                  </div>
                  <svg ref={minDcSvgRef} viewBox={`0 0 860 ${MH}`} className="w-full h-auto max-h-[210px]">
                    <rect
                      x={MPAD.left}
                      y={MPAD.top}
                      width={860 - MPAD.left - MPAD.right}
                      height={MH - MPAD.top - MPAD.bottom}
                      className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                    />
                    {result.p5Threshold !== undefined && (
                      <>
                        <line
                          x1={MPAD.left}
                          y1={myPx(result.p5Threshold)}
                          x2={860 - MPAD.right}
                          y2={myPx(result.p5Threshold)}
                          stroke="#16a34a"
                          strokeDasharray="4 3"
                          strokeWidth="1.3"
                        />
                        <text
                          x={860 - MPAD.right - 4}
                          y={myPx(result.p5Threshold) - 4}
                          textAnchor="end"
                          fontFamily="JetBrains Mono"
                          fontSize="9"
                          fill="#16a34a"
                        >
                          5th %ile ({result.p5Threshold.toFixed(2)})
                        </text>
                      </>
                    )}
                    {result.p10Threshold !== undefined && (
                      <>
                        <line
                          x1={MPAD.left}
                          y1={myPx(result.p10Threshold)}
                          x2={860 - MPAD.right}
                          y2={myPx(result.p10Threshold)}
                          stroke="#dc2626"
                          strokeDasharray="4 3"
                          strokeWidth="1.3"
                        />
                        <text
                          x={860 - MPAD.right - 4}
                          y={myPx(result.p10Threshold) - 4}
                          textAnchor="end"
                          fontFamily="JetBrains Mono"
                          fontSize="9"
                          fill="#dc2626"
                        >
                          10th %ile ({result.p10Threshold.toFixed(2)})
                        </text>
                      </>
                    )}
                    <polyline
                      fill="none"
                      stroke="#475569"
                      strokeWidth="1.6"
                      points={result.fossilPredictions
                        .filter((p) => p.minDC !== undefined)
                        .map((p) => `${mxPx(p.depth).toFixed(1)},${myPx(p.minDC ?? 0).toFixed(1)}`)
                        .join(' ')}
                    />
                    {result.fossilPredictions
                      .filter((p) => p.minDC !== undefined)
                      .map((p) => {
                        const col =
                          p.analogueQuality === 'Good'
                            ? '#16a34a'
                            : p.analogueQuality === 'Fair'
                            ? '#d97706'
                            : '#dc2626';
                        return (
                          <circle
                            key={p.sampleId}
                            cx={mxPx(p.depth)}
                            cy={myPx(p.minDC ?? 0)}
                            r={3.2}
                            fill={col}
                            stroke="#ffffff"
                            strokeWidth="0.9"
                          >
                            <title>
                              {p.depth} cm: MinDC = {(p.minDC ?? 0).toFixed(3)} ({p.analogueQuality})
                            </title>
                          </circle>
                        );
                      })}
                    {[0, 0.5, 1].map((t) => {
                      const dVal = fMinD + t * (fMaxD - fMinD);
                      const mVal = t * mdMax;
                      return (
                        <g key={t}>
                          <text
                            x={mxPx(dVal)}
                            y={MH - 20}
                            textAnchor="middle"
                            fontFamily="JetBrains Mono"
                            fontSize="9.5"
                            className="fill-slate-600 dark:fill-slate-400"
                          >
                            {Math.round(dVal)}
                          </text>
                          <text
                            x={MPAD.left - 6}
                            y={myPx(mVal) + 3}
                            textAnchor="end"
                            fontFamily="JetBrains Mono"
                            fontSize="9.5"
                            className="fill-slate-600 dark:fill-slate-400"
                          >
                            {mVal.toFixed(2)}
                          </text>
                        </g>
                      );
                    })}
                    <text
                      x={MPAD.left + (860 - MPAD.left - MPAD.right) / 2}
                      y={MH - 5}
                      textAnchor="middle"
                      fontSize="10"
                      className="fill-slate-700 dark:fill-slate-200"
                    >
                      Core Depth (cm)
                    </text>
                    <text
                      x={15}
                      y={MPAD.top + (MH - MPAD.top - MPAD.bottom) / 2}
                      transform={`rotate(-90, 15, ${MPAD.top + (MH - MPAD.top - MPAD.bottom) / 2})`}
                      textAnchor="middle"
                      fontSize="10"
                      className="fill-slate-700 dark:fill-slate-200"
                    >
                      MinDC (SCD)
                    </text>
                  </svg>
                </div>
              )}

              {result.timetrack &&
                result.timetrack.fossilTrajectory.length >= 2 &&
                (() => {
                  const tt = result.timetrack;
                  const TW = 860;
                  const TH = 280;
                  const TP = { top: 24, right: 32, bottom: 38, left: 54 };
                  const xsAll = [
                    ...tt.modernPoints.map((p) => p.axis1),
                    ...tt.fossilTrajectory.map((p) => p.axis1),
                  ];
                  const ysAll = [
                    ...tt.modernPoints.map((p) => p.axis2),
                    ...tt.fossilTrajectory.map((p) => p.axis2),
                  ];
                  const minX = Math.min(...xsAll);
                  const maxX = Math.max(...xsAll);
                  const minY = Math.min(...ysAll);
                  const maxY = Math.max(...ysAll);
                  const padX = Math.max(0.05, (maxX - minX) * 0.12);
                  const padY = Math.max(0.05, (maxY - minY) * 0.14);
                  const tx = (v: number) =>
                    TP.left +
                    ((v - (minX - padX)) / Math.max(1e-6, maxX - minX + 2 * padX)) *
                      (TW - TP.left - TP.right);
                  const ty = (v: number) =>
                    TP.top +
                    (TH - TP.top - TP.bottom) -
                    ((v - (minY - padY)) / Math.max(1e-6, maxY - minY + 2 * padY)) *
                      (TH - TP.top - TP.bottom);
                  const envMin = Math.min(...tt.modernPoints.map((m) => m.envValue));
                  const envMax = Math.max(...tt.modernPoints.map((m) => m.envValue));
                  const envSpan = Math.max(1e-6, envMax - envMin);
                  const colorForEnv = (val: number) => {
                    const t = Math.max(0, Math.min(1, (val - envMin) / envSpan));
                    const hue = Math.round(205 - t * 185);
                    return `hsl(${hue} 78% 50%)`;
                  };
                  const firstPt = tt.fossilTrajectory[0];
                  const lastPt = tt.fossilTrajectory[tt.fossilTrajectory.length - 1];
                  return (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                          <span>Analogue Timetrack: Passive Fossil Trajectory in Modern Space</span>
                          <InfoTip
                            title="Analogue Timetrack (Passive Hellinger PCA)"
                            text="Projects the fossil core chronologically (base → surface) passively onto the modern training-set Hellinger PCA space. Fossil levels tracking outside the modern cloud highlight no-analogue assemblages."
                          />
                        </h3>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            Modern sites colored by {selectedEnv?.label} ({envMin.toFixed(1)} →{' '}
                            {envMax.toFixed(1)} {selectedEnv?.unit})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              exportSvgChart(
                                timetrackSvgRef.current,
                                `${core.coreCode}_analogue_timetrack`,
                                'svg'
                              )
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            SVG
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              exportSvgChart(
                                timetrackSvgRef.current,
                                `${core.coreCode}_analogue_timetrack`,
                                'png'
                              )
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            PNG
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 dark:text-slate-400 mb-2">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="inline-block w-10 h-2 rounded-xs"
                            style={{
                              background: 'linear-gradient(90deg, hsl(205 78% 50%), hsl(20 78% 50%))',
                            }}
                          />
                          <span>Modern Sites (Low → High)</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-600" />
                          <span>Good Analogue</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-600" />
                          <span>Fair</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="inline-block w-2.5 h-2.5 rounded-full bg-rose-600" />
                          <span>Poor / No-Analogue</span>
                        </span>
                      </div>
                      <svg
                        ref={timetrackSvgRef}
                        viewBox={`0 0 ${TW} ${TH}`}
                        className="w-full h-auto max-h-[270px]"
                      >
                        <rect
                          x={TP.left}
                          y={TP.top}
                          width={TW - TP.left - TP.right}
                          height={TH - TP.top - TP.bottom}
                          className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                        />
                        {minX - padX < 0 && maxX + padX > 0 && (
                          <line
                            x1={tx(0)}
                            y1={TP.top}
                            x2={tx(0)}
                            y2={TH - TP.bottom}
                            stroke="#94a3b8"
                            strokeDasharray="3 3"
                            strokeWidth="0.8"
                          />
                        )}
                        {minY - padY < 0 && maxY + padY > 0 && (
                          <line
                            x1={TP.left}
                            y1={ty(0)}
                            x2={TW - TP.right}
                            y2={ty(0)}
                            stroke="#94a3b8"
                            strokeDasharray="3 3"
                            strokeWidth="0.8"
                          />
                        )}
                        {tt.modernPoints.map((mp, idx) => (
                          <circle
                            key={idx}
                            cx={tx(mp.axis1)}
                            cy={ty(mp.axis2)}
                            r={4}
                            fill={colorForEnv(mp.envValue)}
                            fillOpacity={0.55}
                            className="stroke-white dark:stroke-slate-950"
                            strokeWidth="0.8"
                          >
                            <title>
                              {mp.siteName}: {selectedEnv?.key}={mp.envValue.toFixed(2)}
                            </title>
                          </circle>
                        ))}
                        <polyline
                          fill="none"
                          stroke="#0f172a"
                          className="dark:stroke-slate-200"
                          strokeWidth="1.8"
                          points={tt.fossilTrajectory
                            .map((p) => `${tx(p.axis1).toFixed(1)},${ty(p.axis2).toFixed(1)}`)
                            .join(' ')}
                        />
                        {tt.fossilTrajectory.map((fp, idx) => {
                          const col =
                            fp.analogueQuality === 'Good'
                              ? '#16a34a'
                              : fp.analogueQuality === 'Fair'
                              ? '#d97706'
                              : '#dc2626';
                          return (
                            <circle
                              key={idx}
                              cx={tx(fp.axis1)}
                              cy={ty(fp.axis2)}
                              r={3.5}
                              fill={col}
                              className="stroke-white dark:stroke-slate-950"
                              strokeWidth="1"
                            >
                              <title>
                                {fp.depth} cm ({fp.age ?? '—'} BP) — Analogue: {fp.analogueQuality}
                              </title>
                            </circle>
                          );
                        })}
                        <text
                          x={tx(firstPt.axis1) + 6}
                          y={ty(firstPt.axis2) - 4}
                          fontFamily="JetBrains Mono"
                          fontSize="9.5"
                          fontWeight="600"
                          className="fill-slate-800 dark:fill-slate-100"
                        >
                          Base ({firstPt.depth} cm)
                        </text>
                        <text
                          x={tx(lastPt.axis1) + 6}
                          y={ty(lastPt.axis2) - 4}
                          fontFamily="JetBrains Mono"
                          fontSize="9.5"
                          fontWeight="600"
                          className="fill-sky-700 dark:fill-sky-400"
                        >
                          Top ({lastPt.depth} cm)
                        </text>
                        <text
                          x={TP.left + (TW - TP.left - TP.right) / 2}
                          y={TH - 10}
                          textAnchor="middle"
                          fontSize="10"
                          className="fill-slate-700 dark:fill-slate-200"
                        >
                          Modern Hellinger PCA Axis 1 ({tt.axis1VarPct.toFixed(1)}% var.)
                        </text>
                        <text
                          x={16}
                          y={TP.top + (TH - TP.top - TP.bottom) / 2}
                          transform={`rotate(-90, 16, ${TP.top + (TH - TP.top - TP.bottom) / 2})`}
                          textAnchor="middle"
                          fontSize="10"
                          className="fill-slate-700 dark:fill-slate-200"
                        >
                          Axis 2 ({tt.axis2VarPct.toFixed(1)}%)
                        </text>
                      </svg>
                    </div>
                  );
                })()}

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <span>Taxon Optima &amp; Tolerances (Hill&apos;s N2)</span>
                    <InfoTip text="Weighted-averaging environmental optimum and tolerance per taxon. Taxa with Hill's N2 < 5 have sparse training-set coverage." />
                  </h3>
                  <div className="max-h-64 overflow-y-auto">
                    <table className="w-full text-xs font-mono tabular-nums border-collapse">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-2.5 py-1.5 text-left">Taxon</th>
                          <th className="px-2.5 py-1.5 text-right">Occ</th>
                          <th className="px-2.5 py-1.5 text-right">Hill N2</th>
                          <th className="px-2.5 py-1.5 text-right">Optimum</th>
                          <th className="px-2.5 py-1.5 text-right">Tolerance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {result.speciesStats.map((sp) => (
                          <tr key={sp.taxonName} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                            <td className="px-2.5 py-1.5 font-sans italic text-slate-900 dark:text-slate-100">
                              {sp.taxonName}
                            </td>
                            <td className="px-2.5 py-1.5 text-right text-slate-600 dark:text-slate-400">
                              {sp.occurrences}
                            </td>
                            <td className="px-2.5 py-1.5 text-right text-slate-600 dark:text-slate-400">
                              {sp.hillN2.toFixed(1)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                              {sp.optimum.toFixed(2)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right text-slate-600 dark:text-slate-400">
                              ±{sp.tolerance.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
                    Sample-Specific Reconstructions &amp; Analogue Diagnostics
                  </h3>
                  <div className="max-h-64 overflow-y-auto">
                    <table className="w-full text-xs font-mono tabular-nums border-collapse">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-2.5 py-1.5 text-right">Depth</th>
                          <th className="px-2.5 py-1.5 text-right">Predicted</th>
                          <th className="px-2.5 py-1.5 text-right">±Error</th>
                          <th className="px-2.5 py-1.5 text-right">MinDC</th>
                          <th className="px-2.5 py-1.5 text-left">Analogue / Warning</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {result.fossilPredictions.map((fp) => (
                          <tr key={fp.sampleId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                            <td className="px-2.5 py-1.5 text-right text-slate-900 dark:text-slate-100">
                              {fp.depth} cm
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-semibold text-sky-700 dark:text-sky-400">
                              {fp.predicted.toFixed(2)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right text-slate-600 dark:text-slate-400">
                              ±{fp.error.toFixed(2)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right text-slate-600 dark:text-slate-400">
                              {fp.minDC?.toFixed(3) ?? '—'}
                            </td>
                            <td className="px-2.5 py-1.5 font-sans">
                              <span
                                className={
                                  fp.analogueQuality === 'Good'
                                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                    : fp.analogueQuality === 'Fair'
                                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                                    : 'text-rose-700 dark:text-rose-400 font-medium'
                                }
                              >
                                {fp.analogueQuality}
                              </span>
                              {fp.extrapolationWarning && (
                                <span className="text-[11px] text-rose-700 dark:text-rose-400 block">
                                  {fp.extrapolationWarning}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* RIGHT MAIN WORKSPACE FOR TAB 2 (Relative Sea Level / SWLI -> PME -> RSL) */}
          {studioTab === 'sealevel' && result && rslOutput && (() => {
            const slips = rslOutput.slips;
            const useAge =
              rslXAxis === 'age' && slips.filter((s) => s.ageCalBP !== null).length >= 2;
            const xVals = slips.map((s) => (useAge ? s.ageCalBP ?? 0 : s.depthCm));
            const minX = Math.min(...xVals);
            const maxX = Math.max(...xVals);
            const low2s = slips.map((s) => s.rslM - s.rslErr2SigmaM);
            const high2s = slips.map((s) => s.rslM + s.rslErr2SigmaM);
            const minY = Math.min(...low2s, -0.2);
            const maxY = Math.max(...high2s, 0.2);

            const SLW = 860;
            const SLH = 310;
            const SLP = { top: 24, right: 28, bottom: 42, left: 60 };
            // Plot oldest (max Age) on left -> youngest (min Age) on right when useAge is true
            const sxPx = (xVal: number) => {
              const span = Math.max(1e-6, maxX - minX);
              const t = useAge ? (maxX - xVal) / span : (xVal - minX) / span;
              return SLP.left + t * (SLW - SLP.left - SLP.right);
            };
            const syPx = (yVal: number) => {
              const span = Math.max(1e-6, maxY - minY);
              return (
                SLP.top +
                (SLH - SLP.top - SLP.bottom) -
                ((yVal - minY) / span) * (SLH - SLP.top - SLP.bottom)
              );
            };

            const orderedSlips = [...slips].sort((a, b) =>
              useAge ? (b.ageCalBP ?? 0) - (a.ageCalBP ?? 0) : a.depthCm - b.depthCm
            );

            const rateSlips = orderedSlips.filter((s) => s.rateMmYr !== null);
            const RH2 = 180;
            const RP2 = { top: 18, right: 28, bottom: 34, left: 60 };
            const rateVals = rateSlips.map((s) => s.rateMmYr ?? 0);
            const rMin = Math.min(0, ...rateVals) - 0.3;
            const rMax = Math.max(1.0, ...rateVals) + 0.3;
            const ryRate = (rVal: number) =>
              RP2.top +
              (RH2 - RP2.top - RP2.bottom) -
              ((rVal - rMin) / Math.max(1e-6, rMax - rMin)) * (RH2 - RP2.top - RP2.bottom);

            return (
              <div className="flex-1 flex flex-col gap-4 min-w-0">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Net RSL Change
                    </div>
                    <div className="text-lg font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                      {rslOutput.netRslChangeM >= 0 ? '+' : ''}
                      {rslOutput.netRslChangeM.toFixed(2)}{' '}
                      <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        m
                      </span>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Mean RSL Rate
                    </div>
                    <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {rslOutput.meanRateMmYr !== null ? rslOutput.meanRateMmYr.toFixed(2) : '—'}{' '}
                      <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        mm/yr
                      </span>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Recent Rate (Top)
                    </div>
                    <div className="text-lg font-mono font-semibold tabular-nums text-sky-700 dark:text-sky-400">
                      {rslOutput.recentRateMmYr !== null ? rslOutput.recentRateMmYr.toFixed(2) : '—'}{' '}
                      <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        mm/yr
                      </span>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tidal Range (MHHW−MLLW)
                    </div>
                    <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {rslOutput.tidalRangeM.toFixed(2)}{' '}
                      <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        m
                      </span>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Good Analogues
                    </div>
                    <div className="text-lg font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {rslOutput.goodAnaloguePct.toFixed(0)}%
                    </div>
                  </div>
                </div>

                {/* Relative Sea Level Curve */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                        Relative Sea Level (RSL) Curve with ±1σ &amp; ±2σ Propagated Uncertainty
                      </h3>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Transfer variable: <strong>{selectedEnv?.label}</strong> ({method}) → Paleo-Marsh Elevation (PME) → RSL (m relative to MSL)
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-950 rounded text-[11px]">
                        <button
                          type="button"
                          onClick={() => setRslXAxis('age')}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            rslXAxis === 'age'
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          Age (cal BP)
                        </button>
                        <button
                          type="button"
                          onClick={() => setRslXAxis('depth')}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            rslXAxis === 'depth'
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          Depth (cm)
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          exportSvgChart(rslSvgRef.current, `${core.coreCode}_RSL_curve`, 'svg')
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> SVG
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportSvgChart(rslSvgRef.current, `${core.coreCode}_RSL_curve`, 'png')
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <ImageDown className="w-3 h-3" /> PNG
                      </button>
                    </div>
                  </div>

                  <svg ref={rslSvgRef} viewBox={`0 0 ${SLW} ${SLH}`} className="w-full h-auto">
                    <rect
                      x={SLP.left}
                      y={SLP.top}
                      width={SLW - SLP.left - SLP.right}
                      height={SLH - SLP.top - SLP.bottom}
                      className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                    />
                    {minY < 0 && maxY > 0 && (
                      <line
                        x1={SLP.left}
                        y1={syPx(0)}
                        x2={SLW - SLP.right}
                        y2={syPx(0)}
                        stroke="#64748b"
                        strokeDasharray="4 4"
                        strokeWidth="1"
                      />
                    )}
                    {orderedSlips.length >= 2 && (
                      <>
                        {/* ±2σ envelope */}
                        <polygon
                          fill="#0d9488"
                          fillOpacity="0.12"
                          points={
                            orderedSlips
                              .map(
                                (s) =>
                                  `${sxPx(useAge ? s.ageCalBP ?? 0 : s.depthCm).toFixed(1)},${syPx(s.rslM + s.rslErr2SigmaM).toFixed(1)}`
                              )
                              .join(' ') +
                            ' ' +
                            [...orderedSlips]
                              .reverse()
                              .map(
                                (s) =>
                                  `${sxPx(useAge ? s.ageCalBP ?? 0 : s.depthCm).toFixed(1)},${syPx(s.rslM - s.rslErr2SigmaM).toFixed(1)}`
                              )
                              .join(' ')
                          }
                        />
                        {/* ±1σ envelope */}
                        <polygon
                          fill="#0d9488"
                          fillOpacity="0.24"
                          points={
                            orderedSlips
                              .map(
                                (s) =>
                                  `${sxPx(useAge ? s.ageCalBP ?? 0 : s.depthCm).toFixed(1)},${syPx(s.rslM + s.rslErr1SigmaM).toFixed(1)}`
                              )
                              .join(' ') +
                            ' ' +
                            [...orderedSlips]
                              .reverse()
                              .map(
                                (s) =>
                                  `${sxPx(useAge ? s.ageCalBP ?? 0 : s.depthCm).toFixed(1)},${syPx(s.rslM - s.rslErr1SigmaM).toFixed(1)}`
                              )
                              .join(' ')
                          }
                        />
                        <polyline
                          fill="none"
                          stroke="#0f766e"
                          strokeWidth="2.1"
                          points={orderedSlips
                            .map(
                              (s) =>
                                `${sxPx(useAge ? s.ageCalBP ?? 0 : s.depthCm).toFixed(1)},${syPx(s.rslM).toFixed(1)}`
                            )
                            .join(' ')}
                        />
                      </>
                    )}
                    {orderedSlips.map((s) => {
                      const cx = sxPx(useAge ? s.ageCalBP ?? 0 : s.depthCm);
                      const cy = syPx(s.rslM);
                      const col =
                        s.analogueQuality === 'Good'
                          ? '#16a34a'
                          : s.analogueQuality === 'Fair'
                          ? '#d97706'
                          : '#dc2626';
                      return (
                        <g key={s.sampleId}>
                          <line
                            x1={cx}
                            y1={syPx(s.rslM - s.rslErr1SigmaM)}
                            x2={cx}
                            y2={syPx(s.rslM + s.rslErr1SigmaM)}
                            stroke="#0f766e"
                            strokeOpacity="0.55"
                            strokeWidth="1.2"
                          />
                          <circle
                            cx={cx}
                            cy={cy}
                            r={3.5}
                            fill={col}
                            className="stroke-white dark:stroke-slate-950"
                            strokeWidth="1"
                          >
                            <title>
                              {s.depthCm} cm ({s.ageCalBP ?? '—'} BP): RSL = {s.rslM.toFixed(2)} ±{' '}
                              {s.rslErr1SigmaM.toFixed(2)} m | PME = {s.pmeM.toFixed(2)} m (
                              {s.indicativeZone}, {s.analogueQuality})
                            </title>
                          </circle>
                        </g>
                      );
                    })}
                    {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                      const xTick = useAge ? maxX - t * (maxX - minX) : minX + t * (maxX - minX);
                      const yTick = minY + t * (maxY - minY);
                      return (
                        <g key={t}>
                          <text
                            x={sxPx(xTick)}
                            y={SLH - 22}
                            textAnchor="middle"
                            fontFamily="JetBrains Mono"
                            fontSize="9.5"
                            className="fill-slate-600 dark:fill-slate-400"
                          >
                            {Math.round(xTick)}
                          </text>
                          <text
                            x={SLP.left - 6}
                            y={syPx(yTick) + 3}
                            textAnchor="end"
                            fontFamily="JetBrains Mono"
                            fontSize="9.5"
                            className="fill-slate-600 dark:fill-slate-400"
                          >
                            {yTick.toFixed(2)}
                          </text>
                        </g>
                      );
                    })}
                    <text
                      x={SLP.left + (SLW - SLP.left - SLP.right) / 2}
                      y={SLH - 6}
                      textAnchor="middle"
                      fontSize="10"
                      className="fill-slate-700 dark:fill-slate-200"
                    >
                      {useAge
                        ? 'Calibrated Age (cal yr BP · Oldest → Youngest)'
                        : 'Core Depth (cm · Top → Base)'}{' '}
                      — Shaded ±1σ / ±2σ Envelopes
                    </text>
                    <text
                      x={15}
                      y={SLP.top + (SLH - SLP.top - SLP.bottom) / 2}
                      transform={`rotate(-90, 15, ${SLP.top + (SLH - SLP.top - SLP.bottom) / 2})`}
                      textAnchor="middle"
                      fontSize="10"
                      className="fill-slate-700 dark:fill-slate-200"
                    >
                      Relative Sea Level (m MSL)
                    </text>
                  </svg>
                </div>

                {/* RSL Rate of Change Chart */}
                {rateSlips.length >= 2 && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                        Instantaneous Rate of Sea-Level Change (mm/yr)
                      </h3>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            exportSvgChart(
                              rslRateSvgRef.current,
                              `${core.coreCode}_RSL_rate`,
                              'svg'
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          SVG
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportSvgChart(
                              rslRateSvgRef.current,
                              `${core.coreCode}_RSL_rate`,
                              'png'
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          PNG
                        </button>
                      </div>
                    </div>
                    <svg ref={rslRateSvgRef} viewBox={`0 0 ${SLW} ${RH2}`} className="w-full h-auto max-h-[180px]">
                      <rect
                        x={RP2.left}
                        y={RP2.top}
                        width={SLW - RP2.left - RP2.right}
                        height={RH2 - RP2.top - RP2.bottom}
                        className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                      />
                      <line
                        x1={RP2.left}
                        y1={ryRate(0)}
                        x2={SLW - RP2.right}
                        y2={ryRate(0)}
                        stroke="#64748b"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                      {rateSlips.map((s) => {
                        const rate = s.rateMmYr ?? 0;
                        const x = sxPx(useAge ? s.ageCalBP ?? 0 : s.depthCm);
                        const y0 = ryRate(0);
                        const y1 = ryRate(rate);
                        return (
                          <g key={s.sampleId}>
                            <rect
                              x={x - 5}
                              y={Math.min(y0, y1)}
                              width={10}
                              height={Math.max(1.5, Math.abs(y1 - y0))}
                              fill={rate >= 0 ? '#0284c7' : '#d97706'}
                              fillOpacity="0.82"
                            >
                              <title>
                                {s.depthCm} cm ({s.ageCalBP ?? '—'} BP): {rate.toFixed(2)} mm/yr
                              </title>
                            </rect>
                          </g>
                        );
                      })}
                      {[rMin, 0, rMax].map((rv, i) => (
                        <text
                          key={i}
                          x={RP2.left - 6}
                          y={ryRate(rv) + 3}
                          textAnchor="end"
                          fontFamily="JetBrains Mono"
                          fontSize="9"
                          className="fill-slate-600 dark:fill-slate-400"
                        >
                          {rv.toFixed(1)}
                        </text>
                      ))}
                      <text
                        x={15}
                        y={RP2.top + (RH2 - RP2.top - RP2.bottom) / 2}
                        transform={`rotate(-90, 15, ${RP2.top + (RH2 - RP2.top - RP2.bottom) / 2})`}
                        textAnchor="middle"
                        fontSize="9.5"
                        className="fill-slate-700 dark:fill-slate-200"
                      >
                        mm / yr
                      </text>
                    </svg>
                  </div>
                )}

                {/* HOLSEA SLIP Table */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
                    Sea-Level Index Points (SLIPs) &amp; Indicative Meaning
                  </h3>
                  <div className="max-h-64 overflow-y-auto">
                    <table className="w-full text-xs font-mono tabular-nums border-collapse">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-2.5 py-1.5 text-right">Depth</th>
                          <th className="px-2.5 py-1.5 text-right">Age (BP)</th>
                          <th className="px-2.5 py-1.5 text-right">
                            {seaLevelDatum.trainingUnit === 'swli' ? 'SWLI' : 'Elev'}
                          </th>
                          <th className="px-2.5 py-1.5 text-right">PME (m)</th>
                          <th className="px-2.5 py-1.5 text-right">RSL ± 1σ (m)</th>
                          <th className="px-2.5 py-1.5 text-right">Rate (mm/yr)</th>
                          <th className="px-2.5 py-1.5 text-left">Indicative Marsh Zone</th>
                          <th className="px-2.5 py-1.5 text-left">Analogue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {slips.map((s) => (
                          <tr key={s.sampleId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                            <td className="px-2.5 py-1.5 text-right">{s.depthCm} cm</td>
                            <td className="px-2.5 py-1.5 text-right text-slate-600 dark:text-slate-400">
                              {s.ageCalBP ?? '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-right">
                              {s.swliOrRaw.toFixed(1)} ± {s.swliErr.toFixed(1)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right">
                              {s.pmeM.toFixed(2)} ± {s.pmeErrM.toFixed(2)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-semibold text-teal-700 dark:text-teal-400">
                              {s.rslM.toFixed(2)} ± {s.rslErr1SigmaM.toFixed(2)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right text-slate-600 dark:text-slate-400">
                              {s.rateMmYr !== null ? s.rateMmYr.toFixed(2) : '—'}
                            </td>
                            <td className="px-2.5 py-1.5 font-sans text-slate-800 dark:text-slate-200">
                              {s.indicativeZone}
                            </td>
                            <td className="px-2.5 py-1.5 font-sans">
                              <span
                                className={
                                  s.analogueQuality === 'Good'
                                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                    : s.analogueQuality === 'Fair'
                                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                                    : 'text-rose-700 dark:text-rose-400 font-medium'
                                }
                              >
                                {s.analogueQuality}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 3: PAST ENVIRONMENT SYNTHESIS */}
      {studioTab === 'environment' && (
        <div className="space-y-4">
          {/* DCA Statistical Advisory + Saved Reconstructions Manager */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                  Statistical Gradient Check (DCA)
                </h3>
                <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-400">
                  {envSynthesis.dcaAxis1SD.toFixed(2)} SD
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {envSynthesis.recommendedModelFamily === 'unimodal'
                  ? 'Axis 1 turnover ≥ 3.0 SD indicates strong unimodal species turnover along environmental gradients. Unimodal WA-PLS / WA models are statistically appropriate (Birks et al. 2012).'
                  : 'Axis 1 turnover < 3.0 SD indicates a short, monotonic gradient. Linear PLS or MAT analogues are statistically appropriate alongside qualitative ecological guilds.'}
              </p>

              <hr className="border-slate-200 dark:border-slate-800" />

              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                  Saved Curves on Diagram
                </h3>
                <button
                  type="button"
                  onClick={exportEnvironmentSynthesisCSV}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <Download className="w-3 h-3" /> Export Synthesis CSV
                </button>
              </div>
              {project.reconstructions.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No quantitative curves saved yet. Run a Transfer Function or Relative Sea Level model and save it to overlay multiple curves here and on the Stratigraphic Diagram.
                </p>
              ) : (
                <div className="space-y-1.5 text-xs max-h-56 overflow-y-auto">
                  {project.reconstructions.map((rec) => {
                    const checked =
                      rec.showOnDiagram ?? rec.id === project.activeReconstructionId;
                    return (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      >
                        <label className="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              onUpdateProject({
                                ...project,
                                reconstructions: project.reconstructions.map((r) =>
                                  r.id === rec.id ? { ...r, showOnDiagram: e.target.checked } : r
                                ),
                              })
                            }
                            className="w-4 h-4 accent-sky-600 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {rec.label} ({rec.unit})
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                              {rec.method} · R²={rec.r2.toFixed(2)} · RMSEP={rec.rmsep.toFixed(2)}
                            </div>
                          </div>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const nextRecs = project.reconstructions.filter((r) => r.id !== rec.id);
                            onUpdateProject({
                              ...project,
                              reconstructions: nextRecs,
                              activeReconstructionId:
                                project.activeReconstructionId === rec.id
                                  ? nextRecs[0]?.id ?? null
                                  : project.activeReconstructionId,
                            });
                          }}
                          className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0"
                          title="Remove curve"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Multi-Variable Normalized Paleoenvironmental Curve Overlay */}
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                    Multi-Variable Paleoenvironmental &amp; Sea-Level Trajectory (Standardized Z-Scores)
                  </h3>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Compares all saved quantitative reconstructions on a shared standardized scale (Z = (x − mean) / SD)
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      exportSvgChart(
                        multiEnvSvgRef.current,
                        `${core.coreCode}_multiproxy_environment`,
                        'svg'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    SVG
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportSvgChart(
                        multiEnvSvgRef.current,
                        `${core.coreCode}_multiproxy_environment`,
                        'png'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    PNG
                  </button>
                </div>
              </div>

              {project.reconstructions.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-xs text-slate-400">
                  Run a Transfer Function or Sea-Level reconstruction to compare environmental curves here.
                </div>
              ) : (() => {
                const MW = 680;
                const MH2 = 240;
                const MP2 = { top: 22, right: 24, bottom: 38, left: 50 };
                const palette = ['#0284c7', '#0f766e', '#d97706', '#7c3aed', '#be123c'];
                const allDepths = project.reconstructions.flatMap((r) => r.values.map((v) => v.depth));
                const dMin = Math.min(...allDepths);
                const dMax = Math.max(...allDepths);
                const mx = (d: number) =>
                  MP2.left + ((d - dMin) / Math.max(1e-6, dMax - dMin)) * (MW - MP2.left - MP2.right);
                const my = (z: number) =>
                  MP2.top +
                  (MH2 - MP2.top - MP2.bottom) -
                  ((z + 3) / 6) * (MH2 - MP2.top - MP2.bottom);

                return (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-3 text-[11px]">
                      {project.reconstructions.map((rec, idx) => (
                        <span key={rec.id} className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                          <span
                            className="inline-block w-3 h-0.5"
                            style={{ backgroundColor: palette[idx % palette.length] }}
                          />
                          <span>
                            {rec.label} ({rec.unit})
                          </span>
                        </span>
                      ))}
                    </div>
                    <svg ref={multiEnvSvgRef} viewBox={`0 0 ${MW} ${MH2}`} className="w-full h-auto">
                      <rect
                        x={MP2.left}
                        y={MP2.top}
                        width={MW - MP2.left - MP2.right}
                        height={MH2 - MP2.top - MP2.bottom}
                        className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                      />
                      <line
                        x1={MP2.left}
                        y1={my(0)}
                        x2={MW - MP2.right}
                        y2={my(0)}
                        stroke="#94a3b8"
                        strokeDasharray="4 4"
                        strokeWidth="1"
                      />
                      {project.reconstructions.map((rec, idx) => {
                        const vals = rec.values.map((v) => v.predicted);
                        const mean = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
                        const sd = Math.max(
                          1e-6,
                          Math.sqrt(
                            vals.reduce((a, v) => a + (v - mean) * (v - mean), 0) /
                              Math.max(1, vals.length)
                          )
                        );
                        const pts = rec.values
                          .map((v) => {
                            const z = Math.max(-2.9, Math.min(2.9, (v.predicted - mean) / sd));
                            return `${mx(v.depth).toFixed(1)},${my(z).toFixed(1)}`;
                          })
                          .join(' ');
                        return (
                          <polyline
                            key={rec.id}
                            fill="none"
                            stroke={palette[idx % palette.length]}
                            strokeWidth="2"
                            points={pts}
                          />
                        );
                      })}
                      {[-2, 0, 2].map((z) => (
                        <text
                          key={z}
                          x={MP2.left - 6}
                          y={my(z) + 3}
                          textAnchor="end"
                          fontFamily="JetBrains Mono"
                          fontSize="9"
                          className="fill-slate-600 dark:fill-slate-400"
                        >
                          {z > 0 ? `+${z}σ` : `${z}σ`}
                        </text>
                      ))}
                      {[0, 0.5, 1].map((t) => {
                        const dVal = dMin + t * (dMax - dMin);
                        return (
                          <text
                            key={t}
                            x={mx(dVal)}
                            y={MH2 - 20}
                            textAnchor="middle"
                            fontFamily="JetBrains Mono"
                            fontSize="9.5"
                            className="fill-slate-600 dark:fill-slate-400"
                          >
                            {Math.round(dVal)} cm
                          </text>
                        );
                      })}
                      <text
                        x={MP2.left + (MW - MP2.left - MP2.right) / 2}
                        y={MH2 - 5}
                        textAnchor="middle"
                        fontSize="10"
                        className="fill-slate-700 dark:fill-slate-200"
                      >
                        Core Depth (cm)
                      </text>
                    </svg>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Ecological Guild Trajectory */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                  Ecological Guild Composition Downcore ({core.proxyType})
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tracks broad habitat and environmental regime shifts directly from taxon assemblages
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    exportSvgChart(guildSvgRef.current, `${core.coreCode}_ecological_guilds`, 'svg')
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  SVG
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportSvgChart(guildSvgRef.current, `${core.coreCode}_ecological_guilds`, 'png')
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  PNG
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 text-[11px] mb-2">
              {envSynthesis.guildNames.map((g) => (
                <span key={g} className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-xs"
                    style={{ backgroundColor: envSynthesis.guildColors[g] ?? '#64748b' }}
                  />
                  <span>{g}</span>
                </span>
              ))}
            </div>

            {envSynthesis.sampleGuilds.length > 0 && (() => {
              const GW = 860;
              const GH = 200;
              const GP = { top: 14, right: 20, bottom: 34, left: 48 };
              const rows = envSynthesis.sampleGuilds;
              const gMinD = rows[0].depth;
              const gMaxD = rows[rows.length - 1].depth;
              const gx = (d: number) =>
                GP.left + ((d - gMinD) / Math.max(1e-6, gMaxD - gMinD)) * (GW - GP.left - GP.right);
              const gy = (pct: number) =>
                GP.top + (GH - GP.top - GP.bottom) - (pct / 100) * (GH - GP.top - GP.bottom);

              const cumulativeBands = envSynthesis.guildNames.map((g, gi) => {
                const tops = rows.map((r) => {
                  let s = 0;
                  for (let k = 0; k <= gi; k++) s += r.guilds[envSynthesis.guildNames[k]] ?? 0;
                  return Math.min(100, s);
                });
                const bots = rows.map((r) => {
                  let s = 0;
                  for (let k = 0; k < gi; k++) s += r.guilds[envSynthesis.guildNames[k]] ?? 0;
                  return Math.min(100, s);
                });
                const polyPts =
                  rows.map((r, i) => `${gx(r.depth).toFixed(1)},${gy(tops[i]).toFixed(1)}`).join(' ') +
                  ' ' +
                  [...rows]
                    .reverse()
                    .map(
                      (r, i) =>
                        `${gx(r.depth).toFixed(1)},${gy(bots[rows.length - 1 - i]).toFixed(1)}`
                    )
                    .join(' ');
                return { g, polyPts };
              });

              return (
                <svg ref={guildSvgRef} viewBox={`0 0 ${GW} ${GH}`} className="w-full h-auto max-h-[210px]">
                  <rect
                    x={GP.left}
                    y={GP.top}
                    width={GW - GP.left - GP.right}
                    height={GH - GP.top - GP.bottom}
                    className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                  />
                  {cumulativeBands.map((b) => (
                    <polygon
                      key={b.g}
                      points={b.polyPts}
                      fill={envSynthesis.guildColors[b.g] ?? '#64748b'}
                      fillOpacity="0.82"
                    />
                  ))}
                  {[0, 50, 100].map((v) => (
                    <text
                      key={v}
                      x={GP.left - 6}
                      y={gy(v) + 3}
                      textAnchor="end"
                      fontFamily="JetBrains Mono"
                      fontSize="9"
                      className="fill-slate-600 dark:fill-slate-400"
                    >
                      {v}%
                    </text>
                  ))}
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                    const dVal = gMinD + t * (gMaxD - gMinD);
                    return (
                      <text
                        key={t}
                        x={gx(dVal)}
                        y={GH - 16}
                        textAnchor="middle"
                        fontFamily="JetBrains Mono"
                        fontSize="9.5"
                        className="fill-slate-600 dark:fill-slate-400"
                      >
                        {Math.round(dVal)} cm
                      </text>
                    );
                  })}
                </svg>
              );
            })()}
          </div>

          {/* Zone Paleoenvironmental Summary Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
              Paleoenvironmental Phase Summary by Stratigraphic Zone
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-1.5 text-left">Zone</th>
                    <th className="px-3 py-1.5 text-left">Depth / Age</th>
                    <th className="px-3 py-1.5 text-right">Shannon H&apos;</th>
                    <th className="px-3 py-1.5 text-left">Dominant Taxa</th>
                    <th className="px-3 py-1.5 text-left">Environmental Interpretation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {envSynthesis.zoneSummaries.map((z) => (
                    <tr key={z.zoneLabel} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {z.zoneLabel}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {z.topDepth}–{z.bottomDepth} cm · {z.ageRange}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300">
                        {z.meanShannonH.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 italic text-slate-700 dark:text-slate-300">
                        {z.dominantTaxa.join(', ')}
                      </td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                        {z.interpretation}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: GEOCHEMISTRY, STABLE ISOTOPES & BIOMARKER PALEOCALIBRATION */}
      {studioTab === 'geochem' && (
        <div className="flex flex-col lg:flex-row gap-4">
          <aside className="w-full lg:w-[320px] shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4 text-xs">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <span>Core Proxy Variable</span>
                <InfoTip text="Pick any geochemical, isotope, or biomarker column from the active core (e.g. δ18O, Mg/Ca, U^K'_37, TEX86, or XRF Ti/Ca)." />
              </h3>
              <select
                value={geoTaxonId}
                onChange={(e) => selectGeochemTaxon(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 font-medium text-slate-800 dark:text-slate-200"
              >
                {core.taxa.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.unit || t.group})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
                Calibration Equation
              </h3>
              <div className="space-y-1.5">
                {GEOCHEM_MODELS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setGeoModelId(m.id);
                      setGeoWaterD18O(m.defaultWaterD18O);
                      setGeoExpA(m.defaultExpA);
                      setGeoExpB(m.defaultExpB);
                      setGeoMeasErr(m.defaultMeasErr);
                      setGeoCalRmse(m.defaultRmse);
                    }}
                    className={`w-full text-left px-3 py-2 rounded border transition-colors cursor-pointer ${
                      geoModelId === m.id
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-950 dark:text-amber-100 font-semibold'
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div>{m.label}</div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      {m.equationText}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded space-y-2">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Equation Parameters
              </div>
              {geoModelId.startsWith('d18o_') && (
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                    Water δ18O_sw (‰ VSMOW)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={geoWaterD18O}
                    onChange={(e) => setGeoWaterD18O(Number(e.target.value) || 0)}
                    className="w-full px-2 py-1 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                  />
                </div>
              )}
              {geoModelId === 'mgca_anand' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Exp Slope A
                    </label>
                    <input
                      type="number"
                      step="0.005"
                      value={geoExpA}
                      onChange={(e) => setGeoExpA(Number(e.target.value) || 0.09)}
                      className="w-full px-2 py-1 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Pre-exp B
                    </label>
                    <input
                      type="number"
                      step="0.02"
                      value={geoExpB}
                      onChange={(e) => setGeoExpB(Number(e.target.value) || 0.38)}
                      className="w-full px-2 py-1 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
              )}
              {geoModelId === 'linear_custom' && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Slope m
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={geoSlope}
                      onChange={(e) => setGeoSlope(Number(e.target.value) || 0)}
                      className="w-full px-2 py-1 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Intercept c
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={geoIntercept}
                      onChange={(e) => setGeoIntercept(Number(e.target.value) || 0)}
                      className="w-full px-2 py-1 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Output Unit
                    </label>
                    <input
                      type="text"
                      value={geoCustomUnit}
                      onChange={(e) => setGeoCustomUnit(e.target.value)}
                      className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                    Analytical ±1σ
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={geoMeasErr}
                    onChange={(e) => setGeoMeasErr(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2 py-1 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                    Calibration RMSE
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={geoCalRmse}
                    onChange={(e) => setGeoCalRmse(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2 py-1 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                {selectedGeoModel.description}
              </p>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={saveGeochemToDiagram}
                disabled={!geochemResult || geochemResult.points.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
              >
                {geoSavedFlash ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Saved &amp; Plotted
                  </>
                ) : (
                  <>
                    <Layers className="w-4 h-4" />
                    Plot on Stratigraphic Diagram
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={exportGeochemCSV}
                disabled={!geochemResult || geochemResult.points.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Calibration CSV
              </button>
            </div>
          </aside>

          <div className="flex-1 flex flex-col gap-4 min-w-0">
            {geochemResult && geochemResult.points.length > 0 ? (() => {
              const pts = geochemResult.points;
              const unit = geoModelId === 'linear_custom' ? geoCustomUnit : geochemResult.unit;
              const useAge = geoXAxis === 'age' && pts.filter((p) => p.age !== null).length >= 2;
              const xVals = pts.map((p) => (useAge ? p.age ?? 0 : p.depth));
              const minX = Math.min(...xVals);
              const maxX = Math.max(...xVals);
              const minY = Math.min(...pts.map((p) => p.predicted - p.error));
              const maxY = Math.max(...pts.map((p) => p.predicted + p.error));
              const GW = 840;
              const GH = 300;
              const GP = { top: 24, right: 28, bottom: 42, left: 56 };
              const gx = (v: number) => {
                const span = Math.max(1e-6, maxX - minX);
                const t = useAge ? (maxX - v) / span : (v - minX) / span;
                return GP.left + t * (GW - GP.left - GP.right);
              };
              const gy = (v: number) =>
                GP.top + (GH - GP.top - GP.bottom) - ((v - minY) / Math.max(1e-6, maxY - minY)) * (GH - GP.top - GP.bottom);
              const ordered = [...pts].sort((a, b) =>
                useAge ? (b.age ?? 0) - (a.age ?? 0) : a.depth - b.depth
              );

              return (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Mean Value</div>
                      <div className="text-lg font-mono font-semibold tabular-nums text-sky-700 dark:text-sky-400">
                        {geochemResult.meanPred.toFixed(2)} {unit}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Range (Min–Max)</div>
                      <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {geochemResult.minPred.toFixed(1)}–{geochemResult.maxPred.toFixed(1)} {unit}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Valid Levels</div>
                      <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {pts.length}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Propagated ±1σ</div>
                      <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        ±{pts[0].error.toFixed(2)} {unit}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div>
                        <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                          {selectedGeoTaxon?.name} — {selectedGeoModel.label}
                        </h3>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {selectedGeoModel.citation} · Shaded ±1σ uncertainty
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-950 rounded text-[11px]">
                          <button
                            type="button"
                            onClick={() => setGeoXAxis('age')}
                            className={`px-2 py-0.5 rounded cursor-pointer ${
                              geoXAxis === 'age'
                                ? 'bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-slate-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            Age
                          </button>
                          <button
                            type="button"
                            onClick={() => setGeoXAxis('depth')}
                            className={`px-2 py-0.5 rounded cursor-pointer ${
                              geoXAxis === 'depth'
                                ? 'bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-slate-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            Depth
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            exportSvgChart(
                              geochemSvgRef.current,
                              `${core.coreCode}_${geoModelId}_reconstruction`,
                              'svg'
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          <Download className="w-3 h-3" /> SVG
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportSvgChart(
                              geochemSvgRef.current,
                              `${core.coreCode}_${geoModelId}_reconstruction`,
                              'png'
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          <ImageDown className="w-3 h-3" /> PNG
                        </button>
                      </div>
                    </div>

                    <svg ref={geochemSvgRef} viewBox={`0 0 ${GW} ${GH}`} className="w-full h-auto">
                      <rect
                        x={GP.left}
                        y={GP.top}
                        width={GW - GP.left - GP.right}
                        height={GH - GP.top - GP.bottom}
                        className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                      />
                      {ordered.length >= 2 && (
                        <>
                          <polygon
                            fill="#0284c7"
                            fillOpacity="0.16"
                            points={
                              ordered
                                .map((p) => `${gx(useAge ? p.age ?? 0 : p.depth).toFixed(1)},${gy(p.predicted + p.error).toFixed(1)}`)
                                .join(' ') +
                              ' ' +
                              [...ordered]
                                .reverse()
                                .map((p) => `${gx(useAge ? p.age ?? 0 : p.depth).toFixed(1)},${gy(p.predicted - p.error).toFixed(1)}`)
                                .join(' ')
                            }
                          />
                          <polyline
                            fill="none"
                            stroke="#0284c7"
                            strokeWidth="2.1"
                            points={ordered
                              .map((p) => `${gx(useAge ? p.age ?? 0 : p.depth).toFixed(1)},${gy(p.predicted).toFixed(1)}`)
                              .join(' ')}
                          />
                        </>
                      )}
                      {ordered.map((p) => (
                        <circle
                          key={p.sampleId}
                          cx={gx(useAge ? p.age ?? 0 : p.depth)}
                          cy={gy(p.predicted)}
                          r={3.2}
                          fill="#0369a1"
                          className="stroke-white dark:stroke-slate-950"
                          strokeWidth="1"
                        >
                          <title>
                            {p.depth} cm ({p.age ?? '—'} BP): Raw={p.rawValue} → {p.predicted.toFixed(2)} ± {p.error.toFixed(2)} {unit}
                          </title>
                        </circle>
                      ))}
                      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                        const xt = useAge ? maxX - t * (maxX - minX) : minX + t * (maxX - minX);
                        const yt = minY + t * (maxY - minY);
                        return (
                          <g key={t}>
                            <text
                              x={gx(xt)}
                              y={GH - 22}
                              textAnchor="middle"
                              fontFamily="JetBrains Mono"
                              fontSize="9.5"
                              className="fill-slate-600 dark:fill-slate-400"
                            >
                              {Math.round(xt)}
                            </text>
                            <text
                              x={GP.left - 6}
                              y={gy(yt) + 3}
                              textAnchor="end"
                              fontFamily="JetBrains Mono"
                              fontSize="9.5"
                              className="fill-slate-600 dark:fill-slate-400"
                            >
                              {yt.toFixed(1)}
                            </text>
                          </g>
                        );
                      })}
                      <text
                        x={GP.left + (GW - GP.left - GP.right) / 2}
                        y={GH - 6}
                        textAnchor="middle"
                        fontSize="10"
                        className="fill-slate-700 dark:fill-slate-200"
                      >
                        {useAge ? 'Calibrated Age (cal yr BP · Oldest → Youngest)' : 'Depth (cm)'}
                      </text>
                      <text
                        x={15}
                        y={GP.top + (GH - GP.top - GP.bottom) / 2}
                        transform={`rotate(-90, 15, ${GP.top + (GH - GP.top - GP.bottom) / 2})`}
                        textAnchor="middle"
                        fontSize="10"
                        className="fill-slate-700 dark:fill-slate-200"
                      >
                        Reconstructed ({unit})
                      </text>
                    </svg>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
                      Sample-Level Calibration Output
                    </h3>
                    <div className="max-h-56 overflow-y-auto">
                      <table className="w-full text-xs font-mono tabular-nums border-collapse">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-1.5 text-right">Depth</th>
                            <th className="px-3 py-1.5 text-right">Age (BP)</th>
                            <th className="px-3 py-1.5 text-right">Raw Proxy</th>
                            <th className="px-3 py-1.5 text-right">Reconstructed ({unit})</th>
                            <th className="px-3 py-1.5 text-right">±1σ Error</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {pts.map((p) => (
                            <tr key={p.sampleId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                              <td className="px-3 py-1.5 text-right">{p.depth} cm</td>
                              <td className="px-3 py-1.5 text-right text-slate-500">{p.age ?? '—'}</td>
                              <td className="px-3 py-1.5 text-right">{p.rawValue.toFixed(3)}</td>
                              <td className="px-3 py-1.5 text-right font-semibold text-sky-700 dark:text-sky-400">
                                {p.predicted.toFixed(2)}
                              </td>
                              <td className="px-3 py-1.5 text-right text-slate-500">±{p.error.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              );
            })() : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-12 text-center text-xs text-slate-500 dark:text-slate-400">
                No valid non-missing values found for the selected variable. Pick another column or import your geochemistry table via <strong>Import Excel Core</strong>.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: POLLEN BIOMIZATION (PRENTICE ET AL. 1996) */}
      {studioTab === 'biomization' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Matched Pollen Taxa</div>
              <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {biomeResult.matchedTaxaCount}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Dominant Biome</div>
              <div className="text-sm font-semibold text-lime-700 dark:text-lime-400 truncate mt-1">
                {biomeResult.dominantSummary[0]?.name ?? 'No pollen PFT match'}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Mean Forest Index</div>
              <div className="text-lg font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                {(
                  biomeResult.samples.reduce((a, b) => a + b.arborealIndexPct, 0) /
                  Math.max(1, biomeResult.samples.length)
                ).toFixed(1)}%
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={saveBiomeIndexToDiagram}
                disabled={biomeResult.matchedTaxaCount === 0}
                className="w-full px-3 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
              >
                {biomeSavedFlash ? 'Forest Index Plotted' : 'Plot Forest Index'}
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                  <span>Pollen Biome Affinity Scores (Prentice et al. 1996 / Peyron et al. 1998)</span>
                  <InfoTip text="Assigns pollen taxa to Plant Functional Types and sums √(abundance% − 0.5%) above the universal 0.5% noise threshold to score 8 Quaternary biomes." />
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={exportBiomizationCSV}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Download className="w-3 h-3" /> CSV
                </button>
                <button
                  type="button"
                  onClick={() => exportSvgChart(biomeSvgRef.current, `${core.coreCode}_biomization`, 'svg')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  SVG
                </button>
                <button
                  type="button"
                  onClick={() => exportSvgChart(biomeSvgRef.current, `${core.coreCode}_biomization`, 'png')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  PNG
                </button>
              </div>
            </div>

            {biomeResult.matchedTaxaCount === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Pollen Biomization works on terrestrial pollen cores (e.g. Loch Maree Holocene Study or your own Betula / Pinus / Quercus / Artemisia pollen table).
              </div>
            ) : (() => {
              const rows = biomeResult.samples;
              const BW = 860;
              const BH = 250;
              const BP = { top: 20, right: 24, bottom: 38, left: 50 };
              const minD = rows[0].depth;
              const maxD = rows[rows.length - 1].depth;
              const bx = (d: number) =>
                BP.left + ((d - minD) / Math.max(1e-6, maxD - minD)) * (BW - BP.left - BP.right);
              const maxScore = Math.max(
                10,
                ...rows.flatMap((r) => BIOME_CATALOG.map((b) => r.scores[b.code]))
              );
              const by = (s: number) =>
                BP.top + (BH - BP.top - BP.bottom) - (s / maxScore) * (BH - BP.top - BP.bottom);

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-3 text-[11px]">
                    {BIOME_CATALOG.map((b) => (
                      <span key={b.code} className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                        <span className="inline-block w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: b.color }} />
                        <span>{b.code}: {b.name}</span>
                      </span>
                    ))}
                  </div>
                  <svg ref={biomeSvgRef} viewBox={`0 0 ${BW} ${BH}`} className="w-full h-auto">
                    <rect
                      x={BP.left}
                      y={BP.top}
                      width={BW - BP.left - BP.right}
                      height={BH - BP.top - BP.bottom}
                      className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                    />
                    {BIOME_CATALOG.map((b) => (
                      <polyline
                        key={b.code}
                        fill="none"
                        stroke={b.color}
                        strokeWidth="1.9"
                        points={rows.map((r) => `${bx(r.depth).toFixed(1)},${by(r.scores[b.code]).toFixed(1)}`).join(' ')}
                      />
                    ))}
                    {[0, 0.5, 1].map((t) => {
                      const d = minD + t * (maxD - minD);
                      const sc = t * maxScore;
                      return (
                        <g key={t}>
                          <text
                            x={bx(d)}
                            y={BH - 18}
                            textAnchor="middle"
                            fontFamily="JetBrains Mono"
                            fontSize="9.5"
                            className="fill-slate-600 dark:fill-slate-400"
                          >
                            {Math.round(d)} cm
                          </text>
                          <text
                            x={BP.left - 6}
                            y={by(sc) + 3}
                            textAnchor="end"
                            fontFamily="JetBrains Mono"
                            fontSize="9.5"
                            className="fill-slate-600 dark:fill-slate-400"
                          >
                            {sc.toFixed(0)}
                          </text>
                        </g>
                      );
                    })}
                    <text
                      x={15}
                      y={BP.top + (BH - BP.top - BP.bottom) / 2}
                      transform={`rotate(-90, 15, ${BP.top + (BH - BP.top - BP.bottom) / 2})`}
                      textAnchor="middle"
                      fontSize="10"
                      className="fill-slate-700 dark:fill-slate-200"
                    >
                      Biome Affinity Score
                    </text>
                  </svg>
                </div>
              );
            })()}
          </div>

          {biomeResult.matchedTaxaCount > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
                Downcore Dominant Biome Classification
              </h3>
              <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-xs font-mono tabular-nums border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-2.5 py-1.5 text-right">Depth</th>
                      <th className="px-2.5 py-1.5 text-right">Age (BP)</th>
                      <th className="px-2.5 py-1.5 text-left">Dominant Biome</th>
                      <th className="px-2.5 py-1.5 text-right">Forest Index</th>
                      <th className="px-2.5 py-1.5 text-right">TUND</th>
                      <th className="px-2.5 py-1.5 text-right">TAIG</th>
                      <th className="px-2.5 py-1.5 text-right">TEMF</th>
                      <th className="px-2.5 py-1.5 text-right">STEP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {biomeResult.samples.map((s) => (
                      <tr key={s.sampleId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-2.5 py-1.5 text-right">{s.depth} cm</td>
                        <td className="px-2.5 py-1.5 text-right text-slate-500">{s.age ?? '—'}</td>
                        <td className="px-2.5 py-1.5 font-sans font-semibold text-slate-900 dark:text-slate-100">
                          {s.dominantBiome} — {s.dominantBiomeName}
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-emerald-700 dark:text-emerald-400">
                          {s.arborealIndexPct.toFixed(1)}%
                        </td>
                        <td className="px-2.5 py-1.5 text-right">{s.scores.TUND.toFixed(1)}</td>
                        <td className="px-2.5 py-1.5 text-right">{s.scores.TAIG.toFixed(1)}</td>
                        <td className="px-2.5 py-1.5 text-right">{s.scores.TEMF.toFixed(1)}</td>
                        <td className="px-2.5 py-1.5 text-right">{s.scores.STEP.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <SpreadsheetImportModal
        open={importModalOpen}
        initialTarget={importTarget}
        project={project}
        core={core}
        onClose={() => setImportModalOpen(false)}
        onApplyCoreImport={handleApplyCoreImport}
        onApplyModernImport={handleApplyModernImport}
      />

      <RScriptModal
        open={rModalOpen}
        onClose={() => setRModalOpen(false)}
        title={`Reproducible R Script (${rScriptMode})`}
        subtitle="Optional CRAN workflow script (rioja, analogue, vegan, ggplot2) matching your active model parameters."
        filename={`${core.coreCode || 'core'}_${rScriptMode}.R`}
        code={rScriptCode}
      />
    </div>
  );
};
