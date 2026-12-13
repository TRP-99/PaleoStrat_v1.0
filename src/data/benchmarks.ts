import {
  CoreDataset,
  CoreSample,
  DiagramPage,
  ModernSite,
  ResearchProject,
  SavedReconstruction,
  SeaLevelDatumConfig,
  TaxonGroup,
  TaxonMeta,
} from '../types/paleo';
import { runTransferFunction } from '../engines/transferFunctions';
import {
  buildSeaLevelSavedReconstructions,
  computeGeochemPaleocalibration,
  computeSeaLevelReconstruction,
} from '../engines/paleoReconstruction';

export const GROUP_COLORS: Record<TaxonGroup, string> = {
  Trees: '#15803d',
  Shrubs: '#0d9488',
  Herbs: '#d97706',
  Aquatics: '#0284c7',
  Spores: '#65a30d',
  Diatoms: '#0369a1',
  Chironomids: '#7c3aed',
  Foraminifera: '#0f766e',
  Ostracods: '#b45309',
  'Testate Amoebae': '#4f46e5',
  Cladocera: '#0891b2',
  Macrofossils: '#4d7c0f',
  Charcoal: '#991b1b',
  Geochemistry: '#475569',
  Other: '#64748b',
};

function gauss(x: number, mu: number, sigma: number): number {
  return Math.exp(-0.5 * Math.pow((x - mu) / sigma, 2));
}

function defaultDiagramPage(id: string, name: string, showSummary: boolean, overlayCoreIds: string[] = []): DiagramPage {
  return {
    id,
    name,
    yAxisMode: 'depth',
    scaleMode: 'percentage',
    uniformScale: false,
    reverseY: false,
    showExaggeration: true,
    showLithology: true,
    showDates: true,
    showSummary,
    showLOI: true,
    showConiss: true,
    showZones: true,
    showAnalogueMinDC: true,
    smoothingWindow: 1,
    labelAngle: 45,
    pageSize: 'auto',
    overlayCoreIds,
  };
}

function buildQuickReconstruction(params: {
  id: string;
  label: string;
  envVar: string;
  unit: string;
  modernSites: ModernSite[];
  core: CoreDataset;
  components?: number;
}): SavedReconstruction {
  const res = runTransferFunction({
    modernSites: params.modernSites,
    fossilSamples: params.core.samples,
    taxa: params.core.taxa,
    envVar: params.envVar,
    envUnit: params.unit,
    method: 'WAPLS',
    cvMode: 'LOO',
    components: params.components ?? 2,
    bootstrapCycles: 25,
  });
  return {
    id: params.id,
    label: params.label,
    envVar: params.envVar,
    unit: params.unit,
    method: `WAPLS C${params.components ?? 2}`,
    rmsep: res.cvRMSEP,
    r2: res.cvR2,
    p5Threshold: res.p5Threshold,
    p10Threshold: res.p10Threshold,
    kind: 'env',
    showOnDiagram: true,
    values: res.fossilPredictions.map((fp) => ({
      depth: fp.depth,
      predicted: fp.predicted,
      error: fp.error,
      minDC: fp.minDC,
    })),
  };
}

/**
 * Benchmark 1: Loch Maree Holocene Multi-Proxy Research Project (Pollen Core + Independent Micro-Charcoal/Geochem Core)
 */
export function createLochMareeBenchmark(): ResearchProject {
  const now = new Date().toISOString();
  const taxaDefs: {
    id: string;
    code: string;
    name: string;
    group: TaxonGroup;
    includeInSum: boolean;
    exaggeration: number;
  }[] = [
    { id: 'betula', code: 'BET', name: 'Betula', group: 'Trees', includeInSum: true, exaggeration: 1 },
    { id: 'pinus', code: 'PIN', name: 'Pinus sylvestris', group: 'Trees', includeInSum: true, exaggeration: 1 },
    { id: 'ulmus', code: 'ULM', name: 'Ulmus', group: 'Trees', includeInSum: true, exaggeration: 5 },
    { id: 'quercus', code: 'QUE', name: 'Quercus', group: 'Trees', includeInSum: true, exaggeration: 1 },
    { id: 'alnus', code: 'ALN', name: 'Alnus glutinosa', group: 'Trees', includeInSum: true, exaggeration: 1 },
    { id: 'corylus', code: 'COR', name: 'Corylus avellana', group: 'Shrubs', includeInSum: true, exaggeration: 1 },
    { id: 'salix', code: 'SAL', name: 'Salix', group: 'Shrubs', includeInSum: true, exaggeration: 5 },
    { id: 'calluna', code: 'CAL', name: 'Calluna vulgaris', group: 'Shrubs', includeInSum: true, exaggeration: 1 },
    { id: 'empetrum', code: 'EMP', name: 'Empetrum nigrum', group: 'Shrubs', includeInSum: true, exaggeration: 5 },
    { id: 'poaceae', code: 'POA', name: 'Poaceae', group: 'Herbs', includeInSum: true, exaggeration: 1 },
    { id: 'cyperaceae', code: 'CYP', name: 'Cyperaceae', group: 'Herbs', includeInSum: true, exaggeration: 1 },
    { id: 'artemisia', code: 'ART', name: 'Artemisia', group: 'Herbs', includeInSum: true, exaggeration: 5 },
    { id: 'plantago', code: 'PLA', name: 'Plantago lanceolata', group: 'Herbs', includeInSum: true, exaggeration: 5 },
    { id: 'rumex', code: 'RUM', name: 'Rumex acetosa', group: 'Herbs', includeInSum: true, exaggeration: 5 },
    { id: 'sphagnum', code: 'SPH', name: 'Sphagnum', group: 'Spores', includeInSum: false, exaggeration: 5 },
    { id: 'pteridium', code: 'PTE', name: 'Pteridium aquilinum', group: 'Spores', includeInSum: false, exaggeration: 5 },
    { id: 'potamogeton', code: 'POT', name: 'Potamogeton', group: 'Aquatics', includeInSum: false, exaggeration: 5 },
  ];

  const taxa: TaxonMeta[] = taxaDefs.map((t) => ({
    ...t,
    unit: 'grains',
    color: GROUP_COLORS[t.group],
    showInDiagram: true,
    plotStyle: 'silhouette',
    lineWidth: 1.2,
    fixedMax: null,
  }));

  const depths = Array.from({ length: 28 }, (_, i) => 10 + i * 20);
  const samples: CoreSample[] = depths.map((depth, idx) => {
    const age = Math.round(120 + depth * 17.8 + 0.0075 * depth * depth);
    const k = age / 1000;

    const wBetula = 110 * gauss(k, 10.1, 1.3) + 55 * gauss(k, 2.2, 2.5) + 18;
    const wPinus = 175 * gauss(k, 7.6, 1.4) + 28 * gauss(k, 4.5, 2.0) + 10;
    const wUlmus = 36 * gauss(k, 6.4, 1.1) * (k > 5.3 ? 1 : 0.25);
    const wQuercus = 82 * gauss(k, 5.7, 1.7) + 12 * gauss(k, 2.5, 1.5);
    const wAlnus = 108 * gauss(k, 5.4, 1.8) + 25 * gauss(k, 2.0, 1.2);
    const wCorylus = 140 * gauss(k, 8.6, 1.2) + 48 * gauss(k, 5.0, 2.2) + 12;
    const wSalix = 38 * gauss(k, 11.1, 0.9) + 6;
    const wCalluna = 125 * gauss(k, 1.8, 1.6) + 22 * gauss(k, 4.2, 1.4) + 6;
    const wEmpetrum = 52 * gauss(k, 11.3, 0.8) + 4;
    const wPoaceae = 95 * gauss(k, 1.4, 1.5) + 75 * gauss(k, 11.4, 1.0) + 18;
    const wCyperaceae = 62 * gauss(k, 11.2, 1.2) + 40 * gauss(k, 2.3, 1.8) + 14;
    const wArtemisia = 42 * gauss(k, 11.7, 0.7);
    const wPlantago = 36 * gauss(k, 1.3, 1.1) + (k < 4.2 ? 8 : 0);
    const wRumex = 22 * gauss(k, 1.5, 1.2) + 12 * gauss(k, 11.4, 0.9);
    const wSphagnum = 55 * gauss(k, 2.1, 1.8) + 12;
    const wPteridium = 28 * gauss(k, 2.4, 1.7) + 4;
    const wPotamogeton = 26 * gauss(k, 9.5, 1.6) + 3;

    const jitter = (base: number, salt: number) =>
      Math.max(0, Math.round(base * (0.9 + 0.2 * Math.abs(Math.sin(idx * 3.7 + salt)))));

    const counts: Record<string, number | null> = {
      betula: jitter(wBetula, 1),
      pinus: jitter(wPinus, 2),
      ulmus: jitter(wUlmus, 3),
      quercus: jitter(wQuercus, 4),
      alnus: jitter(wAlnus, 5),
      corylus: jitter(wCorylus, 6),
      salix: jitter(wSalix, 7),
      calluna: jitter(wCalluna, 8),
      empetrum: jitter(wEmpetrum, 9),
      poaceae: jitter(wPoaceae, 10),
      cyperaceae: jitter(wCyperaceae, 11),
      artemisia: jitter(wArtemisia, 12),
      plantago: jitter(wPlantago, 13),
      rumex: jitter(wRumex, 14),
      sphagnum: jitter(wSphagnum, 15),
      pteridium: jitter(wPteridium, 16),
      potamogeton: jitter(wPotamogeton, 17),
    };

    const loi =
      depth > 485
        ? Number((7 + Math.sin(idx) * 1.8).toFixed(1))
        : depth > 405
        ? Number((26 + (485 - depth) * 0.45).toFixed(1))
        : Number((64 + 18 * Math.sin((depth / 400) * Math.PI * 0.6)).toFixed(1));

    const exoticSpike = Math.round(62 + 35 * gauss(k, 6.0, 3.0) + (depth > 470 ? 48 : 0));

    return {
      id: `lm_s_${idx}`,
      depth,
      age,
      volume: 1.0,
      exoticSpike,
      exoticAdded: 18583,
      loi,
      counts,
    };
  });

  const pollenCore: CoreDataset = {
    id: 'lm-pollen-core',
    name: 'Holocene Pollen Assemblage',
    coreCode: 'LM-2024-A',
    proxyType: 'pollen',
    taxa,
    samples,
    dates: [
      { id: 'd1', labId: 'SUERC-88101', depth: 48, method: '14C', age14C: 1120, error14C: 35, reservoirOffset: 0, calAge: 1030, calMin: 955, calMax: 1140, material: 'Sphagnum peat', active: true },
      { id: 'd2', labId: 'SUERC-88102', depth: 128, method: '14C', age14C: 2510, error14C: 38, reservoirOffset: 0, calAge: 2595, calMin: 2475, calMax: 2735, material: 'Herbaceous peat', active: true },
      { id: 'd3', labId: 'SUERC-88103', depth: 225, method: '14C', age14C: 4180, error14C: 40, reservoirOffset: 0, calAge: 4710, calMin: 4580, calMax: 4840, material: 'Wood peat', active: true },
      { id: 'd4', labId: 'SUERC-88104', depth: 332, method: '14C', age14C: 6140, error14C: 42, reservoirOffset: 0, calAge: 7020, calMin: 6900, calMax: 7165, material: 'Detritus gyttja', active: true },
      { id: 'd5', labId: 'SUERC-88105', depth: 430, method: '14C', age14C: 8320, error14C: 45, reservoirOffset: 0, calAge: 9340, calMin: 9145, calMax: 9470, material: 'Plant macrofossils', active: true },
      { id: 'd6', labId: 'SUERC-88106', depth: 515, method: '14C', age14C: 9980, error14C: 50, reservoirOffset: 0, calAge: 11460, calMin: 11260, calMax: 11710, material: 'Salix twig', active: true },
    ],
    lithology: [
      { id: 'l1', topDepth: 0, bottomDepth: 165, lithology: 'peat', description: 'Dark fibrous Sphagnum-Calluna peat' },
      { id: 'l2', topDepth: 165, bottomDepth: 280, lithology: 'lake_mud', description: 'Humified fen peat with wood fragments' },
      { id: 'l3', topDepth: 280, bottomDepth: 465, lithology: 'gyttja', description: 'Fine olive-brown organic gyttja' },
      { id: 'l4', topDepth: 465, bottomDepth: 530, lithology: 'clay', description: 'Laminated Late-Glacial silty clay' },
      { id: 'l5', topDepth: 530, bottomDepth: 560, lithology: 'till', description: 'Basal minerogenic sand & gravel' },
    ],
    zones: [
      { id: 'z1', depth: 160, label: 'LM-4 / LM-3', source: 'coniss' },
      { id: 'z2', depth: 300, label: 'LM-3 / LM-2', source: 'coniss' },
      { id: 'z3', depth: 460, label: 'LM-2 / LM-1', source: 'coniss' },
    ],
    originalSnapshot: {
      capturedAt: now,
      sourceLabel: 'Loch Maree Original Field Counts',
      taxa: JSON.parse(JSON.stringify(taxa)),
      samples: JSON.parse(JSON.stringify(samples)),
    },
    transformations: [],
  };

  // Secondary Core / Geochemistry & Charcoal Dataset at independent 15 cm intervals (DIA-001 multi-proxy test)
  const charTaxa: TaxonMeta[] = [
    { id: 'char_macro', code: 'CHAR', name: 'Micro-charcoal', group: 'Geochemistry', unit: 'frag/cm³', color: '#991b1b', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'bar' },
    { id: 'mag_susc', code: 'MS', name: 'Mag. Susceptibility', group: 'Geochemistry', unit: 'SI×10⁻⁵', color: '#334155', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'line' },
  ];
  const charDepths = Array.from({ length: 36 }, (_, i) => 15 + i * 15);
  const charSamples: CoreSample[] = charDepths.map((depth, idx) => {
    const age = Math.round(120 + depth * 17.8 + 0.0075 * depth * depth);
    const charVal = Math.round(
      140 * gauss(depth, 110, 45) + 90 * gauss(depth, 340, 35) + 25 + 15 * Math.sin(idx)
    );
    const msVal = Number(
      (depth > 460 ? 38 + (depth - 460) * 0.45 : 8 + 12 * gauss(depth, 130, 50)).toFixed(1)
    );
    return {
      id: `lm_c_${idx}`,
      depth,
      age,
      volume: 1.0,
      exoticSpike: 50,
      exoticAdded: 18583,
      loi: null,
      counts: { char_macro: charVal, mag_susc: msVal },
    };
  });

  const charCore: CoreDataset = {
    id: 'lm-charcoal-geochem',
    name: 'Charcoal & Geochemistry (15cm)',
    coreCode: 'LM-2024-GEO',
    proxyType: 'geochemistry',
    taxa: charTaxa,
    samples: charSamples,
    dates: [...pollenCore.dates],
    lithology: [...pollenCore.lithology],
    zones: [],
    originalSnapshot: {
      capturedAt: now,
      sourceLabel: 'Loch Maree Geochemistry Log',
      taxa: JSON.parse(JSON.stringify(charTaxa)),
      samples: JSON.parse(JSON.stringify(charSamples)),
    },
    transformations: [],
  };

  const modernSites: ModernSite[] = Array.from({ length: 34 }, (_, i) => {
    const tJuly = 7.2 + (i / 33) * 10.6;
    const precip = 620 + Math.sin(i * 0.45) * 280 + (tJuly - 10) * 35;
    const raw: Record<string, number> = {
      Betula: 42 * gauss(tJuly, 10.5, 2.2) + 8,
      'Pinus sylvestris': 48 * gauss(tJuly, 13.0, 2.4) + 6,
      Ulmus: 16 * gauss(tJuly, 15.8, 1.8),
      Quercus: 34 * gauss(tJuly, 16.4, 1.9),
      'Alnus glutinosa': 28 * gauss(tJuly, 14.8, 2.1),
      'Corylus avellana': 32 * gauss(tJuly, 14.2, 2.0),
      Salix: 18 * gauss(tJuly, 8.6, 1.8) + 2,
      'Calluna vulgaris': 26 * gauss(tJuly, 12.2, 2.5) * (precip > 800 ? 1.3 : 0.7),
      'Empetrum nigrum': 24 * gauss(tJuly, 8.2, 1.7),
      Poaceae: 24 * gauss(tJuly, 11.5, 3.8) + 6,
      Cyperaceae: 28 * gauss(tJuly, 9.4, 2.6) + 5,
      Artemisia: 18 * gauss(tJuly, 8.0, 1.4),
      'Plantago lanceolata': 14 * gauss(tJuly, 15.2, 2.2),
      'Rumex acetosa': 10 * gauss(tJuly, 11.0, 2.8),
    };
    const sum = Object.values(raw).reduce((a, b) => a + b, 0);
    const abundances: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(raw)) {
      const jitter = 0.85 + 0.3 * Math.abs(Math.sin(i * 2.1 + k.length));
      abundances[k] = Number(((v * jitter / sum) * 100).toFixed(2));
    }
    return {
      id: `mod_eu_${i}`,
      siteName: `EU-SURF-${String(i + 1).padStart(2, '0')}`,
      env: { TJuly: Number(tJuly.toFixed(2)), MAP: Math.round(precip) },
      abundances,
    };
  });

  return {
    id: 'loch-maree-benchmark',
    name: 'Loch Maree Holocene Study',
    description: 'Holocene vegetational succession, charcoal fire history, and climate reconstruction from NW Scotland.',
    researchers: 'A. MacLeod, H. Birks',
    institution: 'Highland Palaeoecology Unit',
    siteName: 'Loch Maree, Wester Ross, Scotland',
    latitude: 57.694,
    longitude: -5.452,
    elevation: 18,
    keywords: 'Holocene, Pollen, Scotland, CONISS, Charcoal',
    references: 'Bennett, K.D. (1996) Determination of the number of zones in a biostratigraphical sequence. New Phytologist 132: 155-170.',
    notes: 'Contains primary 20cm pollen profile and independent 15cm charcoal/MS core for multi-proxy overlay.',
    archived: false,
    createdAt: now,
    updatedAt: now,
    cores: [pollenCore, charCore],
    activeCoreId: pollenCore.id,
    modernEnvVars: [
      { key: 'TJuly', label: 'Mean July Temp', unit: '°C' },
      { key: 'MAP', label: 'Annual Precipitation', unit: 'mm' },
    ],
    modernSites,
    reconstructions: (() => {
      const rec = buildQuickReconstruction({
        id: 'rec_lm_tjul',
        label: 'Mean July Temp',
        envVar: 'TJuly',
        unit: '°C',
        modernSites,
        core: pollenCore,
        components: 2,
      });
      return [rec];
    })(),
    activeReconstructionId: 'rec_lm_tjul',
    diagramPages: [
      defaultDiagramPage('dp-lm-main', 'Main Pollen & Charcoal Diagram', true, [charCore.id]),
      defaultDiagramPage('dp-lm-clean', 'Pollen Only (Publication)', true, []),
    ],
    activeDiagramPageId: 'dp-lm-main',
    templates: [
      {
        id: 'tpl-quaternary',
        name: 'Quaternary Science Reviews (Silhouettes + CONISS)',
        createdAt: now,
        settings: {
          yAxisMode: 'age',
          scaleMode: 'percentage',
          uniformScale: false,
          reverseY: false,
          showExaggeration: true,
          showLithology: true,
          showDates: true,
          showSummary: true,
          showLOI: true,
          showConiss: true,
          showZones: true,
          smoothingWindow: 1,
          labelAngle: 45,
          pageSize: 'a4-landscape',
        },
      },
    ],
    analysisLog: [],
    checkpoints: [],
  };
}

/**
 * Benchmark 2: Nordic Lake Diatom pH & Total Phosphorus Transfer Function Project
 */
export function createNordicDiatomBenchmark(): ResearchProject {
  const now = new Date().toISOString();
  const taxaDefs: { id: string; code: string; name: string; optPH: number; tolPH: number }[] = [
    { id: 'tab_floc', code: 'TABF', name: 'Tabellaria flocculosa', optPH: 5.1, tolPH: 0.55 },
    { id: 'fru_rhom', code: 'FRUR', name: 'Frustulia rhomboides', optPH: 4.8, tolPH: 0.5 },
    { id: 'eun_inci', code: 'EUNI', name: 'Eunotia incisa', optPH: 4.9, tolPH: 0.45 },
    { id: 'bra_vitr', code: 'BRAV', name: 'Brachysira vitrea', optPH: 5.7, tolPH: 0.65 },
    { id: 'ach_minu', code: 'ACHM', name: 'Achnanthidium minutissimum', optPH: 6.6, tolPH: 0.75 },
    { id: 'cyc_ross', code: 'CYCR', name: 'Cyclotella rossii', optPH: 6.4, tolPH: 0.6 },
    { id: 'fra_cons', code: 'STAC', name: 'Staurosira construens', optPH: 7.1, tolPH: 0.7 },
    { id: 'ast_form', code: 'ASTF', name: 'Asterionella formosa', optPH: 7.2, tolPH: 0.65 },
    { id: 'nav_cryp', code: 'NAVC', name: 'Navicula cryptotenella', optPH: 7.4, tolPH: 0.6 },
    { id: 'ste_minu', code: 'STEM', name: 'Stephanodiscus minutulus', optPH: 7.8, tolPH: 0.55 },
    { id: 'aul_sub', code: 'AULS', name: 'Aulacoseira subarctica', optPH: 6.3, tolPH: 0.55 },
    { id: 'pin_micr', code: 'PINM', name: 'Pinnularia microstauron', optPH: 5.4, tolPH: 0.7 },
  ];

  const taxa: TaxonMeta[] = taxaDefs.map((t) => ({
    id: t.id,
    code: t.code,
    name: t.name,
    group: 'Diatoms',
    unit: 'valves',
    color: '#0369a1',
    includeInSum: true,
    showInDiagram: true,
    exaggeration: 1,
    plotStyle: 'silhouette',
    lineWidth: 1.2,
    fixedMax: null,
  }));

  const modernSites: ModernSite[] = Array.from({ length: 42 }, (_, i) => {
    const pH = 4.65 + (i / 41) * 3.3;
    const tp = Math.round(4 + 54 * Math.pow((pH - 4.6) / 3.4, 2.2) + 4 * Math.sin(i * 1.4));
    const raw: Record<string, number> = {};
    for (const t of taxaDefs) {
      const resp = Math.exp(-0.5 * Math.pow((pH - t.optPH) / t.tolPH, 2));
      const noise = 0.8 + 0.4 * Math.abs(Math.sin(i * 3.1 + t.name.length));
      raw[t.name] = resp * noise * 100;
    }
    const sum = Object.values(raw).reduce((a, b) => a + b, 0);
    const abundances: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(raw)) {
      abundances[k] = Number(((v / sum) * 100).toFixed(2));
    }
    return {
      id: `diatom_mod_${i}`,
      siteName: `NL-LAKE-${String(i + 1).padStart(2, '0')}`,
      env: { pH: Number(pH.toFixed(2)), TP: Math.max(3, tp) },
      abundances,
    };
  });

  const depths = Array.from({ length: 22 }, (_, i) => i * 2);
  const samples: CoreSample[] = depths.map((depth, idx) => {
    const age = Math.round(-65 + depth * 6.5);
    const acidDip = 1.35 * gauss(depth, 10, 5.5);
    const latentPH = 6.38 - acidDip - (depth < 8 ? 0.35 * ((8 - depth) / 8) : 0);
    const counts: Record<string, number | null> = {};
    for (const t of taxaDefs) {
      const resp = Math.exp(-0.5 * Math.pow((latentPH - t.optPH) / t.tolPH, 2));
      const noise = 0.88 + 0.24 * Math.abs(Math.sin(idx * 2.7 + t.id.length));
      counts[t.id] = Math.round(resp * noise * 140);
    }
    return {
      id: `nd_s_${idx}`,
      depth,
      age,
      volume: 0.5,
      exoticSpike: 45,
      exoticAdded: 12500,
      loi: Number((34 + 6 * Math.sin(idx * 0.4)).toFixed(1)),
      counts,
    };
  });

  const diatomCore: CoreDataset = {
    id: 'nd-diatom-core',
    name: 'Surface Sediment Diatom Core',
    coreCode: 'LO-88-D',
    proxyType: 'diatoms',
    taxa,
    samples,
    dates: [
      { id: 'nd1', labId: '210Pb-CRS-1', depth: 4, method: '210Pb', age14C: 15, error14C: 10, reservoirOffset: 0, calAge: -40, calMin: -52, calMax: -28, material: 'Bulk gyttja (210Pb)', active: true },
      { id: 'nd2', labId: '210Pb-CRS-2', depth: 12, method: '210Pb', age14C: 45, error14C: 15, reservoirOffset: 0, calAge: 10, calMin: -8, calMax: 28, material: 'Bulk gyttja (210Pb)', active: true },
      { id: 'nd3', labId: '210Pb-CRS-3', depth: 24, method: '210Pb', age14C: 110, error14C: 20, reservoirOffset: 0, calAge: 90, calMin: 55, calMax: 125, material: 'Bulk gyttja (210Pb)', active: true },
      { id: 'nd4', labId: 'SUERC-90211', depth: 40, method: '14C', age14C: 210, error14C: 30, reservoirOffset: 0, calAge: 195, calMin: 140, calMax: 285, material: 'Terrestrial leaf', active: true },
    ],
    lithology: [
      { id: 'ndl1', topDepth: 0, bottomDepth: 18, lithology: 'gyttja', description: 'Soft dark-brown unconsolidated gyttja' },
      { id: 'ndl2', topDepth: 18, bottomDepth: 44, lithology: 'lake_mud', description: 'Laminated organic lake mud' },
    ],
    zones: [
      { id: 'ndz1', depth: 7, label: 'DAZ-3 / DAZ-2', source: 'coniss' },
      { id: 'ndz2', depth: 17, label: 'DAZ-2 / DAZ-1', source: 'coniss' },
    ],
    originalSnapshot: {
      capturedAt: now,
      sourceLabel: 'Lake Lilla Öresjön Original Diatom Counts',
      taxa: JSON.parse(JSON.stringify(taxa)),
      samples: JSON.parse(JSON.stringify(samples)),
    },
    transformations: [],
  };

  return {
    id: 'nordic-diatom-benchmark',
    name: 'Nordic Lake Acidification Project',
    description: 'Diatom-inferred pH and Total Phosphorus reconstruction across industrial acidification and recovery.',
    researchers: 'I. Renberg, S. Juggins',
    institution: 'Nordic Limnology Consortium',
    siteName: 'Lake Lilla Öresjön, SW Sweden',
    latitude: 57.551,
    longitude: 12.318,
    elevation: 108,
    keywords: 'Diatoms, Acidification, WA-PLS, Transfer Function, pH',
    references: 'ter Braak, C.J.F. & Juggins, S. (1993) Weighted averaging partial least squares regression (WA-PLS). Hydrobiologia 269: 485-502.',
    notes: '42-lake Nordic training set paired with 210Pb/14C dated sediment core.',
    archived: false,
    createdAt: now,
    updatedAt: now,
    cores: [diatomCore],
    activeCoreId: diatomCore.id,
    modernEnvVars: [
      { key: 'pH', label: 'Lake Water pH', unit: 'pH' },
      { key: 'TP', label: 'Total Phosphorus', unit: 'µg/L' },
    ],
    modernSites,
    reconstructions: (() => {
      const rec = buildQuickReconstruction({
        id: 'rec_nd_ph',
        label: 'Lake Water pH',
        envVar: 'pH',
        unit: 'pH',
        modernSites,
        core: diatomCore,
        components: 2,
      });
      return [rec];
    })(),
    activeReconstructionId: 'rec_nd_ph',
    diagramPages: [defaultDiagramPage('dp-nd-main', 'Diatom Stratigraphy & pH', false)],
    activeDiagramPageId: 'dp-nd-main',
    templates: [],
    analysisLog: [],
    checkpoints: [],
  };
}

/**
 * Benchmark 3: Alpine Late-Glacial Chironomid & Stable Isotope (δ18O / δ13C / XRF) Multi-Proxy Project
 */
export function createAlpineMultiProxyBenchmark(): ResearchProject {
  const now = new Date().toISOString();
  const chironDefs: {
    id: string;
    code: string;
    name: string;
    synonyms?: string[];
    optT: number;
    tolT: number;
  }[] = [
    { id: 'mic_rad', code: 'MICR', name: 'Micropsectra radialis-type', optT: 7.2, tolT: 1.8 },
    { id: 'pse_dia', code: 'PSEU', name: 'Pseudodiamesa', optT: 6.5, tolT: 1.5 },
    { id: 'het_gri', code: 'HETG', name: 'Heterotrissocladius grimshawi', optT: 8.1, tolT: 1.9 },
    { id: 'tan_lug', code: 'TANL', name: 'Tanytarsus lugens-type', synonyms: ['T. lugens'], optT: 9.2, tolT: 2.1 },
    { id: 'ser_cor', code: 'SERC', name: 'Sergentia coracina-type', optT: 9.8, tolT: 2.0 },
    { id: 'cor_amb', code: 'CORA', name: 'Corynocera ambigua', optT: 11.2, tolT: 2.2 },
    { id: 'chi_ant', code: 'CHIA', name: 'Chironomus anthracinus-type', optT: 12.6, tolT: 2.3 },
    { id: 'dic_ner', code: 'DICN', name: 'Dicrotendipes nervosus-type', optT: 14.5, tolT: 2.2 },
    { id: 'cri_cyl', code: 'CRIC', name: 'Cricotopus intersectus-type', optT: 13.8, tolT: 2.4 },
    { id: 'pro_spp', code: 'PROC', name: 'Procladius', optT: 12.0, tolT: 2.8 },
  ];

  const chironTaxa: TaxonMeta[] = chironDefs.map((t) => ({
    id: t.id,
    code: t.code,
    name: t.name,
    synonyms: t.synonyms,
    group: 'Chironomids',
    unit: 'head capsules',
    color: GROUP_COLORS.Chironomids,
    includeInSum: true,
    showInDiagram: true,
    exaggeration: 1,
    plotStyle: 'silhouette',
    lineWidth: 1.2,
    fixedMax: null,
  }));

  const depths = Array.from({ length: 18 }, (_, i) => 40 + i * 20);
  const chironSamples: CoreSample[] = depths.map((depth, idx) => {
    const age = Math.round(6200 + (depth - 40) * 21.5);
    // Simulate Bølling-Allerød -> Younger Dryas cooling (~240-310 cm) -> Holocene warming
    const ydCool = 4.6 * gauss(depth, 275, 42);
    const latentT = (depth < 220 ? 14.2 - depth * 0.008 : 11.4 - (depth - 220) * 0.012) - ydCool;
    const counts: Record<string, number | null> = {};
    for (const t of chironDefs) {
      const resp = Math.exp(-0.5 * Math.pow((latentT - t.optT) / t.tolT, 2));
      const noise = 0.85 + 0.3 * Math.abs(Math.sin(idx * 2.3 + t.id.length));
      counts[t.id] = Math.round(resp * noise * 28);
    }
    if (idx === 5) counts.pse_dia = null; // Intentional NA cell example
    return {
      id: `alp_ch_${idx}`,
      depth,
      age,
      volume: 2.0,
      exoticSpike: 50,
      exoticAdded: 18583,
      loi: Number((depth > 235 && depth < 315 ? 11 + Math.sin(idx) * 2 : 36 - depth * 0.04).toFixed(1)),
      counts,
    };
  });

  const chironCore: CoreDataset = {
    id: 'alp-chiron-core',
    name: 'Chironomid Head Capsules (20cm)',
    coreCode: 'SCH-CHI',
    proxyType: 'chironomids',
    taxa: chironTaxa,
    samples: chironSamples,
    dates: [
      { id: 'ad1', labId: 'ETH-44101', depth: 60, method: '14C', age14C: 5850, error14C: 35, reservoirOffset: 0, calAge: 6660, calMin: 6550, calMax: 6760, material: 'Terrestrial needle', active: true },
      { id: 'ad2', labId: 'ETH-44102', depth: 180, method: '14C', age14C: 8250, error14C: 40, reservoirOffset: 0, calAge: 9240, calMin: 9090, calMax: 9400, material: 'Betula leaf', active: true },
      { id: 'ad3', labId: 'LST-TEPHRA', depth: 295, method: 'Tephra', age14C: 11060, error14C: 45, reservoirOffset: 0, calAge: 12960, calMin: 12840, calMax: 13080, material: 'Laacher See Tephra', active: true },
      { id: 'ad4', labId: 'ETH-44103', depth: 380, method: '14C', age14C: 11680, error14C: 50, reservoirOffset: 0, calAge: 13520, calMin: 13380, calMax: 13680, material: 'Salix twig', active: true },
    ],
    lithology: [
      { id: 'al1', topDepth: 0, bottomDepth: 230, lithology: 'gyttja', description: 'Holocene calcareous algal gyttja' },
      { id: 'al2', topDepth: 230, bottomDepth: 315, lithology: 'silt', description: 'Younger Dryas minerogenic glacial silt' },
      { id: 'al3', topDepth: 315, bottomDepth: 360, lithology: 'marl', description: 'Allerød carbonate lake marl' },
      { id: 'al4', topDepth: 360, bottomDepth: 420, lithology: 'clay', description: 'Basal glacio-lacustrine laminated clay' },
    ],
    zones: [
      { id: 'az1', depth: 230, label: 'YD / HOL', source: 'coniss' },
      { id: 'az2', depth: 315, label: 'AL / YD', source: 'coniss' },
    ],
    originalSnapshot: {
      capturedAt: now,
      sourceLabel: 'Schwarzsee Chironomid Head Capsules',
      taxa: JSON.parse(JSON.stringify(chironTaxa)),
      samples: JSON.parse(JSON.stringify(chironSamples)),
    },
    transformations: [],
  };

  // Secondary Core 2: Signed Stable Isotopes (δ18O, δ13C) & XRF Geochemistry (Ti/Ca, BSi)
  const isoTaxa: TaxonMeta[] = [
    { id: 'iso_d18o', code: 'd18O', name: 'δ18O Calcite', group: 'Geochemistry', unit: '‰ VPDB', color: '#0284c7', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'line', lineWidth: 1.7 },
    { id: 'iso_d13c', code: 'd13C', name: 'δ13C Organic', group: 'Geochemistry', unit: '‰ VPDB', color: '#0f766e', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'line', lineWidth: 1.5 },
    { id: 'xrf_tica', code: 'TICA', name: 'log(Ti/Ca) XRF', group: 'Geochemistry', unit: 'log-ratio', color: '#b45309', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'bar', lineWidth: 1.2 },
    { id: 'bsi_pct', code: 'BSi', name: 'Biogenic Silica', group: 'Geochemistry', unit: '%', color: '#65a30d', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'silhouette', lineWidth: 1.2 },
  ];

  const isoDepths = Array.from({ length: 30 }, (_, i) => 40 + i * 12);
  const isoSamples: CoreSample[] = isoDepths.map((depth, idx) => {
    const age = Math.round(6200 + (depth - 40) * 21.5);
    const yd = gauss(depth, 275, 42);
    const d18o = Number((-8.4 - 2.9 * yd + 0.35 * Math.sin(idx * 0.6)).toFixed(2));
    const d13c = Number((-28.5 + 1.8 * yd + 0.4 * Math.cos(idx * 0.5)).toFixed(2));
    const tica = Number((-1.35 + 1.95 * yd + 0.12 * Math.sin(idx)).toFixed(2));
    const bsi = Number(Math.max(2, 16.5 - 11.2 * yd + 1.4 * Math.sin(idx * 0.7)).toFixed(1));
    return {
      id: `alp_iso_${idx}`,
      depth,
      age,
      volume: 1.0,
      exoticSpike: 1,
      exoticAdded: 1,
      loi: null,
      counts: {
        iso_d18o: d18o,
        iso_d13c: d13c,
        xrf_tica: tica,
        bsi_pct: bsi,
      },
    };
  });

  const isoCore: CoreDataset = {
    id: 'alp-isotope-xrf-core',
    name: 'Stable Isotopes (δ18O/δ13C) & XRF (12cm)',
    coreCode: 'SCH-ISO',
    proxyType: 'isotopes',
    taxa: isoTaxa,
    samples: isoSamples,
    dates: [...chironCore.dates],
    lithology: [...chironCore.lithology],
    zones: [...chironCore.zones],
    originalSnapshot: {
      capturedAt: now,
      sourceLabel: 'Schwarzsee Isotopes & XRF Profile',
      taxa: JSON.parse(JSON.stringify(isoTaxa)),
      samples: JSON.parse(JSON.stringify(isoSamples)),
    },
    transformations: [],
  };

  const modernSites: ModernSite[] = Array.from({ length: 32 }, (_, i) => {
    const tJuly = 5.8 + (i / 31) * 10.2;
    const elev = Math.round(2550 - (tJuly - 5.8) * 185);
    const raw: Record<string, number> = {};
    for (const t of chironDefs) {
      const resp = Math.exp(-0.5 * Math.pow((tJuly - t.optT) / t.tolT, 2));
      const noise = 0.82 + 0.36 * Math.abs(Math.sin(i * 2.6 + t.name.length));
      raw[t.name] = resp * noise * 100;
    }
    const sum = Object.values(raw).reduce((a, b) => a + b, 0);
    const abundances: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(raw)) {
      abundances[k] = Number(((v / sum) * 100).toFixed(2));
    }
    return {
      id: `alp_mod_${i}`,
      siteName: `ALP-LAKE-${String(i + 1).padStart(2, '0')}`,
      env: { TJuly: Number(tJuly.toFixed(2)), Elev: elev },
      abundances,
    };
  });

  return {
    id: 'alpine-multiproxy-benchmark',
    name: 'Schwarzsee Alpine Multi-Proxy Study',
    description: 'Late-Glacial to Holocene chironomid temperature transfer function paired with negative δ18O/δ13C stable isotopes and XRF Ti/Ca ratios.',
    researchers: 'O. Heiri, A. Lotter',
    institution: 'Alpine Palaeoecology Lab',
    siteName: 'Schwarzsee ob Sölden, Tyrolean Alps',
    latitude: 46.966,
    longitude: 10.946,
    elevation: 2796,
    keywords: 'Chironomids, Stable Isotopes, d18O, d13C, XRF, Younger Dryas, WA-PLS',
    references: 'Heiri, O. & Lotter, A.F. (2001) Effect of low count sums on quantitative environmental reconstructions: an example using subfossil chironomids. Journal of Paleolimnology 26: 343-350.',
    notes: 'Demonstrates Chironomid head capsule transfer functions alongside signed negative isotope & log-ratio XRF curves.',
    archived: false,
    createdAt: now,
    updatedAt: now,
    cores: [chironCore, isoCore],
    activeCoreId: chironCore.id,
    modernEnvVars: [
      { key: 'TJuly', label: 'Mean July Air Temp', unit: '°C' },
      { key: 'Elev', label: 'Lake Elevation', unit: 'm a.s.l.' },
    ],
    modernSites,
    reconstructions: (() => {
      const rec = buildQuickReconstruction({
        id: 'rec_alp_tjul',
        label: 'Mean July Air Temp',
        envVar: 'TJuly',
        unit: '°C',
        modernSites,
        core: chironCore,
        components: 2,
      });
      return [rec];
    })(),
    activeReconstructionId: 'rec_alp_tjul',
    diagramPages: [
      defaultDiagramPage('dp-alp-main', 'Chironomids & δ18O Overlay', true, [isoCore.id]),
    ],
    activeDiagramPageId: 'dp-alp-main',
    templates: [],
    analysisLog: [],
    checkpoints: [],
  };
}

/**
 * Benchmark 4: North Norfolk Salt-Marsh Foraminifera & Holocene Relative Sea Level (SWLI / PME / RSL)
 * Includes Trochammina inflata, Jadammina macrescens, and Miliammina fusca calibrated via SWLI.
 */
export function createSeaLevelForamBenchmark(): ResearchProject {
  const now = new Date().toISOString();
  const foramDefs: {
    id: string;
    code: string;
    name: string;
    optSWLI: number;
    tolSWLI: number;
    optSal: number;
  }[] = [
    { id: 'jad_mac', code: 'JADM', name: 'Jadammina macrescens', optSWLI: 205, tolSWLI: 18, optSal: 22 },
    { id: 'tro_inf', code: 'TROI', name: 'Trochammina inflata', optSWLI: 188, tolSWLI: 20, optSal: 25 },
    { id: 'tip_com', code: 'TIPC', name: 'Tiphotrocha comprimata', optSWLI: 182, tolSWLI: 17, optSal: 24 },
    { id: 'are_mex', code: 'AREM', name: 'Arenoparrella mexicana', optSWLI: 174, tolSWLI: 18, optSal: 23 },
    { id: 'hap_wil', code: 'HAPW', name: 'Haplophragmoides wilberti', optSWLI: 192, tolSWLI: 19, optSal: 15 },
    { id: 'mil_fus', code: 'MILF', name: 'Miliammina fusca', optSWLI: 145, tolSWLI: 24, optSal: 18 },
    { id: 'amm_sal', code: 'AMMS', name: 'Ammotium salsum', optSWLI: 132, tolSWLI: 20, optSal: 26 },
    { id: 'amm_bec', code: 'AMMB', name: 'Ammonia beccarii', optSWLI: 108, tolSWLI: 22, optSal: 31 },
    { id: 'elp_wil', code: 'ELPW', name: 'Elphidium williamsoni', optSWLI: 102, tolSWLI: 20, optSal: 32 },
  ];

  const taxa: TaxonMeta[] = foramDefs.map((f) => ({
    id: f.id,
    code: f.code,
    name: f.name,
    group: 'Foraminifera',
    unit: 'tests',
    color: GROUP_COLORS.Foraminifera,
    includeInSum: true,
    showInDiagram: true,
    exaggeration: 1,
    plotStyle: 'silhouette',
    lineWidth: 1.2,
    fixedMax: null,
  }));

  const modernSites: ModernSite[] = Array.from({ length: 38 }, (_, i) => {
    const swli = 88 + (i / 37) * 140; // 88 (subtidal/tidal flat) to 228 (high marsh)
    const sal = Math.max(8, Math.min(34, 33 - (swli - 90) * 0.11 + Math.sin(i * 1.9) * 3.5));
    const raw: Record<string, number> = {};
    for (const f of foramDefs) {
      const respSwli = Math.exp(-0.5 * Math.pow((swli - f.optSWLI) / f.tolSWLI, 2));
      const respSal = Math.exp(-0.5 * Math.pow((sal - f.optSal) / 14, 2));
      const noise = 0.84 + 0.32 * Math.abs(Math.sin(i * 2.4 + f.id.length));
      raw[f.name] = respSwli * respSal * noise * 100;
    }
    const sum = Object.values(raw).reduce((a, b) => a + b, 0);
    const abundances: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(raw)) {
      abundances[k] = Number(((v / sum) * 100).toFixed(2));
    }
    return {
      id: `foram_mod_${i}`,
      siteName: `NN-TRANSECT-${String(i + 1).padStart(2, '0')}`,
      env: { SWLI: Number(swli.toFixed(1)), Salinity: Number(sal.toFixed(1)) },
      abundances,
    };
  });

  const seaLevelDatum: SeaLevelDatumConfig = {
    coreSurfaceElevM: 2.35,
    mtlM: 0.0,
    mhhwM: 2.4,
    mllwM: -2.4,
    surveyErrM: 0.05,
    compactionFactor: 1.0,
    compactionErrM: 0.03,
    trainingUnit: 'swli',
  };

  // 24 levels (0 to 345 cm): Holocene RSL rise (-1.9 m at 3800 BP -> 0.0 m at present)
  // Upper peat formed in high/mid marsh (SWLI ~195 -> ~175 -> ~200), basal clay in low marsh/tidal flat (SWLI ~120-145)
  const depths = Array.from({ length: 24 }, (_, i) => i * 15);
  const samples: CoreSample[] = depths.map((depth, idx) => {
    const age = Math.round(-68 + depth * 11.4 + 0.002 * depth * depth);
    const regressiveShift = 42 * gauss(depth, 110, 55);
    const basalDip = depth > 240 ? ((depth - 240) / 105) * 65 : 0;
    const latentSWLI = Math.max(105, Math.min(218, 198 - depth * 0.08 + regressiveShift * 0.25 - basalDip));
    const latentSal = 24 + (200 - latentSWLI) * 0.08;

    const counts: Record<string, number | null> = {};
    for (const f of foramDefs) {
      const resp =
        Math.exp(-0.5 * Math.pow((latentSWLI - f.optSWLI) / f.tolSWLI, 2)) *
        Math.exp(-0.5 * Math.pow((latentSal - f.optSal) / 16, 2));
      const noise = 0.88 + 0.24 * Math.abs(Math.sin(idx * 2.1 + f.id.length));
      counts[f.id] = Math.round(resp * noise * 135);
    }

    const loi =
      depth < 185
        ? Number((38 + 10 * Math.sin(idx * 0.35)).toFixed(1))
        : depth < 255
        ? Number((22 - (depth - 185) * 0.14).toFixed(1))
        : Number((7.5 + Math.sin(idx) * 1.4).toFixed(1));

    return {
      id: `ns_f_${idx}`,
      depth,
      age,
      volume: 5.0,
      exoticSpike: 1,
      exoticAdded: 1,
      loi,
      counts,
    };
  });

  const foramCore: CoreDataset = {
    id: 'ns-foram-core',
    name: 'Holocene Salt-Marsh Foraminifera',
    coreCode: 'NS-2024-F',
    proxyType: 'foraminifera',
    taxa,
    samples,
    dates: [
      { id: 'nsd1', labId: '210Pb-2024', depth: 15, method: '210Pb', age14C: 105, error14C: 18, reservoirOffset: 0, calAge: 105, calMin: 70, calMax: 140, material: 'Salt-marsh peat (210Pb)', active: true },
      { id: 'nsd2', labId: 'SUERC-95101', depth: 90, method: '14C', age14C: 1040, error14C: 30, reservoirOffset: 0, calAge: 960, calMin: 900, calMax: 1055, material: 'Triglochin rhizome', active: true },
      { id: 'nsd3', labId: 'SUERC-95102', depth: 180, method: '14C', age14C: 2090, error14C: 32, reservoirOffset: 0, calAge: 2055, calMin: 1945, calMax: 2150, material: 'Phragmites macrofossil', active: true },
      { id: 'nsd4', labId: 'SUERC-95103', depth: 270, method: '14C', age14C: 2980, error14C: 35, reservoirOffset: 0, calAge: 3165, calMin: 3035, calMax: 3295, material: 'Basal marsh plant stem', active: true },
      { id: 'nsd5', labId: 'SUERC-95104', depth: 345, method: '14C', age14C: 3740, error14C: 38, reservoirOffset: 0, calAge: 4100, calMin: 3980, calMax: 4230, material: 'In-situ rootlet', active: true },
    ],
    lithology: [
      { id: 'nsl1', topDepth: 0, bottomDepth: 185, lithology: 'peat', description: 'Rooted brown salt-marsh peat (High/Mid Marsh)' },
      { id: 'nsl2', topDepth: 185, bottomDepth: 260, lithology: 'silt', description: 'Organic silty marsh clay (Low Marsh)' },
      { id: 'nsl3', topDepth: 260, bottomDepth: 360, lithology: 'clay', description: 'Blue-grey estuarine tidal-flat clay' },
    ],
    zones: [
      { id: 'nsz1', depth: 185, label: 'NS-3 / NS-2', source: 'coniss' },
      { id: 'nsz2', depth: 260, label: 'NS-2 / NS-1', source: 'coniss' },
    ],
    seaLevelDatum,
    originalSnapshot: {
      capturedAt: now,
      sourceLabel: 'North Norfolk Holocene Salt-Marsh Core',
      taxa: JSON.parse(JSON.stringify(taxa)),
      samples: JSON.parse(JSON.stringify(samples)),
    },
    transformations: [],
  };

  const swliTf = runTransferFunction({
    modernSites,
    fossilSamples: foramCore.samples,
    taxa: foramCore.taxa,
    envVar: 'SWLI',
    envUnit: 'SWLI',
    method: 'WAPLS',
    cvMode: 'LOO',
    components: 2,
    bootstrapCycles: 30,
  });
  const rslOut = computeSeaLevelReconstruction({
    predictions: swliTf.fossilPredictions,
    datum: seaLevelDatum,
  });
  const { rslRec, pmeRec } = buildSeaLevelSavedReconstructions({
    transferResult: swliTf,
    rslOutput: rslOut,
    datum: seaLevelDatum,
  });
  const swliRec: SavedReconstruction = {
    id: 'rec_ns_swli',
    label: 'Indicated Water Level (SWLI)',
    envVar: 'SWLI',
    unit: 'SWLI',
    method: 'WAPLS C2',
    rmsep: swliTf.cvRMSEP,
    r2: swliTf.cvR2,
    p5Threshold: swliTf.p5Threshold,
    p10Threshold: swliTf.p10Threshold,
    kind: 'swli',
    showOnDiagram: false,
    values: swliTf.fossilPredictions.map((fp) => ({
      depth: fp.depth,
      predicted: fp.predicted,
      error: fp.error,
      minDC: fp.minDC,
    })),
  };

  return {
    id: 'sea-level-foram-benchmark',
    name: 'North Norfolk Salt-Marsh Sea Level (RSL)',
    description: 'Holocene salt-marsh foraminifera (Trochammina inflata / Jadammina macrescens) transfer function & Relative Sea Level (SWLI → PME → RSL) reconstruction.',
    researchers: 'B. Horton, A. Kemp',
    institution: 'Coastal Palaeoecology Observatory',
    siteName: 'Brancaster Marsh, North Norfolk, UK',
    latitude: 52.968,
    longitude: 0.642,
    elevation: 2.35,
    keywords: 'Foraminifera, Relative Sea Level, SWLI, Salt Marsh, Trochammina inflata, SLIP',
    references: 'Horton, B.P. & Edwards, R.J. (2006) Quantifying Holocene sea-level change using intertidal foraminifera. Cushman Foundation Spec. Pub. 40.',
    notes: 'Demonstrates SWLI calibration, Paleo-Marsh Elevation (PME), Relative Sea Level (RSL) SLIP uncertainty propagation, and MinDC analogue diagnostics.',
    archived: false,
    createdAt: now,
    updatedAt: now,
    cores: [foramCore],
    activeCoreId: foramCore.id,
    modernEnvVars: [
      { key: 'SWLI', label: 'Standardized Water Level Index', unit: 'SWLI' },
      { key: 'Salinity', label: 'Porewater Salinity', unit: 'psu' },
    ],
    modernSites,
    reconstructions: [rslRec, pmeRec, swliRec],
    activeReconstructionId: rslRec.id,
    diagramPages: [defaultDiagramPage('dp-ns-main', 'Foraminifera & Relative Sea Level', false)],
    activeDiagramPageId: 'dp-ns-main',
    templates: [],
    analysisLog: [],
    checkpoints: [],
  };
}

export function createBlankProject(name = 'Untitled Research Project'): ResearchProject {
  const now = new Date().toISOString();
  const taxa: TaxonMeta[] = [
    { id: 't1', code: 'TX1', name: 'Taxon A', group: 'Trees', unit: 'grains', color: GROUP_COLORS.Trees, includeInSum: true, showInDiagram: true, exaggeration: 1, plotStyle: 'silhouette', lineWidth: 1.2 },
    { id: 't2', code: 'TX2', name: 'Taxon B', group: 'Herbs', unit: 'grains', color: GROUP_COLORS.Herbs, includeInSum: true, showInDiagram: true, exaggeration: 1, plotStyle: 'silhouette', lineWidth: 1.2 },
  ];
  const samples: CoreSample[] = [
    { id: 's1', depth: 0, age: 0, volume: 1, exoticSpike: 50, exoticAdded: 18583, loi: 50, counts: { t1: 120, t2: 80 } },
    { id: 's2', depth: 20, age: 400, volume: 1, exoticSpike: 50, exoticAdded: 18583, loi: 45, counts: { t1: 90, t2: 110 } },
    { id: 's3', depth: 40, age: 800, volume: 1, exoticSpike: 50, exoticAdded: 18583, loi: 40, counts: { t1: 60, t2: 140 } },
  ];
  const core: CoreDataset = {
    id: `core_${Date.now()}`,
    name: 'Primary Core',
    coreCode: 'CORE-01',
    proxyType: 'pollen',
    taxa,
    samples,
    dates: [
      { id: 'cd1', labId: 'LAB-01', depth: 0, method: 'Surface', age14C: 0, error14C: 20, reservoirOffset: 0, calAge: 0, calMin: -20, calMax: 20, material: 'Surface', active: true },
      { id: 'cd2', labId: 'LAB-02', depth: 40, method: '14C', age14C: 880, error14C: 35, reservoirOffset: 0, calAge: 800, calMin: 720, calMax: 890, material: 'Peat', active: true },
    ],
    lithology: [{ id: 'cl1', topDepth: 0, bottomDepth: 50, lithology: 'gyttja', description: 'Organic sediment' }],
    zones: [],
    originalSnapshot: {
      capturedAt: now,
      sourceLabel: 'Initial Blank Core',
      taxa: JSON.parse(JSON.stringify(taxa)),
      samples: JSON.parse(JSON.stringify(samples)),
    },
    transformations: [],
  };

  const dpId = `dp_${Date.now()}`;
  return {
    id: `proj_${Date.now()}`,
    name,
    description: 'New palaeoecological research workspace.',
    researchers: '',
    institution: '',
    siteName: 'Untitled Site',
    latitude: null,
    longitude: null,
    elevation: null,
    keywords: '',
    references: '',
    notes: '',
    archived: false,
    createdAt: now,
    updatedAt: now,
    cores: [core],
    activeCoreId: core.id,
    modernEnvVars: [{ key: 'Env1', label: 'Primary Variable', unit: 'units' }],
    modernSites: [],
    reconstructions: [],
    activeReconstructionId: null,
    diagramPages: [defaultDiagramPage(dpId, 'Primary Diagram', true)],
    activeDiagramPageId: dpId,
    templates: [],
    analysisLog: [],
    checkpoints: [],
  };
}

/**
 * Benchmark 5: Equatorial Atlantic Marine Paleoceanography Core (δ18O G. ruber, Mg/Ca, U^K'_37, TEX86)
 * Demonstrates paleothermometry calibration across the Last Glacial Maximum, Heinrich Stadial 1, Younger Dryas, and Holocene.
 */
export function createMarinePaleoBenchmark(): ResearchProject {
  const now = new Date().toISOString();
  const taxa: TaxonMeta[] = [
    { id: 'mar_d18o', code: 'd18O', name: 'd18O G. ruber (VPDB)', group: 'Geochemistry', unit: '‰ VPDB', color: '#0284c7', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'line', lineWidth: 1.7 },
    { id: 'mar_mgca', code: 'MgCa', name: 'Mg/Ca G. ruber', group: 'Geochemistry', unit: 'mmol/mol', color: '#0f766e', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'line', lineWidth: 1.7 },
    { id: 'mar_uk37', code: 'UK37', name: "U^K'_37 Alkenone", group: 'Geochemistry', unit: 'index', color: '#d97706', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'line', lineWidth: 1.6 },
    { id: 'mar_tex86', code: 'TEX86', name: 'TEX86 GDGT', group: 'Geochemistry', unit: 'index', color: '#7c3aed', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'line', lineWidth: 1.5 },
    { id: 'mar_caco3', code: 'CaCO3', name: 'CaCO3 Content', group: 'Geochemistry', unit: '%', color: '#475569', includeInSum: false, showInDiagram: true, exaggeration: 1, plotStyle: 'silhouette', lineWidth: 1.2 },
  ];

  // 26 levels (0 to 500 cm, spanning ~1,200 to 21,500 cal yr BP)
  const depths = Array.from({ length: 26 }, (_, i) => i * 20);
  const samples: CoreSample[] = depths.map((depth, idx) => {
    const age = Math.round(1200 + depth * 40.6);
    const k = age / 1000; // kyr BP
    // Smooth deglacial warming (~23.8 C at LGM -> ~27.8 C Holocene) with HS1 (~16.2 ka) & YD (~12.3 ka) coolings
    const deglac = 1 / (1 + Math.exp((k - 14.2) / 1.8));
    const hs1Dip = 1.1 * gauss(k, 16.2, 0.9);
    const ydDip = 1.3 * gauss(k, 12.3, 0.65);
    const sstTrue = 23.8 + 4.0 * deglac - hs1Dip - ydDip + 0.18 * Math.sin(idx * 0.9);

    // Ice-volume seawater d18O shift (+1.0 permil during LGM -> 0.0 Holocene)
    const d18oSw = 1.0 * (1 - deglac);
    // Invert Bemis/Epstein slightly: T ~ 16.5 - 4.8*(d18Oc - d18Osw) => d18Oc ~ (16.5 - sst)/4.8 + d18Osw
    const d18o = Number(((16.5 - sstTrue) / 4.8 + d18oSw + 0.04 * Math.sin(idx * 1.3)).toFixed(2));
    // Anand Mg/Ca = 0.38 * exp(0.090 * SST)
    const mgca = Number((0.38 * Math.exp(0.09 * sstTrue) * (0.985 + 0.03 * Math.cos(idx))).toFixed(2));
    // Muller UK'37 = 0.033 * SST + 0.044
    const uk37 = Number(Math.min(0.99, Math.max(0.1, 0.033 * sstTrue + 0.044 + 0.01 * Math.sin(idx * 1.1))).toFixed(3));
    // Kim TEX86^H: SST = 68.4*log10(TEX86) + 38.6 => TEX86 = 10^((SST - 38.6)/68.4)
    const tex86 = Number(Math.min(0.95, Math.pow(10, (sstTrue - 38.6) / 68.4) + 0.008 * Math.cos(idx * 0.8)).toFixed(3));
    const caco3 = Number((58 + 14 * deglac - 8 * hs1Dip + 2.5 * Math.sin(idx)).toFixed(1));

    return {
      id: `mar_s_${idx}`,
      depth,
      age,
      volume: 10.0,
      exoticSpike: 1,
      exoticAdded: 1,
      loi: Number((3.2 + 1.8 * deglac).toFixed(1)),
      counts: {
        mar_d18o: d18o,
        mar_mgca: mgca,
        mar_uk37: uk37,
        mar_tex86: tex86,
        mar_caco3: caco3,
      },
    };
  });

  const marineCore: CoreDataset = {
    id: 'mar-atlantic-core',
    name: 'Equatorial Atlantic Paleoceanography',
    coreCode: 'MD-2024-EQ',
    proxyType: 'geochemistry',
    taxa,
    samples,
    dates: [
      { id: 'md1', labId: 'NOSAMS-401', depth: 40, method: '14C', age14C: 3120, error14C: 35, reservoirOffset: 400, calAge: 2820, calMin: 2720, calMax: 2940, material: 'G. ruber planktic tests', active: true },
      { id: 'md2', labId: 'NOSAMS-402', depth: 160, method: '14C', age14C: 7340, error14C: 40, reservoirOffset: 400, calAge: 7710, calMin: 7600, calMax: 7840, material: 'G. ruber planktic tests', active: true },
      { id: 'md3', labId: 'NOSAMS-403', depth: 270, method: '14C', age14C: 10920, error14C: 45, reservoirOffset: 400, calAge: 12260, calMin: 12080, calMax: 12450, material: 'G. ruber planktic tests', active: true },
      { id: 'md4', labId: 'NOSAMS-404', depth: 370, method: '14C', age14C: 13880, error14C: 50, reservoirOffset: 400, calAge: 16240, calMin: 16020, calMax: 16480, material: 'G. ruber planktic tests', active: true },
      { id: 'md5', labId: 'NOSAMS-405', depth: 480, method: '14C', age14C: 17650, error14C: 60, reservoirOffset: 400, calAge: 20700, calMin: 20420, calMax: 20980, material: 'G. ruber planktic tests', active: true },
    ],
    lithology: [
      { id: 'ml1', topDepth: 0, bottomDepth: 230, lithology: 'marl', description: 'Holocene foraminifer-rich calcareous ooze' },
      { id: 'ml2', topDepth: 230, bottomDepth: 390, lithology: 'silt', description: 'Deglacial hemipelagic silty foraminiferal ooze' },
      { id: 'ml3', topDepth: 390, bottomDepth: 520, lithology: 'clay', description: 'Glacial terrigenous-enriched pelagic mud' },
    ],
    zones: [
      { id: 'mz1', depth: 245, label: 'YD / HOL', source: 'manual' },
      { id: 'mz2', depth: 340, label: 'HS1 / B-A', source: 'manual' },
    ],
    originalSnapshot: {
      capturedAt: now,
      sourceLabel: 'Equatorial Atlantic Marine Core MD-2024-EQ',
      taxa: JSON.parse(JSON.stringify(taxa)),
      samples: JSON.parse(JSON.stringify(samples)),
    },
    transformations: [],
  };

  const mgcaOut = computeGeochemPaleocalibration({
    core: marineCore,
    taxonId: 'mar_mgca',
    modelId: 'mgca_anand',
    expA: 0.09,
    expB: 0.38,
    measError: 0.12,
    calRmse: 1.1,
  });

  const uk37Out = computeGeochemPaleocalibration({
    core: marineCore,
    taxonId: 'mar_uk37',
    modelId: 'uk37_muller',
    measError: 0.02,
    calRmse: 1.5,
  });

  const mgcaRec: SavedReconstruction = {
    id: 'rec_mar_mgca',
    label: 'Mg/Ca Sea Surface Temp',
    envVar: 'SST_MgCa',
    unit: '°C',
    method: 'Anand et al. (2003)',
    rmsep: 1.1,
    r2: 0.91,
    kind: 'env',
    showOnDiagram: true,
    values: mgcaOut.points.map((p) => ({
      depth: p.depth,
      predicted: p.predicted,
      error: p.error,
    })),
  };

  const uk37Rec: SavedReconstruction = {
    id: 'rec_mar_uk37',
    label: "U^K'_37 Alkenone SST",
    envVar: 'SST_UK37',
    unit: '°C',
    method: 'Müller et al. (1998)',
    rmsep: 1.5,
    r2: 0.88,
    kind: 'env',
    showOnDiagram: true,
    values: uk37Out.points.map((p) => ({
      depth: p.depth,
      predicted: p.predicted,
      error: p.error,
    })),
  };

  return {
    id: 'marine-paleo-benchmark',
    name: 'Equatorial Atlantic Marine SST (Isotopes & Biomarkers)',
    description: "Late-Glacial to Holocene marine sediment core pairing planktic G. ruber δ18O & Mg/Ca with alkenone U^K'_37 and GDGT TEX86 SST paleothermometry.",
    researchers: 'D. Lea, P. Müller',
    institution: 'Marine Paleoceanography Archive',
    siteName: 'Ceará Rise, Equatorial Atlantic',
    latitude: 4.35,
    longitude: -43.45,
    elevation: -3250,
    keywords: 'Marine, d18O, Mg/Ca, UK37, TEX86, SST, Paleothermometry',
    references: 'Anand, P. et al. (2003) Paleoceanography 18; Müller, P.J. et al. (1998) GCA 62; Kim, J.-H. et al. (2010) GCA 74.',
    notes: 'Demonstrates Geochemistry & Biomarker paleothermometry plus marine reservoir ΔR = 400 yr radiocarbon calibration.',
    archived: false,
    createdAt: now,
    updatedAt: now,
    cores: [marineCore],
    activeCoreId: marineCore.id,
    modernEnvVars: [],
    modernSites: [],
    reconstructions: [mgcaRec, uk37Rec],
    activeReconstructionId: mgcaRec.id,
    diagramPages: [defaultDiagramPage('dp-mar-main', 'Marine Multi-Proxy & SST Curves', false)],
    activeDiagramPageId: 'dp-mar-main',
    templates: [],
    analysisLog: [],
    checkpoints: [],
  };
}

export interface PracticeDatasetDescriptor {
  projectId: string;
  title: string;
  proxyFocus: string;
  levelCount: string;
  bestTools: string;
  summary: string;
  hasModernTrainingSet: boolean;
  create: () => ResearchProject;
}

export const PRACTICE_DATASETS_META: PracticeDatasetDescriptor[] = [
  {
    projectId: 'loch-maree-benchmark',
    title: 'Loch Maree Holocene Study',
    proxyFocus: 'Pollen, Spores & Micro-Charcoal (Multi-Core)',
    levelCount: '28 pollen + 36 charcoal levels · 34 modern sites',
    bestTools: 'Pollen Biomization, WA-PLS TJuly, CONISS Zonation, Multi-Core Overlay',
    summary: 'Classic Scottish Late-Glacial to Holocene vegetation succession with paired charcoal/magnetic susceptibility core and European surface pollen training set.',
    hasModernTrainingSet: true,
    create: createLochMareeBenchmark,
  },
  {
    projectId: 'nordic-diatom-benchmark',
    title: 'Nordic Lake Acidification Project',
    proxyFocus: 'Freshwater Diatoms (210Pb + 14C)',
    levelCount: '22 diatom levels · 42 Nordic calibration lakes',
    bestTools: 'Diatom-Inferred pH & TP, van der Voet Selection, MinDC Analogues',
    summary: 'Industrial lake acidification and post-1980 recovery sequence calibrated against a 42-lake Nordic diatom pH & Total Phosphorus training set.',
    hasModernTrainingSet: true,
    create: createNordicDiatomBenchmark,
  },
  {
    projectId: 'alpine-multiproxy-benchmark',
    title: 'Schwarzsee Alpine Multi-Proxy Study',
    proxyFocus: 'Chironomids + δ18O / δ13C / XRF Ti/Ca',
    levelCount: '18 chironomid + 30 isotope levels · 32 Alpine lakes',
    bestTools: 'Chironomid TJuly Transfer Function, Laacher See Tephra Chronology, Z-Score PCA',
    summary: 'Younger Dryas cooling event across high-Alpine head capsules paired with negative δ18O/δ13C stable isotopes and log(Ti/Ca) XRF.',
    hasModernTrainingSet: true,
    create: createAlpineMultiProxyBenchmark,
  },
  {
    projectId: 'sea-level-foram-benchmark',
    title: 'North Norfolk Salt-Marsh Sea Level (RSL)',
    proxyFocus: 'Salt-Marsh Foraminifera (T. inflata, J. macrescens)',
    levelCount: '24 marsh levels · 38 intertidal transect stations',
    bestTools: 'SWLI → PME → Relative Sea Level (RSL), HOLSEA SLIP Export, MinDC',
    summary: 'Holocene salt-marsh sequence demonstrating tidal datum calibration, compaction correction, and propagated SLIP sea-level uncertainty.',
    hasModernTrainingSet: true,
    create: createSeaLevelForamBenchmark,
  },
  {
    projectId: 'marine-paleo-benchmark',
    title: 'Equatorial Atlantic Marine SST',
    proxyFocus: "Planktic δ18O, Mg/Ca, U^K'_37 Alkenones & TEX86",
    levelCount: '26 deglacial marine levels (1.2–21 ka BP)',
    bestTools: 'Geochemistry & Biomarker Paleothermometry, Marine ΔR Age Model',
    summary: '21,000-year Equatorial Atlantic marine core demonstrating foraminiferal δ18O / Mg/Ca and lipid biomarker SST equations with no training set required.',
    hasModernTrainingSet: false,
    create: createMarinePaleoBenchmark,
  },
];
