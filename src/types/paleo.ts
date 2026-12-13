export type TaxonGroup =
  | 'Trees'
  | 'Shrubs'
  | 'Herbs'
  | 'Aquatics'
  | 'Spores'
  | 'Diatoms'
  | 'Chironomids'
  | 'Foraminifera'
  | 'Ostracods'
  | 'Testate Amoebae'
  | 'Cladocera'
  | 'Macrofossils'
  | 'Charcoal'
  | 'Geochemistry'
  | 'Other';

export type CurvePlotStyle =
  | 'silhouette'
  | 'line'
  | 'bar'
  | 'silhouette-bar'
  | 'symbol'
  | 'presence';

export type LithologyType =
  | 'peat'
  | 'gyttja'
  | 'clay'
  | 'silt'
  | 'sand'
  | 'marl'
  | 'till'
  | 'lake_mud'
  | 'tephra'
  | 'sapropel';

export interface TaxonMeta {
  id: string;
  code?: string;
  name: string;
  synonyms?: string[];
  group: TaxonGroup;
  unit?: string;
  color: string;
  includeInSum: boolean;
  showInDiagram: boolean;
  exaggeration: number; // 1 (off), 5, 10
  plotStyle: CurvePlotStyle;
  fixedMax?: number | null;
  lineWidth?: number;
  italicLabel?: boolean;
  locked?: boolean;
}

export interface CoreSample {
  id: string;
  depth: number; // cm
  age: number | null; // cal yr BP
  volume: number; // cm3
  exoticSpike: number; // Lycopodium grains counted
  exoticAdded: number; // Lycopodium grains added per sample
  loi: number | null; // Loss on ignition (%)
  /** null = missing / not counted (NA); 0 = genuine zero observation */
  counts: Record<string, number | null>;
}

export type DatingMethod = '14C' | '210Pb' | 'Tephra' | 'OSL' | 'Surface';

export interface RadiocarbonDate {
  id: string;
  labId: string;
  depth: number; // cm
  method?: DatingMethod;
  age14C: number; // uncal 14C yr BP
  error14C: number; // 1-sigma
  reservoirOffset?: number; // yr
  calAge: number; // calibrated median cal yr BP
  calMin: number; // 95.4% lower bound
  calMax: number; // 95.4% upper bound
  material: string;
  active: boolean;
}

export interface LithologyUnit {
  id: string;
  topDepth: number;
  bottomDepth: number;
  lithology: LithologyType;
  description: string;
}

export interface ZoneBoundary {
  id: string;
  depth: number;
  label: string;
  source: 'coniss' | 'coniic' | 'manual';
  shadeBand?: boolean;
}

export interface ModernSite {
  id: string;
  siteName: string;
  env: Record<string, number>;
  abundances: Record<string, number | null>;
}

export interface SavedReconstruction {
  id: string;
  label: string;
  envVar: string;
  unit: string;
  method: string;
  rmsep: number;
  r2: number;
  p5Threshold?: number;
  p10Threshold?: number;
  kind?: 'env' | 'swli' | 'pme' | 'rsl';
  showOnDiagram?: boolean;
  values: { depth: number; predicted: number; error: number; minDC?: number }[];
}

export interface SeaLevelDatumConfig {
  coreSurfaceElevM: number;
  mtlM: number;
  mhhwM: number;
  mllwM: number;
  surveyErrM: number;
  compactionFactor: number;
  compactionErrM: number;
  trainingUnit: 'swli' | 'elevation_m';
}

export interface CoreHiatus {
  id: string;
  depth: number;
  gapYears?: number;
  label: string;
}

export interface TransformationRecord {
  id: string;
  timestamp: string;
  type: 'percentage' | 'sqrt' | 'log1p' | 'zscore' | 'hellinger' | 'merge' | 'filter_rare' | 'custom' | 'restore';
  formula: string;
  missingPolicy: string;
  affectedCount: number;
}

export interface CoreSnapshot {
  capturedAt: string;
  sourceLabel: string;
  taxa: TaxonMeta[];
  samples: CoreSample[];
}

export type CoreProxyType =
  | 'pollen'
  | 'diatoms'
  | 'chironomids'
  | 'foraminifera'
  | 'ostracods'
  | 'isotopes'
  | 'geochemistry'
  | 'charcoal'
  | 'multi-proxy';

export interface CoreDataset {
  id: string;
  name: string;
  coreCode: string;
  proxyType: CoreProxyType;
  taxa: TaxonMeta[];
  samples: CoreSample[];
  dates: RadiocarbonDate[];
  lithology: LithologyUnit[];
  zones: ZoneBoundary[];
  hiatuses?: CoreHiatus[];
  seaLevelDatum?: SeaLevelDatumConfig;
  originalSnapshot: CoreSnapshot;
  transformations: TransformationRecord[];
}

export type PlotFontId =
  | 'dm-sans'
  | 'inter'
  | 'ibm-plex-sans'
  | 'source-serif-4'
  | 'libre-baskerville'
  | 'roboto-slab'
  | 'space-grotesk'
  | 'jetbrains-mono';

export interface DiagramPage {
  id: string;
  name: string;
  yAxisMode: 'depth' | 'age';
  scaleMode: ScaleMode;
  uniformScale: boolean;
  reverseY: boolean;
  showExaggeration: boolean;
  showLithology: boolean;
  showDates: boolean;
  showSummary: boolean;
  showLOI: boolean;
  showConiss: boolean;
  showZones: boolean;
  showAnalogueMinDC?: boolean;
  showTotalSum?: boolean;
  showDiversity?: boolean;
  showHiatuses?: boolean;
  smoothingWindow: number; // 1 = off, 3 or 5 = moving average
  labelAngle: 0 | 30 | 45 | 60 | 90;
  pageSize: 'auto' | 'a4-landscape' | 'a4-portrait' | 'letter-landscape';
  overlayCoreIds: string[];
  // Typography & editable labels
  fontFamily?: PlotFontId;
  matchTickFont?: boolean;
  titleFontSize?: number;
  labelFontSize?: number;
  tickFontSize?: number;
  customTitle?: string;
  customSubtitle?: string;
  showSubtitle?: boolean;
  yAxisLabel?: string;
  datesHeader?: string;
  lithHeader?: string;
  loiHeader?: string;
  summaryHeader?: string;
  minDCHeader?: string;
  conissHeader?: string;
  conissXLabel?: string;
  // Grid, curve & zone styling
  showSampleGridlines?: boolean;
  showXGridlines?: boolean;
  fillOpacity?: number;
  rowHeightPx?: number;
  headerHeightPx?: number;
  shadeZones?: boolean;
  zoneLineStyle?: 'dashed' | 'solid' | 'dotted';
  paperTone?: 'white' | 'ivory';
}

export interface DiagramTemplate {
  id: string;
  name: string;
  createdAt: string;
  settings: Omit<DiagramPage, 'id' | 'name' | 'overlayCoreIds'>;
}

export interface AnalysisRecord {
  id: string;
  timestamp: string;
  coreId: string;
  coreName: string;
  module: 'Transfer Function' | 'Age-Depth' | 'Ordination' | 'Zonation' | 'Descriptive Stats' | 'Validation';
  method: string;
  parameters: Record<string, string | number | boolean>;
  summaryMetrics: Record<string, string | number>;
  warnings: string[];
}

export interface ProjectCheckpoint {
  id: string;
  label: string;
  createdAt: string;
  projectSnapshot: string; // JSON serialized ResearchProject without checkpoints
}

export interface ResearchProject {
  id: string;
  name: string;
  description: string;
  researchers: string;
  institution: string;
  siteName: string;
  latitude: number | null;
  longitude: number | null;
  elevation: number | null;
  keywords: string;
  references: string;
  notes: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  cores: CoreDataset[];
  activeCoreId: string;
  modernEnvVars: { key: string; label: string; unit: string }[];
  modernSites: ModernSite[];
  reconstructions: SavedReconstruction[];
  activeReconstructionId: string | null;
  diagramPages: DiagramPage[];
  activeDiagramPageId: string;
  templates: DiagramTemplate[];
  analysisLog: AnalysisRecord[];
  checkpoints: ProjectCheckpoint[];
}

/**
 * Compatibility adapter view passed into core-focused views so existing and new controls share clean state.
 */
export interface PaleoProject {
  id: string;
  name: string;
  siteName: string;
  coreCode: string;
  latitude: number | null;
  longitude: number | null;
  elevation: number | null;
  dataType: 'pollen' | 'diatoms' | 'multi-proxy';
  taxa: TaxonMeta[];
  samples: CoreSample[];
  dates: RadiocarbonDate[];
  lithology: LithologyUnit[];
  zones: ZoneBoundary[];
  modernEnvVars: { key: string; label: string; unit: string }[];
  modernSites: ModernSite[];
  reconstructions: SavedReconstruction[];
  activeReconstructionId: string | null;
}

export type AgeModelMethod =
  | 'linear'
  | 'pchip'
  | 'spline'
  | 'akima'
  | 'poly'
  | 'wls_linear'
  | 'loess'
  | 'smooth_spline'
  | 'bayesian_mc'
  | 'bacon_piecewise'
  | 'bchron_compound'
  | 'oxcal_psequence';

export interface AgeModelPoint {
  depth: number;
  age: number;
  lower95: number;
  upper95: number;
  sedRate: number; // cm/yr
  depTime: number; // yr/cm
  segment?: number;
}

export interface AgeModelResult {
  method: AgeModelMethod;
  polyDegree: number;
  curve: AgeModelPoint[];
  hiatusJumps?: {
    depth: number;
    label: string;
    topAge: number;
    bottomAge: number;
    gapYears: number;
  }[];
  samplePredictions: {
    sampleId: string;
    depth: number;
    age: number;
    lower95: number;
    upper95: number;
    sedRate: number;
    depTime: number;
  }[];
  rmse: number;
  r2: number;
  warnings: string[];
}

export type TransferMethod =
  | 'WA_INV'
  | 'WA_CLA'
  | 'WATOL_INV'
  | 'WATOL_CLA'
  | 'WAPLS'
  | 'PLS'
  | 'MAT';
export type DissimilarityMetric = 'SCD' | 'bray-curtis' | 'euclidean';
export type CrossValidationMode = 'LOO' | 'kfold-5' | 'kfold-10';

export interface TransferSpeciesStat {
  taxonName: string;
  occurrences: number;
  hillN2: number;
  optimum: number;
  tolerance: number;
}

export interface WAPLSComponentSummary {
  component: number;
  rmsep: number;
  r2: number;
  aveBias: number;
  maxBias: number;
  pctChange: number;
  pValue?: number; // van der Voet (1994) randomization t-test vs previous component
}

export interface TransferModernDiagnostic {
  siteId: string;
  siteName: string;
  observed: number;
  predicted: number;
  cvPredicted: number;
  residual: number;
}

export interface TransferFossilPrediction {
  sampleId: string;
  depth: number;
  age: number | null;
  predicted: number;
  error: number;
  minDC?: number;
  analogueQuality?: 'Good' | 'Fair' | 'Poor';
  extrapolationWarning?: string;
  closestAnalogues?: { siteName: string; distance: number; envValue: number }[];
}

export interface TransferTimetrack {
  axis1VarPct: number;
  axis2VarPct: number;
  modernPoints: { siteName: string; envValue: number; axis1: number; axis2: number }[];
  fossilTrajectory: {
    depth: number;
    age: number | null;
    axis1: number;
    axis2: number;
    analogueQuality?: 'Good' | 'Fair' | 'Poor';
  }[];
}

export interface TransferResult {
  method: TransferMethod;
  cvMode: CrossValidationMode;
  envVar: string;
  unit: string;
  components: number;
  kAnalogues: number;
  metric: DissimilarityMetric;
  bootstrapCycles: number;
  apparentR2: number;
  apparentRMSE: number;
  cvR2: number;
  cvRMSEP: number;
  aveBias: number;
  maxBias: number;
  p5Threshold?: number;
  p10Threshold?: number;
  unmatchedFossilTaxa: string[];
  speciesStats: TransferSpeciesStat[];
  waplsSummary?: WAPLSComponentSummary[];
  modernDiagnostics: TransferModernDiagnostic[];
  fossilPredictions: TransferFossilPrediction[];
  timetrack?: TransferTimetrack;
}

export interface ConissMergeNode {
  id: number;
  leftId: number;
  rightId: number;
  minIdx: number;
  maxIdx: number;
  dissimilarity: number;
  totalDispersion: number;
}

export interface ConissResult {
  nSamples: number;
  method: 'CONISS' | 'CONIIC';
  nodes: ConissMergeNode[];
  totalSumSquares: number;
  brokenStick: {
    zones: number;
    observedReductionPct: number;
    brokenStickPct: number;
    significant: boolean;
  }[];
  suggestedBoundaries: { depth: number; label: string }[];
}

export type OrdinationMethod = 'PCA' | 'CA' | 'DCA' | 'NMDS';
export type OrdinationTransform = 'none' | 'sqrt' | 'hellinger' | 'log1p';

export interface OrdinationResult {
  method: OrdinationMethod;
  transform: OrdinationTransform;
  eigenvalues: number[];
  varianceExplained: number[]; // %
  gradientLengthsSD?: number[]; // DCA gradient length in SD units
  stress?: number; // NMDS Kruskal stress
  totalInertia: number;
  sampleScores: {
    sampleId: string;
    depth: number;
    age: number | null;
    axis1: number;
    axis2: number;
    axis3: number;
  }[];
  speciesLoadings: {
    taxonId: string;
    name: string;
    group: TaxonGroup;
    axis1: number;
    axis2: number;
    strength: number;
  }[];
}

export interface DiversityMetricsRow {
  sampleId: string;
  depth: number;
  age: number | null;
  totalCount: number;
  pollenSum: number;
  richness: number;
  shannonH: number;
  simpson1D: number;
  evennessJ: number;
  hillN1: number;
  hillN2: number;
  chao1: number;
  bergerParker: number;
  rarefactionET: number;
  rateOfChange: number | null;
}

export interface BinnedRoCPoint {
  binIndex: number;
  binStartAge: number;
  binEndAge: number;
  binMidAge: number;
  sampleCount: number;
  rocPer100Yr: number;
  isPeak: boolean;
}

export interface BetaTurnoverRow {
  depth: number;
  age: number | null;
  seqTotal: number;
  seqReplacement: number;
  seqNestedness: number;
  cumTotal: number;
  cumReplacement: number;
  cumNestedness: number;
}

export interface IndicatorTaxonRow {
  taxonId: string;
  name: string;
  group: TaxonGroup;
  bestZone: string;
  indVal: number; // 0..100
  specificity: number; // 0..1
  fidelity: number; // 0..1
  pValue: number;
  simperPct: number;
}

export interface ZoneStatsResult {
  zoneLabels: string[];
  nSamples: number;
  permanovaF: number;
  permanovaR2: number;
  permanovaP: number;
  anosimR: number;
  anosimP: number;
  permutations: number;
  indicatorTaxa: IndicatorTaxonRow[];
}

export interface TrendTestRow {
  taxonId: string;
  name: string;
  group: TaxonGroup;
  n: number;
  mannKendallS: number;
  mannKendallZ: number;
  mannKendallP: number;
  sensSlope: number; // per 100 cm or per sample step
  direction: 'Increasing' | 'Decreasing' | 'No significant trend';
  pettittDepth: number | null;
  pettittU: number;
  pettittP: number;
}

export interface DescriptiveStatRow {
  taxonId: string;
  name: string;
  group: TaxonGroup;
  nValid: number;
  nMissing: number;
  nZero: number;
  sum: number;
  min: number;
  q25: number;
  median: number;
  mean: number;
  q75: number;
  max: number;
  sd: number;
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  location: string;
  message: string;
  suggestion: string;
}

export type ScaleMode = 'percentage' | 'concentration' | 'influx' | 'raw';
