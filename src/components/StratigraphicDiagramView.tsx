import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Crosshair,
  Download,
  Eye,
  Hand,
  Image as ImageIcon,
  Layers,
  Plus,
  Printer,
  Redo2,
  SlidersHorizontal,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CoreDataset,
  CurvePlotStyle,
  DiagramPage,
  DiagramTemplate,
  PlotFontId,
  ResearchProject,
  ScaleMode,
  TaxonGroup,
} from '../types/paleo';
import {
  computeDiversityAndRoC,
  computeSampleSums,
  estimateSampleSedRates,
  getTransformedValue,
} from '../engines/paleoMath';
import { computeSampleMinDC } from '../engines/transferFunctions';
import { GROUP_COLORS } from '../data/benchmarks';
import { runCONISS } from '../engines/ordinationZonation';
import { generateReproducibleRScript } from '../engines/rScriptGenerator';
import { canvasToTiffBlob, downloadTextFile } from '../utils/fileParsers';
import {
  LITHOLOGY_CATALOG,
  LithologyPatternDefs,
  LithologySwatch,
} from './LithologySwatch';
import { InfoTip } from './InfoTip';
import { RScriptModal } from './RScriptModal';

interface StratigraphicDiagramViewProps {
  project: ResearchProject;
  core: CoreDataset;
  onUpdateCore: (updatedCore: CoreDataset) => void;
  onUpdateProject: (updatedProject: ResearchProject) => void;
}

const PLOT_FONT_OPTIONS: { id: PlotFontId; label: string; css: string }[] = [
  { id: 'dm-sans', label: 'DM Sans (Clean Sans)', css: '"DM Sans", "Liberation Sans", Arial, sans-serif' },
  { id: 'inter', label: 'Inter (Scientific Sans)', css: '"Inter", "Liberation Sans", Arial, sans-serif' },
  { id: 'ibm-plex-sans', label: 'IBM Plex Sans (Technical Sans)', css: '"IBM Plex Sans", "Liberation Sans", Arial, sans-serif' },
  { id: 'source-serif-4', label: 'Source Serif 4 (Journal Serif)', css: '"Source Serif 4", "Liberation Serif", Georgia, serif' },
  { id: 'libre-baskerville', label: 'Libre Baskerville (Classic Serif)', css: '"Libre Baskerville", "Liberation Serif", Georgia, serif' },
  { id: 'roboto-slab', label: 'Roboto Slab (Geological Slab)', css: '"Roboto Slab", "Liberation Serif", Georgia, serif' },
  { id: 'space-grotesk', label: 'Space Grotesk (Geometric Sans)', css: '"Space Grotesk", "Liberation Sans", sans-serif' },
  { id: 'jetbrains-mono', label: 'JetBrains Mono (Monospace)', css: '"JetBrains Mono", "Liberation Mono", monospace' },
];

function movingAverage(vals: number[], win: number): number[] {
  if (win <= 1) return vals;
  const half = Math.floor(win / 2);
  return vals.map((_, i) => {
    let sum = 0;
    let cnt = 0;
    for (let d = -half; d <= half; d++) {
      const idx = i + d;
      if (idx >= 0 && idx < vals.length) {
        sum += vals[idx];
        cnt++;
      }
    }
    return cnt > 0 ? sum / cnt : vals[i];
  });
}

export const StratigraphicDiagramView: React.FC<StratigraphicDiagramViewProps> = ({
  project,
  core,
  onUpdateCore,
  onUpdateProject,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const scrollViewportRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const subtitleInputRef = useRef<HTMLInputElement>(null);
  const yAxisInputRef = useRef<HTMLInputElement>(null);
  const taxonNameInputRef = useRef<HTMLInputElement>(null);

  const activePage: DiagramPage =
    project.diagramPages.find((p) => p.id === project.activeDiagramPageId) ??
    project.diagramPages[0] ?? {
      id: 'default_page',
      name: 'Primary Diagram',
      yAxisMode: 'depth',
      scaleMode: 'percentage',
      uniformScale: false,
      reverseY: false,
      showExaggeration: true,
      showLithology: true,
      showDates: true,
      showSummary: core.proxyType === 'pollen',
      showLOI: true,
      showConiss: true,
      showZones: true,
      smoothingWindow: 1,
      labelAngle: 45,
      pageSize: 'auto',
      overlayCoreIds: [],
    };

  const [styleOverride, setStyleOverride] = useState<'taxon' | CurvePlotStyle>('taxon');
  const [zoom, setZoom] = useState(1);
  const [panMode, setPanMode] = useState(false);
  const [panDrag, setPanDrag] = useState<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [placingZone, setPlacingZone] = useState(false);
  const [selectedTaxonId, setSelectedTaxonId] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState('');
  const [showTypographyPanel, setShowTypographyPanel] = useState(true);
  const [showStylePanel, setShowStylePanel] = useState(true);
  const [undoStack, setUndoStack] = useState<{ core: CoreDataset; page: DiagramPage }[]>([]);
  const [redoStack, setRedoStack] = useState<{ core: CoreDataset; page: DiagramPage }[]>([]);
  const [hoverInfo, setHoverInfo] = useState<{
    yCoord: number;
    depth: number;
    age: number | null;
    taxonName?: string;
    valueText?: string;
  } | null>(null);
  const [hiddenGroups, setHiddenGroups] = useState<Set<TaxonGroup>>(new Set());
  const [rModalOpen, setRModalOpen] = useState(false);

  const diagramRScript = useMemo(
    () =>
      generateReproducibleRScript({
        project,
        core,
        mode: 'diagram',
        yAxisMode: activePage.yAxisMode,
        scaleMode: activePage.scaleMode,
      }),
    [project, core, activePage.yAxisMode, activePage.scaleMode]
  );

  const updatePage = (patch: Partial<DiagramPage>) => {
    setUndoStack((prev) => [...prev.slice(-15), { core, page: activePage }]);
    setRedoStack([]);
    const nextPages = project.diagramPages.map((pg) =>
      pg.id === activePage.id ? { ...pg, ...patch } : pg
    );
    onUpdateProject({ ...project, diagramPages: nextPages });
  };

  const updateCoreWithHistory = (nextCore: CoreDataset) => {
    setUndoStack((prev) => [...prev.slice(-15), { core, page: activePage }]);
    setRedoStack([]);
    onUpdateCore(nextCore);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, { core, page: activePage }]);
    onUpdateCore(prev.core);
    onUpdateProject({
      ...project,
      cores: project.cores.map((c) => (c.id === prev.core.id ? prev.core : c)),
      diagramPages: project.diagramPages.map((pg) =>
        pg.id === prev.page.id ? prev.page : pg
      ),
    });
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, { core, page: activePage }]);
    onUpdateCore(next.core);
    onUpdateProject({
      ...project,
      cores: project.cores.map((c) => (c.id === next.core.id ? next.core : c)),
      diagramPages: project.diagramPages.map((pg) =>
        pg.id === next.page.id ? next.page : pg
      ),
    });
  };

  const sortedSamples = useMemo(
    () => [...core.samples].sort((a, b) => a.depth - b.depth),
    [core.samples]
  );
  const sampleSums = useMemo(() => computeSampleSums(sortedSamples, core.taxa), [sortedSamples, core.taxa]);
  const sedRates = useMemo(() => estimateSampleSedRates(sortedSamples), [sortedSamples]);
  const diversityRows = useMemo(
    () => computeDiversityAndRoC(sortedSamples, core.taxa),
    [sortedSamples, core.taxa]
  );
  const diversityById = useMemo(
    () => new Map(diversityRows.map((r) => [r.sampleId, r])),
    [diversityRows]
  );

  const coniss = useMemo(
    () => runCONISS(sortedSamples, core.taxa, Math.max(2, core.zones.length + 1)),
    [sortedSamples, core.taxa, core.zones.length]
  );

  const visibleTaxa = useMemo(
    () => core.taxa.filter((t) => t.showInDiagram && !hiddenGroups.has(t.group)),
    [core.taxa, hiddenGroups]
  );
  const hiddenTaxa = useMemo(
    () => core.taxa.filter((t) => !t.showInDiagram),
    [core.taxa]
  );

  // Secondary overlay cores (DIA-001 multi-proxy independent interval support)
  const overlayCores = useMemo(
    () =>
      project.cores.filter(
        (c) => c.id !== core.id && activePage.overlayCoreIds.includes(c.id)
      ),
    [project.cores, core.id, activePage.overlayCoreIds]
  );

  const activeReconstruction = useMemo(
    () =>
      project.reconstructions.find((r) => r.id === project.activeReconstructionId) ??
      project.reconstructions[0] ??
      null,
    [project.reconstructions, project.activeReconstructionId]
  );

  const visibleReconstructions = useMemo(() => {
    if (project.reconstructions.length === 0) return [];
    return project.reconstructions.filter(
      (r) =>
        r.showOnDiagram === true ||
        (r.showOnDiagram === undefined && r.id === activeReconstruction?.id)
    );
  }, [project.reconstructions, activeReconstruction]);

  const fallbackMinDC = useMemo(() => {
    if (project.modernSites.length < 3 || sortedSamples.length === 0) return null;
    return computeSampleMinDC({
      modernSites: project.modernSites,
      fossilSamples: sortedSamples,
      taxa: core.taxa,
      metric: 'SCD',
    });
  }, [project.modernSites, sortedSamples, core.taxa]);

  const effectiveMinDC = useMemo(() => {
    const recWithMinDC =
      visibleReconstructions.find((r) => r.values.some((v) => v.minDC !== undefined)) ??
      (activeReconstruction?.values.some((v) => v.minDC !== undefined)
        ? activeReconstruction
        : null);
    if (recWithMinDC) {
      return {
        p5Threshold: recWithMinDC.p5Threshold,
        p10Threshold: recWithMinDC.p10Threshold,
        values: recWithMinDC.values
          .filter((v) => v.minDC !== undefined)
          .map((v) => ({ depth: v.depth, minDC: v.minDC as number })),
      };
    }
    if (fallbackMinDC) {
      return {
        p5Threshold: fallbackMinDC.p5Threshold,
        p10Threshold: fallbackMinDC.p10Threshold,
        values: fallbackMinDC.values.map((v) => ({ depth: v.depth, minDC: v.minDC })),
      };
    }
    return null;
  }, [visibleReconstructions, activeReconstruction, fallbackMinDC]);

  const yValues = useMemo(() => {
    if (sortedSamples.length === 0) return { min: 0, max: 100 };
    if (activePage.yAxisMode === 'age') {
      const ages = [
        ...sortedSamples.map((s) => s.age ?? s.depth * 20),
        ...overlayCores.flatMap((oc) => oc.samples.map((s) => s.age ?? s.depth * 20)),
      ];
      return { min: Math.min(...ages), max: Math.max(...ages) };
    }
    const minLith = core.lithology.length
      ? Math.min(...core.lithology.map((l) => l.topDepth), ...sortedSamples.map((s) => s.depth))
      : Math.min(...sortedSamples.map((s) => s.depth));
    const maxLith = core.lithology.length
      ? Math.max(...core.lithology.map((l) => l.bottomDepth), ...sortedSamples.map((s) => s.depth))
      : Math.max(...sortedSamples.map((s) => s.depth));
    return { min: minLith, max: maxLith };
  }, [sortedSamples, overlayCores, activePage.yAxisMode, core.lithology]);

  const depthToAge = (d: number): number => {
    if (sortedSamples.length === 0) return d * 20;
    const pts = sortedSamples.map((s) => ({ d: s.depth, a: s.age ?? s.depth * 20 }));
    if (d <= pts[0].d) return pts[0].a;
    if (d >= pts[pts.length - 1].d) return pts[pts.length - 1].a;
    for (let i = 0; i < pts.length - 1; i++) {
      if (d >= pts[i].d && d <= pts[i + 1].d) {
        const t = (d - pts[i].d) / (pts[i + 1].d - pts[i].d || 1);
        return pts[i].a + t * (pts[i + 1].a - pts[i].a);
      }
    }
    return pts[0].a;
  };

  // Typography & style settings
  const selectedFontMeta =
    PLOT_FONT_OPTIONS.find((f) => f.id === (activePage.fontFamily ?? 'dm-sans')) ??
    PLOT_FONT_OPTIONS[0];
  const plotFont = selectedFontMeta.css;
  const tickFont = activePage.matchTickFont
    ? plotFont
    : '"JetBrains Mono", "Liberation Mono", monospace';
  const titleFontSize = activePage.titleFontSize ?? 14;
  const labelFontSize = activePage.labelFontSize ?? 10.5;
  const tickFontSize = activePage.tickFontSize ?? 8.5;
  const rowHeightPx = activePage.rowHeightPx ?? 19;
  const TOP_HEADER = activePage.headerHeightPx ?? 160;
  const BOTTOM_PAD = activePage.showLithology && core.lithology.length > 0 ? 78 : 52;
  const PLOT_HEIGHT = Math.max(360, sortedSamples.length * rowHeightPx);
  const SVG_HEIGHT = TOP_HEADER + PLOT_HEIGHT + BOTTOM_PAD;
  const paperFill = activePage.paperTone === 'ivory' ? '#fdfcf7' : '#ffffff';
  const showSampleGridlines = activePage.showSampleGridlines ?? true;
  const showXGridlines = activePage.showXGridlines ?? false;
  const fillOpacity =
    activePage.fillOpacity ?? (activePage.smoothingWindow > 1 ? 0.45 : 0.78);
  const showSubtitle = activePage.showSubtitle ?? true;
  const zoneDash =
    activePage.zoneLineStyle === 'solid'
      ? undefined
      : activePage.zoneLineStyle === 'dotted'
      ? '2 3'
      : '6 4';

  const defaultTitle = `${project.name} — ${core.name} (${core.coreCode})`;
  const displayTitle = activePage.customTitle?.trim()
    ? activePage.customTitle
    : defaultTitle;

  const defaultSubtitle = [
    project.siteName,
    `Scale: ${
      core.proxyType === 'geochemistry' || core.proxyType === 'isotopes'
        ? 'Measured Units (‰ / ratios)'
        : activePage.scaleMode === 'percentage'
        ? '% Total Sum'
        : activePage.scaleMode === 'concentration'
        ? 'Concentration (/cm³)'
        : activePage.scaleMode === 'influx'
        ? 'Influx / PAR (/cm²/yr)'
        : 'Raw Counts'
    }`,
    activePage.smoothingWindow > 1
      ? `Smoothing: ${activePage.smoothingWindow}-pt Moving Avg`
      : null,
    overlayCores.length > 0
      ? `Overlays: ${overlayCores.map((c) => c.coreCode).join(', ')}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const displaySubtitle = activePage.customSubtitle?.trim()
    ? activePage.customSubtitle
    : defaultSubtitle;

  const yAxisText = activePage.yAxisLabel?.trim()
    ? activePage.yAxisLabel
    : activePage.yAxisMode === 'depth'
    ? 'Depth (cm)'
    : 'Calibrated Age (cal yr BP)';
  const datesHeaderText = activePage.datesHeader?.trim() || 'Ages';
  const lithHeaderText = activePage.lithHeader?.trim() || 'Lith.';
  const loiHeaderText = activePage.loiHeader?.trim() || 'LOI (%)';
  const summaryHeaderText = activePage.summaryHeader?.trim() || 'Summary (%)';
  const conissHeaderText = activePage.conissHeader?.trim() || 'CONISS';
  const conissXLabelText =
    activePage.conissXLabel?.trim() || 'Total Sum of Squares';
  const minDCHeaderText = activePage.minDCHeader?.trim() || 'MinDC';

  const yToPx = (depthVal: number, explicitAge?: number | null): number => {
    const val = activePage.yAxisMode === 'age' ? explicitAge ?? depthToAge(depthVal) : depthVal;
    const span = Math.max(1e-6, yValues.max - yValues.min);
    const ratio = (val - yValues.min) / span;
    const adj = activePage.reverseY ? 1 - ratio : ratio;
    return TOP_HEADER + adj * PLOT_HEIGHT;
  };

  const pxToDepth = (py: number): number => {
    const rawRatio = Math.min(1, Math.max(0, (py - TOP_HEADER) / PLOT_HEIGHT));
    const ratio = activePage.reverseY ? 1 - rawRatio : rawRatio;
    if (activePage.yAxisMode === 'depth') {
      return yValues.min + ratio * (yValues.max - yValues.min);
    }
    const targetAge = yValues.min + ratio * (yValues.max - yValues.min);
    if (sortedSamples.length < 2) return targetAge / 20;
    const pts = sortedSamples.map((s) => ({ d: s.depth, a: s.age ?? s.depth * 20 }));
    for (let i = 0; i < pts.length - 1; i++) {
      if (targetAge >= pts[i].a && targetAge <= pts[i + 1].a) {
        const t = (targetAge - pts[i].a) / (pts[i + 1].a - pts[i].a || 1);
        return pts[i].d + t * (pts[i + 1].d - pts[i].d);
      }
    }
    return pts[pts.length - 1].d;
  };

  let cursorX = 76;
  const dateColX = cursorX;
  const dateColW = activePage.showDates && core.dates.length > 0 ? 78 : 0;
  cursorX += dateColW;

  const lithColX = cursorX;
  const lithColW = activePage.showLithology && core.lithology.length > 0 ? 34 : 0;
  cursorX += lithColW + (lithColW > 0 ? 12 : 0);

  const hasLOI = activePage.showLOI && sortedSamples.some((s) => s.loi !== null);
  const loiColX = cursorX;
  const loiColW = hasLOI ? 82 : 0;
  cursorX += loiColW + (loiColW > 0 ? 10 : 0);

  const niceCeiling = (v: number, mode: ScaleMode): number => {
    if (mode === 'percentage') {
      if (v <= 10) return 10;
      if (v <= 20) return 20;
      if (v <= 30) return 30;
      if (v <= 50) return 50;
      if (v <= 80) return 80;
      return 100;
    }
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1, v))));
    const norm = v / mag;
    const nice = norm <= 1.5 ? 1.5 : norm <= 2 ? 2 : norm <= 3 ? 3 : norm <= 5 ? 5 : 10;
    return nice * mag;
  };

  const taxonTracks = useMemo(() => {
    const rawTracks = visibleTaxa.map((t) => {
      const vals = sortedSamples.map((s) =>
        getTransformedValue(s, t, activePage.scaleMode, sampleSums[s.id] ?? 0, sedRates[s.id] ?? 0.05)
      );
      const minVal = vals.length > 0 ? Math.min(...vals) : 0;
      const maxVal = vals.length > 0 ? Math.max(...vals) : 1;
      return { taxon: t, vals, minVal, maxVal, sourceSamples: sortedSamples, isOverlay: false };
    });

    const overlayTracks = overlayCores.flatMap((oc) => {
      const ocSorted = [...oc.samples].sort((a, b) => a.depth - b.depth);
      const ocSums = computeSampleSums(ocSorted, oc.taxa);
      const ocRates = estimateSampleSedRates(ocSorted);
      return oc.taxa
        .filter((t) => t.showInDiagram)
        .map((t) => {
          const vals = ocSorted.map((s) =>
            getTransformedValue(
              s,
              t,
              t.group === 'Geochemistry' ? 'raw' : activePage.scaleMode,
              ocSums[s.id] ?? 0,
              ocRates[s.id] ?? 0.05
            )
          );
          const minVal = vals.length > 0 ? Math.min(...vals) : 0;
          const maxVal = vals.length > 0 ? Math.max(...vals) : 1;
          return {
            taxon: t,
            vals,
            minVal,
            maxVal,
            sourceSamples: ocSorted,
            isOverlay: true,
            overlayCode: oc.coreCode,
          };
        });
    });

    const combined = [...rawTracks, ...overlayTracks];
    const positiveCeil = Math.max(10, ...combined.map((tr) => Math.max(1e-6, tr.maxVal)));
    const uniformCeil = niceCeiling(positiveCeil, activePage.scaleMode);

    return combined.map((tr) => {
      const isSigned = tr.minVal < 0;
      let domainMin = 0;
      let domainMax = 10;

      if (isSigned) {
        const span = Math.max(0.4, tr.maxVal - tr.minVal);
        domainMin = Math.floor((tr.minVal - span * 0.08) * 10) / 10;
        const autoMax = Math.ceil((tr.maxVal + span * 0.08) * 10) / 10;
        domainMax =
          tr.taxon.fixedMax !== null && tr.taxon.fixedMax !== undefined && tr.taxon.fixedMax > domainMin
            ? tr.taxon.fixedMax
            : autoMax;
      } else {
        const safeMax = Math.max(1e-6, tr.maxVal);
        domainMax =
          tr.taxon.fixedMax && tr.taxon.fixedMax > 0
            ? tr.taxon.fixedMax
            : activePage.uniformScale && tr.taxon.group !== 'Geochemistry'
            ? uniformCeil
            : niceCeiling(safeMax, tr.taxon.group === 'Geochemistry' ? 'raw' : activePage.scaleMode);
      }

      const width = isSigned
        ? 96
        : activePage.uniformScale
        ? 92
        : Math.max(66, Math.min(136, 56 + (domainMax / Math.max(1, uniformCeil)) * 78));
      const smoothed = movingAverage(tr.vals, activePage.smoothingWindow);
      return { ...tr, domainMin, domainMax, isSigned, width, smoothed };
    });
  }, [
    visibleTaxa,
    overlayCores,
    sortedSamples,
    activePage.scaleMode,
    activePage.uniformScale,
    activePage.smoothingWindow,
    sampleSums,
    sedRates,
  ]);

  const placedTracks = taxonTracks.map((tr) => {
    const x = cursorX;
    cursorX += tr.width + 8;
    return { ...tr, x };
  });

  const hasSumTaxa = core.taxa.some((t) => t.includeInSum);
  const summaryColX = cursorX;
  const summaryColW = activePage.showSummary && hasSumTaxa ? 116 : 0;
  cursorX += summaryColW + (summaryColW > 0 ? 10 : 0);

  const totalSumColX = cursorX;
  const totalSumColW = activePage.showTotalSum && sortedSamples.length > 0 ? 74 : 0;
  cursorX += totalSumColW + (totalSumColW > 0 ? 10 : 0);

  const divColX = cursorX;
  const divColW = activePage.showDiversity && diversityRows.length > 0 ? 78 : 0;
  cursorX += divColW + (divColW > 0 ? 10 : 0);

  const placedReconstructions = visibleReconstructions.map((rec, idx) => {
    const x = cursorX;
    const width = 108;
    cursorX += width + 10;
    return { rec, x, width, idx };
  });

  const hasMinDCData = Boolean(effectiveMinDC && effectiveMinDC.values.length > 0);
  const showMinDCCol = (activePage.showAnalogueMinDC ?? true) && hasMinDCData;
  const minDCColX = cursorX;
  const minDCColW = showMinDCCol ? 94 : 0;
  cursorX += minDCColW + (minDCColW > 0 ? 10 : 0);

  const zoneColX = cursorX;
  const zoneColW = activePage.showZones && core.zones.length > 0 ? 54 : 0;
  cursorX += zoneColW;

  const conissColX = cursorX;
  const conissColW = activePage.showConiss && coniss.nodes.length > 0 ? 132 : 0;
  cursorX += conissColW + 24;

  const SVG_WIDTH = Math.max(720, cursorX);
  const showHiatusLines = (activePage.showHiatuses ?? true) && (core.hiatuses?.length ?? 0) > 0;

  const yTicks = useMemo(() => {
    const span = Math.max(1, yValues.max - yValues.min);
    const stepRaw = span / 8;
    const mag = Math.pow(10, Math.floor(Math.log10(stepRaw)));
    const norm = stepRaw / mag;
    const step = (norm <= 1.5 ? 1 : norm <= 3 ? 2 : norm <= 7 ? 5 : 10) * mag;
    const start = Math.ceil(yValues.min / step) * step;
    const ticks: number[] = [];
    for (let v = start; v <= yValues.max + 1e-6; v += step) ticks.push(Number(v.toFixed(2)));
    return ticks;
  }, [yValues]);

  const conissLines = useMemo(() => {
    if (!activePage.showConiss || coniss.nodes.length === 0 || sortedSamples.length < 2) return [];
    const maxDisp = Math.max(1e-6, ...coniss.nodes.map((nd) => nd.totalDispersion));
    const leafY = sortedSamples.map((s) => yToPx(s.depth, s.age));
    const coords = new Map<number, { x: number; y: number }>();
    for (let i = 0; i < sortedSamples.length; i++) {
      coords.set(i, { x: conissColX, y: leafY[i] });
    }
    const segs: { x1: number; y1: number; x2: number; y2: number }[] = [];
    for (const nd of coniss.nodes) {
      const left = coords.get(nd.leftId);
      const right = coords.get(nd.rightId);
      if (!left || !right) continue;
      const nx = conissColX + (nd.totalDispersion / maxDisp) * (conissColW - 14);
      segs.push({ x1: left.x, y1: left.y, x2: nx, y2: left.y });
      segs.push({ x1: right.x, y1: right.y, x2: nx, y2: right.y });
      segs.push({ x1: nx, y1: left.y, x2: nx, y2: right.y });
      coords.set(nd.id, { x: nx, y: (left.y + right.y) / 2 });
    }
    return segs;
  }, [
    activePage.showConiss,
    activePage.reverseY,
    activePage.yAxisMode,
    rowHeightPx,
    TOP_HEADER,
    coniss,
    sortedSamples,
    conissColX,
    conissColW,
    yValues,
  ]);

  const zoneBands = useMemo(() => {
    if (!activePage.showZones || !activePage.shadeZones || core.zones.length === 0) return [];
    const ys = core.zones
      .map((z) => yToPx(z.depth))
      .filter((y) => y >= TOP_HEADER && y <= TOP_HEADER + PLOT_HEIGHT)
      .sort((a, b) => a - b);
    const edges = [TOP_HEADER, ...ys, TOP_HEADER + PLOT_HEIGHT];
    const bands: { y: number; h: number; shade: boolean }[] = [];
    for (let i = 0; i < edges.length - 1; i++) {
      const h = edges[i + 1] - edges[i];
      if (h > 1) bands.push({ y: edges[i], h, shade: i % 2 === 1 });
    }
    return bands;
  }, [
    activePage.showZones,
    activePage.shadeZones,
    activePage.reverseY,
    activePage.yAxisMode,
    rowHeightPx,
    TOP_HEADER,
    core.zones,
    PLOT_HEIGHT,
    yValues,
  ]);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / zoom;
    const py = (e.clientY - rect.top) / zoom;

    if (placingZone && py >= TOP_HEADER && py <= TOP_HEADER + PLOT_HEIGHT) {
      const depth = Number(pxToDepth(py).toFixed(1));
      const newZone = {
        id: `z_${Date.now()}`,
        depth,
        label: `Z-${core.zones.length + 1}`,
        source: 'manual' as const,
      };
      updateCoreWithHistory({
        ...core,
        zones: [...core.zones, newZone].sort((a, b) => a.depth - b.depth),
      });
      setPlacingZone(false);
      return;
    }

    // Click-to-edit Figure Title, Subtitle, or Y-axis label
    if (py <= 34 && px >= 16) {
      setShowTypographyPanel(true);
      setTimeout(() => titleInputRef.current?.focus(), 20);
      return;
    }
    if (py > 34 && py <= 52 && px >= 16) {
      setShowTypographyPanel(true);
      setTimeout(() => subtitleInputRef.current?.focus(), 20);
      return;
    }
    if (px <= 42 && py >= TOP_HEADER && py <= TOP_HEADER + PLOT_HEIGHT) {
      setShowTypographyPanel(true);
      setTimeout(() => yAxisInputRef.current?.focus(), 20);
      return;
    }

    // Interactive column & header selection (DIA-008)
    for (const tr of placedTracks) {
      if (!tr.isOverlay && px >= tr.x && px <= tr.x + tr.width && py >= 48 && py <= TOP_HEADER + PLOT_HEIGHT) {
        setSelectedTaxonId(tr.taxon.id);
        if (py < TOP_HEADER) {
          setTimeout(() => taxonNameInputRef.current?.focus(), 20);
        }
        return;
      }
    }
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / zoom;
    const py = (e.clientY - rect.top) / zoom;
    if (py < TOP_HEADER || py > TOP_HEADER + PLOT_HEIGHT) {
      setHoverInfo(null);
      return;
    }
    const depth = pxToDepth(py);
    let nearest = sortedSamples[0];
    let bestDiff = Infinity;
    for (const s of sortedSamples) {
      const diff = Math.abs(s.depth - depth);
      if (diff < bestDiff) {
        bestDiff = diff;
        nearest = s;
      }
    }
    let taxonName: string | undefined;
    let valueText: string | undefined;
    for (const tr of placedTracks) {
      if (px >= tr.x && px <= tr.x + tr.width) {
        let bestIdx = 0;
        let minD = Infinity;
        tr.sourceSamples.forEach((s, idx) => {
          const d = Math.abs(s.depth - depth);
          if (d < minD) {
            minD = d;
            bestIdx = idx;
          }
        });
        const val = tr.vals[bestIdx] ?? 0;
        taxonName = tr.taxon.name;
        valueText =
          activePage.scaleMode === 'percentage' && tr.taxon.group !== 'Geochemistry'
            ? `${val.toFixed(1)}%`
            : `${Math.abs(val) < 100 ? val.toFixed(2) : Math.round(val)}${tr.taxon.unit ? ` ${tr.taxon.unit}` : ''}`;
        break;
      }
    }
    if (!taxonName && totalSumColW > 0 && px >= totalSumColX && px <= totalSumColX + totalSumColW && nearest) {
      const row = diversityById.get(nearest.id);
      taxonName = 'Total Count Sum';
      valueText = String(Math.round(row?.totalCount ?? sampleSums[nearest.id] ?? 0));
    } else if (!taxonName && divColW > 0 && px >= divColX && px <= divColX + divColW && nearest) {
      const row = diversityById.get(nearest.id);
      taxonName = "Shannon H'";
      valueText = row ? row.shannonH.toFixed(2) : '—';
    } else if (!taxonName && placedReconstructions.length > 0) {
      for (const pr of placedReconstructions) {
        if (px >= pr.x && px <= pr.x + pr.width && pr.rec.values.length > 0) {
          const pt = pr.rec.values.reduce((best, cur) =>
            Math.abs(cur.depth - depth) < Math.abs(best.depth - depth) ? cur : best
          );
          taxonName = pr.rec.label;
          valueText = `${pt.predicted.toFixed(2)} ± ${pt.error.toFixed(2)} ${pr.rec.unit}`;
          break;
        }
      }
    }
    if (!taxonName && minDCColW > 0 && effectiveMinDC && px >= minDCColX && px <= minDCColX + minDCColW) {
      const vals = effectiveMinDC.values;
      if (vals.length > 0) {
        const pt = vals.reduce((best, cur) =>
          Math.abs(cur.depth - depth) < Math.abs(best.depth - depth) ? cur : best
        );
        taxonName = minDCHeaderText;
        valueText = pt.minDC.toFixed(3);
      }
    }
    setHoverInfo({
      yCoord: py,
      depth: Number(depth.toFixed(1)),
      age: nearest?.age ?? Math.round(depthToAge(depth)),
      taxonName,
      valueText,
    });
  };

  const exportSVG = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    downloadTextFile(`${core.coreCode || 'diagram'}_stratigraphic.svg`, source, 'image/svg+xml');
  };

  const exportZonesCSV = () => {
    const header = 'Zone_Label,Depth_cm,Source';
    const rows = [...core.zones]
      .sort((a, b) => a.depth - b.depth)
      .map((z) => `"${z.label.replace(/"/g, '""')}",${z.depth},${z.source}`);
    downloadTextFile(`${core.coreCode || 'core'}_zones.csv`, [header, ...rows].join('\n'), 'text/csv');
  };

  const exportRaster = (format: 'png' | 'tiff') => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2.5;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(SVG_WIDTH * scale);
      canvas.height = Math.round(SVG_HEIGHT * scale);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = paperFill;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        if (format === 'png') {
          canvas.toBlob((blob) => {
            if (blob) {
              const dlUrl = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = dlUrl;
              a.download = `${core.coreCode || 'diagram'}_300dpi.png`;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(dlUrl);
            }
          }, 'image/png');
        } else {
          const tiffBlob = canvasToTiffBlob(canvas);
          const dlUrl = URL.createObjectURL(tiffBlob);
          const a = document.createElement('a');
          a.href = dlUrl;
          a.download = `${core.coreCode || 'diagram'}_300dpi.tiff`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(dlUrl);
        }
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const moveTaxonOrder = (taxonId: string, dir: -1 | 1) => {
    const idx = core.taxa.findIndex((t) => t.id === taxonId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= core.taxa.length) return;
    const copy = [...core.taxa];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    updateCoreWithHistory({ ...core, taxa: copy });
  };

  const selectedTaxon = core.taxa.find((t) => t.id === selectedTaxonId) ?? null;

  const saveAsTemplate = () => {
    const name = templateName.trim() || `${activePage.name} Template`;
    const { id: _i, name: _n, overlayCoreIds: _o, ...settings } = activePage;
    const tpl: DiagramTemplate = {
      id: `tpl_${Date.now()}`,
      name,
      createdAt: new Date().toISOString(),
      settings,
    };
    onUpdateProject({ ...project, templates: [...project.templates, tpl] });
    setTemplateName('');
  };

  const applyTemplate = (tplId: string) => {
    const tpl = project.templates.find((t) => t.id === tplId);
    if (!tpl) return;
    updatePage(tpl.settings);
  };

  const addGraphPage = () => {
    const newPg: DiagramPage = {
      ...activePage,
      id: `dp_${Date.now()}`,
      name: `Figure ${project.diagramPages.length + 1}`,
    };
    onUpdateProject({
      ...project,
      diagramPages: [...project.diagramPages, newPg],
      activeDiagramPageId: newPg.id,
    });
  };

  const presentGroups = useMemo(
    () => Array.from(new Set(core.taxa.map((t) => t.group))),
    [core.taxa]
  );

  return (
    <div className="flex flex-col lg:flex-row gap-4 h-full min-h-[700px]">
      {/* Left Inspector Sidebar */}
      <aside className="no-print w-full lg:w-[330px] shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 overflow-y-auto space-y-4">
        {/* Selected Column Contextual Editor (DIA-004 / DIA-008) */}
        {selectedTaxon && (
          <div className="p-3 bg-sky-50/60 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded-md space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`font-semibold text-sky-950 dark:text-sky-200 truncate ${
                  (selectedTaxon.italicLabel ?? selectedTaxon.group !== 'Geochemistry') ? 'italic' : ''
                }`}
              >
                {selectedTaxon.name}
              </span>
              <button
                type="button"
                onClick={() => setSelectedTaxonId(null)}
                className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer shrink-0"
              >
                Done
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">
                  Display Label
                </label>
                <input
                  ref={taxonNameInputRef}
                  type="text"
                  value={selectedTaxon.name}
                  onChange={(e) =>
                    updateCoreWithHistory({
                      ...core,
                      taxa: core.taxa.map((t) =>
                        t.id === selectedTaxon.id ? { ...t, name: e.target.value } : t
                      ),
                    })
                  }
                  className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">
                  Unit
                </label>
                <input
                  type="text"
                  placeholder="%, ‰"
                  value={selectedTaxon.unit ?? ''}
                  onChange={(e) =>
                    updateCoreWithHistory({
                      ...core,
                      taxa: core.taxa.map((t) =>
                        t.id === selectedTaxon.id ? { ...t, unit: e.target.value } : t
                      ),
                    })
                  }
                  className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">Fixed X Max</label>
                <input
                  type="number"
                  placeholder="Auto"
                  value={selectedTaxon.fixedMax ?? ''}
                  onChange={(e) => {
                    const v = e.target.value.trim() === '' ? null : Number(e.target.value);
                    updateCoreWithHistory({
                      ...core,
                      taxa: core.taxa.map((t) =>
                        t.id === selectedTaxon.id ? { ...t, fixedMax: v } : t
                      ),
                    });
                  }}
                  className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">Style</label>
                <select
                  value={selectedTaxon.plotStyle}
                  onChange={(e) =>
                    updateCoreWithHistory({
                      ...core,
                      taxa: core.taxa.map((t) =>
                        t.id === selectedTaxon.id
                          ? { ...t, plotStyle: e.target.value as CurvePlotStyle }
                          : t
                      ),
                    })
                  }
                  className="w-full px-1.5 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="silhouette">Silhouette</option>
                  <option value="bar">Bar</option>
                  <option value="line">Line</option>
                  <option value="silhouette-bar">Sil+Bar</option>
                  <option value="symbol">Symbol</option>
                  <option value="presence">Presence</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 items-center">
              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">Exaggeration</label>
                <select
                  value={selectedTaxon.exaggeration}
                  onChange={(e) =>
                    updateCoreWithHistory({
                      ...core,
                      taxa: core.taxa.map((t) =>
                        t.id === selectedTaxon.id
                          ? { ...t, exaggeration: Number(e.target.value) as 1 | 5 | 10 }
                          : t
                      ),
                    })
                  }
                  className="w-full px-1.5 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value={1}>1× (None)</option>
                  <option value={5}>5× Outline</option>
                  <option value={10}>10× Outline</option>
                </select>
              </div>
              <div>
                <label className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">
                  <span>Stroke Width</span>
                  <span className="font-mono">{(selectedTaxon.lineWidth ?? 1.2).toFixed(1)}</span>
                </label>
                <input
                  type="range"
                  min={0.6}
                  max={3.0}
                  step={0.2}
                  value={selectedTaxon.lineWidth ?? 1.2}
                  onChange={(e) =>
                    updateCoreWithHistory({
                      ...core,
                      taxa: core.taxa.map((t) =>
                        t.id === selectedTaxon.id ? { ...t, lineWidth: Number(e.target.value) } : t
                      ),
                    })
                  }
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </div>
            </div>

            <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300 pt-0.5">
              <span>Italicize Taxon Label</span>
              <input
                type="checkbox"
                checked={selectedTaxon.italicLabel ?? selectedTaxon.group !== 'Geochemistry'}
                onChange={(e) =>
                  updateCoreWithHistory({
                    ...core,
                    taxa: core.taxa.map((t) =>
                      t.id === selectedTaxon.id ? { ...t, italicLabel: e.target.checked } : t
                    ),
                  })
                }
                className="w-4 h-4 accent-sky-600"
              />
            </label>

            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => moveTaxonOrder(selectedTaxon.id, -1)}
                  className="p-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  title="Move Left"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveTaxonOrder(selectedTaxon.id, 1)}
                  className="p-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  title="Move Right"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                type="color"
                value={selectedTaxon.color}
                onChange={(e) =>
                  updateCoreWithHistory({
                    ...core,
                    taxa: core.taxa.map((t) =>
                      t.id === selectedTaxon.id ? { ...t, color: e.target.value } : t
                    ),
                  })
                }
                className="w-7 h-6 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                title="Curve color"
              />
              <button
                type="button"
                onClick={() => {
                  updateCoreWithHistory({
                    ...core,
                    taxa: core.taxa.map((t) =>
                      t.id === selectedTaxon.id ? { ...t, showInDiagram: false } : t
                    ),
                  });
                  setSelectedTaxonId(null);
                }}
                className="px-2 py-1 text-[11px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Hide
              </button>
            </div>
          </div>
        )}

        {!selectedTaxon && (
          <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
            <strong className="text-slate-800 dark:text-slate-200">Quick Editing:</strong> Click the title, subtitle, Y-axis label, or any taxon column header directly on the figure to jump right to its editor.
          </div>
        )}

        {/* Typography & Editable Labels */}
        <div>
          <button
            type="button"
            onClick={() => setShowTypographyPanel((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              Typography &amp; Labels
            </span>
            {showTypographyPanel ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>

          {showTypographyPanel && (
            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">
                  Open-Source Font Family
                </label>
                <select
                  value={activePage.fontFamily ?? 'dm-sans'}
                  onChange={(e) => updatePage({ fontFamily: e.target.value as PlotFontId })}
                  className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  {PLOT_FONT_OPTIONS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                <span>Match Axis Numbers to Font</span>
                <input
                  type="checkbox"
                  checked={activePage.matchTickFont ?? false}
                  onChange={(e) => updatePage({ matchTickFont: e.target.checked })}
                  className="w-4 h-4 accent-sky-600"
                />
              </label>

              <div className="grid grid-cols-3 gap-2 pt-0.5">
                <div>
                  <label className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Title</span>
                    <span className="font-mono">{titleFontSize}px</span>
                  </label>
                  <input
                    type="range"
                    min={11}
                    max={20}
                    step={0.5}
                    value={titleFontSize}
                    onChange={(e) => updatePage({ titleFontSize: Number(e.target.value) })}
                    className="w-full accent-sky-600 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Labels</span>
                    <span className="font-mono">{labelFontSize}px</span>
                  </label>
                  <input
                    type="range"
                    min={8}
                    max={14}
                    step={0.5}
                    value={labelFontSize}
                    onChange={(e) => updatePage({ labelFontSize: Number(e.target.value) })}
                    className="w-full accent-sky-600 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Ticks</span>
                    <span className="font-mono">{tickFontSize}px</span>
                  </label>
                  <input
                    type="range"
                    min={7}
                    max={11}
                    step={0.5}
                    value={tickFontSize}
                    onChange={(e) => updatePage({ tickFontSize: Number(e.target.value) })}
                    className="w-full accent-sky-600 cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">
                  Figure Title
                </label>
                <input
                  ref={titleInputRef}
                  type="text"
                  placeholder={defaultTitle}
                  value={activePage.customTitle ?? ''}
                  onChange={(e) => updatePage({ customTitle: e.target.value })}
                  className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-0.5">
                  <label className="text-[11px] text-slate-600 dark:text-slate-400">
                    Subtitle / Metadata Line
                  </label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showSubtitle}
                      onChange={(e) => updatePage({ showSubtitle: e.target.checked })}
                      className="w-3.5 h-3.5 accent-sky-600"
                    />
                    Show
                  </label>
                </div>
                <input
                  ref={subtitleInputRef}
                  type="text"
                  disabled={!showSubtitle}
                  placeholder={defaultSubtitle}
                  value={activePage.customSubtitle ?? ''}
                  onChange={(e) => updatePage({ customSubtitle: e.target.value })}
                  className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-0.5">
                  Vertical Axis Title
                </label>
                <input
                  ref={yAxisInputRef}
                  type="text"
                  placeholder={activePage.yAxisMode === 'depth' ? 'Depth (cm)' : 'Calibrated Age (cal yr BP)'}
                  value={activePage.yAxisLabel ?? ''}
                  onChange={(e) => updatePage({ yAxisLabel: e.target.value })}
                  className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                <div>
                  <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">Dates Header</label>
                  <input
                    type="text"
                    placeholder="Ages"
                    value={activePage.datesHeader ?? ''}
                    onChange={(e) => updatePage({ datesHeader: e.target.value })}
                    className="w-full px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">Lithology Header</label>
                  <input
                    type="text"
                    placeholder="Lith."
                    value={activePage.lithHeader ?? ''}
                    onChange={(e) => updatePage({ lithHeader: e.target.value })}
                    className="w-full px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">LOI Header</label>
                  <input
                    type="text"
                    placeholder="LOI (%)"
                    value={activePage.loiHeader ?? ''}
                    onChange={(e) => updatePage({ loiHeader: e.target.value })}
                    className="w-full px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">Summary Header</label>
                  <input
                    type="text"
                    placeholder="Summary (%)"
                    value={activePage.summaryHeader ?? ''}
                    onChange={(e) => updatePage({ summaryHeader: e.target.value })}
                    className="w-full px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">CONISS Header</label>
                  <input
                    type="text"
                    placeholder="CONISS"
                    value={activePage.conissHeader ?? ''}
                    onChange={(e) => updatePage({ conissHeader: e.target.value })}
                    className="w-full px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">CONISS X-Axis</label>
                  <input
                    type="text"
                    placeholder="Total Sum of Squares"
                    value={activePage.conissXLabel ?? ''}
                    onChange={(e) => updatePage({ conissXLabel: e.target.value })}
                    className="w-full px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                {hasMinDCData && (
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">MinDC Header</label>
                    <input
                      type="text"
                      placeholder="MinDC"
                      value={activePage.minDCHeader ?? ''}
                      onChange={(e) => updatePage({ minDCHeader: e.target.value })}
                      className="w-full px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex-1 min-w-0">
                  <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                    Graph Page Tab Name
                  </label>
                  <input
                    type="text"
                    value={activePage.name}
                    onChange={(e) => updatePage({ name: e.target.value })}
                    className="w-full px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updatePage({
                      customTitle: '',
                      customSubtitle: '',
                      yAxisLabel: '',
                      datesHeader: '',
                      lithHeader: '',
                      loiHeader: '',
                      summaryHeader: '',
                      conissHeader: '',
                      conissXLabel: '',
                      minDCHeader: '',
                    })
                  }
                  className="mt-4 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded cursor-pointer shrink-0"
                  title="Restore automatic titles and headers"
                >
                  Reset Text
                </button>
              </div>
            </div>
          )}
        </div>

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* Axes, Curves & Grid */}
        <div>
          <button
            type="button"
            onClick={() => setShowStylePanel((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2.5 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              Axes, Curves &amp; Grid
            </span>
            {showStylePanel ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>

          {showStylePanel && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded">
                <button
                  type="button"
                  onClick={() => updatePage({ yAxisMode: 'depth' })}
                  className={`py-1.5 rounded font-medium cursor-pointer ${
                    activePage.yAxisMode === 'depth'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Depth (cm)
                </button>
                <button
                  type="button"
                  onClick={() => updatePage({ yAxisMode: 'age' })}
                  className={`py-1.5 rounded font-medium cursor-pointer ${
                    activePage.yAxisMode === 'age'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Age (cal BP)
                </button>
              </div>

              <div>
                <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300 mb-1 font-medium">
                  <span>Abundance Transform</span>
                  <InfoTip
                    title="Stratigraphic Scale Basis"
                    text="Percentage calculates % of taxa marked 'In Sum'. Concentration uses exotic Lycopodium spike counts & volume; Influx/PAR multiplies concentration by sedimentation rate."
                  />
                </label>
                <select
                  value={activePage.scaleMode}
                  onChange={(e) => updatePage({ scaleMode: e.target.value as ScaleMode })}
                  className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  <option value="percentage">Percentage (% Sum)</option>
                  <option value="concentration">Concentration (grains/cm³)</option>
                  <option value="influx">Influx / PAR (grains/cm²/yr)</option>
                  <option value="raw">Raw Counts</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">Global Curve Style</label>
                <select
                  value={styleOverride}
                  onChange={(e) => setStyleOverride(e.target.value as 'taxon' | CurvePlotStyle)}
                  className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  <option value="taxon">Per-Taxon Setting</option>
                  <option value="silhouette">All Silhouettes</option>
                  <option value="bar">All Bar Histograms</option>
                  <option value="line">All Unfilled Lines</option>
                  <option value="silhouette-bar">Silhouette + Bars</option>
                  <option value="symbol">Symbol Points</option>
                  <option value="presence">Presence / Absence (●)</option>
                </select>
              </div>

              <div>
                <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300 mb-1 font-medium">
                  <span>Moving Average Smoothing</span>
                  <InfoTip
                    title="Moving Average Overlay"
                    text="Draws a smoothed 3-point or 5-point trend line across the silhouette curve to highlight long-term shifts without altering stored data."
                  />
                </label>
                <select
                  value={activePage.smoothingWindow}
                  onChange={(e) => updatePage({ smoothingWindow: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  <option value={1}>Off (Raw unsmoothed data)</option>
                  <option value={3}>3-point Moving Average Overlay</option>
                  <option value={5}>5-point Moving Average Overlay</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">Label Angle</label>
                <div className="grid grid-cols-5 gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded font-mono">
                  {([0, 30, 45, 60, 90] as const).map((ang) => (
                    <button
                      key={ang}
                      type="button"
                      onClick={() => updatePage({ labelAngle: ang })}
                      className={`py-1 rounded cursor-pointer ${
                        activePage.labelAngle === ang
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {ang}°
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <div>
                  <label className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Header Margin Height</span>
                    <span className="font-mono">{TOP_HEADER} px</span>
                  </label>
                  <input
                    type="range"
                    min={130}
                    max={230}
                    step={5}
                    value={TOP_HEADER}
                    onChange={(e) => updatePage({ headerHeightPx: Number(e.target.value) })}
                    className="w-full accent-sky-600 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Vertical Sample Spacing</span>
                    <span className="font-mono">{rowHeightPx} px</span>
                  </label>
                  <input
                    type="range"
                    min={14}
                    max={32}
                    step={1}
                    value={rowHeightPx}
                    onChange={(e) => updatePage({ rowHeightPx: Number(e.target.value) })}
                    className="w-full accent-sky-600 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Silhouette Fill Opacity</span>
                    <span className="font-mono">{Math.round(fillOpacity * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min={0.25}
                    max={1}
                    step={0.05}
                    value={fillOpacity}
                    onChange={(e) => updatePage({ fillOpacity: Number(e.target.value) })}
                    className="w-full accent-sky-600 cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">Paper Background</label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded">
                  <button
                    type="button"
                    onClick={() => updatePage({ paperTone: 'white' })}
                    className={`py-1 rounded font-medium cursor-pointer ${
                      (activePage.paperTone ?? 'white') === 'white'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Crisp White
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePage({ paperTone: 'ivory' })}
                    className={`py-1 rounded font-medium cursor-pointer ${
                      activePage.paperTone === 'ivory'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Warm Ivory
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 pt-1 text-slate-700 dark:text-slate-300">
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Reverse Vertical Axis</span>
                  <input
                    type="checkbox"
                    checked={activePage.reverseY}
                    onChange={(e) => updatePage({ reverseY: e.target.checked })}
                    className="w-4 h-4 accent-sky-600"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="inline-flex items-center gap-1">
                    <span>Uniform X-Axis Scale</span>
                    <InfoTip text="Forces all percentage/count taxa onto an identical X-axis maximum so relative abundances compare proportionally across columns." />
                  </span>
                  <input
                    type="checkbox"
                    checked={activePage.uniformScale}
                    onChange={(e) => updatePage({ uniformScale: e.target.checked })}
                    className="w-4 h-4 accent-sky-600"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="inline-flex items-center gap-1">
                    <span>5×/10× Exaggeration Outlines</span>
                    <InfoTip text="Plots a dashed multiplied curve so rare herb, aquatic, or indicator taxa remain visible." />
                  </span>
                  <input
                    type="checkbox"
                    checked={activePage.showExaggeration}
                    onChange={(e) => updatePage({ showExaggeration: e.target.checked })}
                    className="w-4 h-4 accent-sky-600"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Horizontal Sample Gridlines</span>
                  <input
                    type="checkbox"
                    checked={showSampleGridlines}
                    onChange={(e) => updatePage({ showSampleGridlines: e.target.checked })}
                    className="w-4 h-4 accent-sky-600"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Vertical X-Tick Gridlines</span>
                  <input
                    type="checkbox"
                    checked={showXGridlines}
                    onChange={(e) => updatePage({ showXGridlines: e.target.checked })}
                    className="w-4 h-4 accent-sky-600"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Multi-Proxy Core Overlays (DIA-001) */}
        {project.cores.length > 1 && (
          <>
            <hr className="border-slate-200 dark:border-slate-800" />
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2 flex items-center gap-1">
                <span>Multi-Proxy Core Overlays</span>
                <InfoTip
                  title="Combine Cores on One Diagram"
                  text="Aligns secondary proxy cores (e.g. XRF, stable isotopes, charcoal) along the same Depth or Age axis—even if sampling intervals differ."
                />
              </h3>
              <div className="space-y-1.5 text-xs">
                {project.cores
                  .filter((c) => c.id !== core.id)
                  .map((oc) => {
                    const checked = activePage.overlayCoreIds.includes(oc.id);
                    return (
                      <label key={oc.id} className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                        <span className="truncate">{oc.name}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...activePage.overlayCoreIds, oc.id]
                              : activePage.overlayCoreIds.filter((id) => id !== oc.id);
                            updatePage({ overlayCoreIds: next });
                          }}
                          className="w-4 h-4 accent-sky-600"
                        />
                      </label>
                    );
                  })}
              </div>
            </div>
          </>
        )}

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* Diagram Columns */}
        <div>
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
            Columns &amp; Zones
          </h3>
          <div className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
            <label className="flex items-center justify-between cursor-pointer">
              <span>Lithology Column</span>
              <input type="checkbox" checked={activePage.showLithology} onChange={(e) => updatePage({ showLithology: e.target.checked })} className="w-4 h-4 accent-sky-600" />
            </label>
            {activePage.showLithology && (
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded space-y-2">
                <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                  Lithology Symbol Key
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {LITHOLOGY_CATALOG.map((item) => (
                    <div key={item.value} className="flex items-center gap-1.5 min-w-0" title={item.description}>
                      <LithologySwatch type={item.value} width={22} height={14} />
                      <span className="text-[10px] text-slate-700 dark:text-slate-300 truncate">{item.label.split(' / ')[0]}</span>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                  Edit depth intervals &amp; symbols under Data Matrix → Dates &amp; Lithology.
                </p>
              </div>
            )}
            <label className="flex items-center justify-between cursor-pointer">
              <span>Chronology Markers (14C / 210Pb)</span>
              <input type="checkbox" checked={activePage.showDates} onChange={(e) => updatePage({ showDates: e.target.checked })} className="w-4 h-4 accent-sky-600" />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Loss-on-Ignition (LOI %)</span>
              <input type="checkbox" checked={activePage.showLOI} onChange={(e) => updatePage({ showLOI: e.target.checked })} className="w-4 h-4 accent-sky-600" />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Summary Composition</span>
              <input type="checkbox" checked={activePage.showSummary} onChange={(e) => updatePage({ showSummary: e.target.checked })} className="w-4 h-4 accent-sky-600" />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Total Count Sum (n)</span>
              <input type="checkbox" checked={activePage.showTotalSum ?? false} onChange={(e) => updatePage({ showTotalSum: e.target.checked })} className="w-4 h-4 accent-sky-600" />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Shannon Diversity (H&apos;)</span>
              <input type="checkbox" checked={activePage.showDiversity ?? false} onChange={(e) => updatePage({ showDiversity: e.target.checked })} className="w-4 h-4 accent-sky-600" />
            </label>
            <label
              className={`flex items-center justify-between ${
                hasMinDCData ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
              }`}
              title={
                hasMinDCData
                  ? 'Show Nearest-Modern-Analogue Dissimilarity (MinDC) track'
                  : 'Import or load a Modern Training Set (≥3 sites) to compute MinDC'
              }
            >
              <span className="inline-flex items-center gap-1 min-w-0">
                <span className="truncate">Analogue Dissimilarity (MinDC)</span>
                {!hasMinDCData && (
                  <span className="text-[10px] text-slate-400 shrink-0">(Needs modern set)</span>
                )}
                <InfoTip text="Plots Nearest-Modern-Analogue Squared Chord Distance (MinDC) directly on the diagram with 5th & 10th percentile quality thresholds." />
              </span>
              <input
                type="checkbox"
                disabled={!hasMinDCData}
                checked={hasMinDCData && (activePage.showAnalogueMinDC ?? true)}
                onChange={(e) => updatePage({ showAnalogueMinDC: e.target.checked })}
                className="w-4 h-4 accent-sky-600 shrink-0"
              />
            </label>
            {project.reconstructions.length > 0 && (
              <div className="p-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Reconstructed Environment &amp; RSL
                </div>
                {project.reconstructions.map((rec) => {
                  const checked =
                    rec.showOnDiagram === true ||
                    (rec.showOnDiagram === undefined && rec.id === activeReconstruction?.id);
                  return (
                    <label
                      key={rec.id}
                      className="flex items-center justify-between gap-2 cursor-pointer text-[11px] text-slate-700 dark:text-slate-300"
                    >
                      <span className="truncate">
                        {rec.label} ({rec.unit})
                      </span>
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
                        className="w-3.5 h-3.5 accent-sky-600 shrink-0"
                      />
                    </label>
                  );
                })}
              </div>
            )}
            {(core.hiatuses?.length ?? 0) > 0 && (
              <label className="flex items-center justify-between cursor-pointer">
                <span>Hiatus Break Horizons</span>
                <input
                  type="checkbox"
                  checked={activePage.showHiatuses ?? true}
                  onChange={(e) => updatePage({ showHiatuses: e.target.checked })}
                  className="w-4 h-4 accent-sky-600"
                />
              </label>
            )}
            <label className="flex items-center justify-between cursor-pointer">
              <span>CONISS Dendrogram</span>
              <input type="checkbox" checked={activePage.showConiss} onChange={(e) => updatePage({ showConiss: e.target.checked })} className="w-4 h-4 accent-sky-600" />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Zone Boundaries</span>
              <input type="checkbox" checked={activePage.showZones} onChange={(e) => updatePage({ showZones: e.target.checked })} className="w-4 h-4 accent-sky-600" />
            </label>
            {activePage.showZones && (
              <div className="pl-2 border-l-2 border-slate-200 dark:border-slate-700 space-y-1.5 py-0.5">
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Alternating Zone Shading</span>
                  <input
                    type="checkbox"
                    checked={activePage.shadeZones ?? false}
                    onChange={(e) => updatePage({ shadeZones: e.target.checked })}
                    className="w-4 h-4 accent-sky-600"
                  />
                </label>
                <div className="flex items-center justify-between gap-2">
                  <span>Boundary Line</span>
                  <select
                    value={activePage.zoneLineStyle ?? 'dashed'}
                    onChange={(e) =>
                      updatePage({ zoneLineStyle: e.target.value as 'dashed' | 'solid' | 'dotted' })
                    }
                    className="px-2 py-0.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                  >
                    <option value="dashed">Dashed</option>
                    <option value="solid">Solid</option>
                    <option value="dotted">Dotted</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setPlacingZone(!placingZone)}
            className={`w-full mt-2.5 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer ${
              placingZone
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            {placingZone ? 'Click Diagram to Place Zone...' : 'Click Diagram to Add Zone'}
          </button>

          {core.zones.length > 0 && (
            <div className="mt-2 space-y-1.5">
              <div className="max-h-36 overflow-y-auto space-y-1">
                {core.zones.map((z) => (
                  <div key={z.id} className="flex items-center gap-1.5 text-xs px-2 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded">
                    <input
                      type="number"
                      step="0.5"
                      value={z.depth}
                      onChange={(e) => {
                        const d = Number(e.target.value);
                        if (Number.isNaN(d)) return;
                        updateCoreWithHistory({
                          ...core,
                          zones: core.zones.map((x) => (x.id === z.id ? { ...x, depth: d } : x)),
                        });
                      }}
                      className="w-14 px-1 py-0.5 text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200"
                      title="Zone depth (cm)"
                    />
                    <span className="text-[10px] text-slate-400">cm</span>
                    <input
                      type="text"
                      value={z.label}
                      onChange={(e) =>
                        updateCoreWithHistory({
                          ...core,
                          zones: core.zones.map((x) =>
                            x.id === z.id ? { ...x, label: e.target.value } : x
                          ),
                        })
                      }
                      className="flex-1 min-w-0 px-1.5 py-0.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200"
                      title="Rename zone label"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateCoreWithHistory({
                          ...core,
                          zones: core.zones.filter((x) => x.id !== z.id),
                        })
                      }
                      className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0"
                      title="Delete zone"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={exportZonesCSV}
                className="w-full inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                Export Zones CSV
              </button>
            </div>
          )}
        </div>

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* Group Visibility */}
        <div>
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
            Ecological Groups
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {presentGroups.map((g) => {
              const active = !hiddenGroups.has(g);
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    const next = new Set(hiddenGroups);
                    if (next.has(g)) next.delete(g);
                    else next.add(g);
                    setHiddenGroups(next);
                  }}
                  className={`px-2 py-1 text-xs font-medium rounded border transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 dark:bg-sky-600 text-white border-slate-900 dark:border-sky-600'
                      : 'bg-white dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {g}
                </button>
              );
            })}
          </div>
        </div>

        {/* Restore Hidden Taxa */}
        {hiddenTaxa.length > 0 && (
          <>
            <hr className="border-slate-200 dark:border-slate-800" />
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                  Hidden Curves ({hiddenTaxa.length})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    updateCoreWithHistory({
                      ...core,
                      taxa: core.taxa.map((t) => ({ ...t, showInDiagram: true })),
                    })
                  }
                  className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Show All
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {hiddenTaxa.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      updateCoreWithHistory({
                        ...core,
                        taxa: core.taxa.map((x) =>
                          x.id === t.id ? { ...x, showInDiagram: true } : x
                        ),
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded border border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-sky-950/50 cursor-pointer"
                    title="Restore curve to diagram"
                  >
                    <Eye className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                    <span className="truncate max-w-[140px]">{t.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* Templates (DIA-010) */}
        <div className="space-y-2 text-xs">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
            Layout Templates
          </h3>
          {project.templates.length > 0 && (
            <select
              defaultValue=""
              onChange={(e) => e.target.value && applyTemplate(e.target.value)}
              className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
            >
              <option value="">Apply saved template...</option>
              {project.templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
          )}
          <div className="flex gap-1.5">
            <input
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="New template name"
              className="flex-1 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs"
            />
            <button
              type="button"
              onClick={saveAsTemplate}
              title="Save current layout as template"
              className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Stratigraphic Canvas */}
      <div className="flex-1 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden min-w-0">
        {/* Graph Book Pages + Action Ribbon */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-950 rounded">
              {project.diagramPages.map((pg) => (
                <button
                  key={pg.id}
                  type="button"
                  onClick={() => onUpdateProject({ ...project, activeDiagramPageId: pg.id })}
                  className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer ${
                    pg.id === activePage.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {pg.name}
                </button>
              ))}
              <button
                type="button"
                onClick={addGraphPage}
                title="Duplicate / Add graph book page"
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>

            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {hoverInfo ? (
                <span className="text-sky-700 dark:text-sky-400 font-medium inline-flex items-center gap-1">
                  <Crosshair className="w-3.5 h-3.5" />
                  {hoverInfo.depth} cm · {hoverInfo.age ?? '—'} cal BP
                  {hoverInfo.taxonName ? ` · ${hoverInfo.taxonName}: ${hoverInfo.valueText}` : ''}
                </span>
              ) : (
                'Click any column to customize · Hover for probe'
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="p-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300 disabled:opacity-35 cursor-pointer"
              title="Undo diagram edit"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="p-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300 disabled:opacity-35 cursor-pointer"
              title="Redo diagram edit"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setPanMode((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium border rounded cursor-pointer transition-colors ${
                panMode
                  ? 'bg-sky-600 border-sky-600 text-white'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
              title="Toggle Drag-to-Pan Canvas Mode (or use the bottom/side scrollbars)"
            >
              <Hand className="w-3.5 h-3.5" />
              Pan
            </button>

            <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.1).toFixed(2))))}
                className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.1).toFixed(2))))}
                className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={exportSVG}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded hover:bg-slate-800 dark:hover:bg-sky-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              SVG
            </button>
            <button
              type="button"
              onClick={() => exportRaster('png')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              PNG
            </button>
            <button
              type="button"
              onClick={() => exportRaster('tiff')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              TIFF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => setRModalOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              title="View reproducible rioja strat.plot + CONISS R script"
            >
              <Code2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              R Script
            </button>
          </div>
        </div>

        {/* SVG Figure Viewport with High-Visibility Scrollbars & Drag-to-Pan */}
        <div
          ref={scrollViewportRef}
          onMouseDown={(e) => {
            if (!panMode || e.button !== 0 || !scrollViewportRef.current) return;
            e.preventDefault();
            setPanDrag({
              startX: e.clientX,
              startY: e.clientY,
              scrollLeft: scrollViewportRef.current.scrollLeft,
              scrollTop: scrollViewportRef.current.scrollTop,
            });
          }}
          onMouseMove={(e) => {
            if (!panDrag || !scrollViewportRef.current) return;
            scrollViewportRef.current.scrollLeft = panDrag.scrollLeft - (e.clientX - panDrag.startX);
            scrollViewportRef.current.scrollTop = panDrag.scrollTop - (e.clientY - panDrag.startY);
          }}
          onMouseUp={() => setPanDrag(null)}
          onMouseLeave={() => setPanDrag(null)}
          className="flex-1 overflow-auto diagram-scroll p-6 bg-slate-100/60 dark:bg-slate-950"
        >
          <div
            className="inline-block border border-slate-200 dark:border-slate-700 shadow-xs"
            style={{ width: SVG_WIDTH * zoom, height: SVG_HEIGHT * zoom, backgroundColor: paperFill }}
          >
            <svg
              ref={svgRef}
              xmlns="http://www.w3.org/2000/svg"
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              width={SVG_WIDTH * zoom}
              height={SVG_HEIGHT * zoom}
              onClick={panMode ? undefined : handleSvgClick}
              onMouseMove={handleSvgMouseMove}
              onMouseLeave={() => setHoverInfo(null)}
              className={`select-none ${
                panMode
                  ? panDrag
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : placingZone
                  ? 'cursor-row-resize'
                  : 'cursor-crosshair'
              }`}
            >
              <LithologyPatternDefs prefix="lith-" />

              <rect width={SVG_WIDTH} height={SVG_HEIGHT} fill={paperFill} />

              {/* Alternating Zone Shading Bands (behind tracks) */}
              {zoneBands.map(
                (band, idx) =>
                  band.shade && (
                    <rect
                      key={idx}
                      x={68}
                      y={band.y}
                      width={Math.max(0, conissColX + conissColW - 68)}
                      height={band.h}
                      fill="#e2e8f0"
                      fillOpacity="0.28"
                    />
                  )
              )}

              {/* Figure Title & Metadata */}
              <text
                x={24}
                y={26}
                fontFamily={plotFont}
                fontSize={titleFontSize}
                fontWeight="700"
                fill="#0f172a"
                style={{ cursor: 'pointer' }}
              >
                <title>Click to edit figure title</title>
                {displayTitle}
              </text>
              {showSubtitle && (
                <text
                  x={24}
                  y={26 + Math.max(15, titleFontSize * 1.15)}
                  fontFamily={plotFont}
                  fontSize={Math.max(8, titleFontSize - 4)}
                  fill="#475569"
                  style={{ cursor: 'pointer' }}
                >
                  <title>Click to edit subtitle</title>
                  {displaySubtitle}
                </text>
              )}

              {/* Left Y-Axis */}
              <line x1={68} y1={TOP_HEADER} x2={68} y2={TOP_HEADER + PLOT_HEIGHT} stroke="#0f172a" strokeWidth="1.2" />
              <text
                x={18}
                y={TOP_HEADER + PLOT_HEIGHT / 2}
                transform={`rotate(-90, 18, ${TOP_HEADER + PLOT_HEIGHT / 2})`}
                textAnchor="middle"
                fontFamily={plotFont}
                fontSize={Math.max(9.5, labelFontSize)}
                fontWeight="600"
                fill="#0f172a"
                style={{ cursor: 'pointer' }}
              >
                <title>Click to edit vertical axis label</title>
                {yAxisText}
              </text>

              {yTicks.map((tick) => {
                const span = Math.max(1e-6, yValues.max - yValues.min);
                const ratio = (tick - yValues.min) / span;
                const py = TOP_HEADER + (activePage.reverseY ? 1 - ratio : ratio) * PLOT_HEIGHT;
                return (
                  <g key={tick}>
                    <line x1={62} y1={py} x2={68} y2={py} stroke="#0f172a" strokeWidth="1" />
                    <text
                      x={58}
                      y={py + 3.5}
                      textAnchor="end"
                      fontFamily={tickFont}
                      fontSize={tickFontSize + 1}
                      fill="#334155"
                    >
                      {Math.round(tick)}
                    </text>
                  </g>
                );
              })}

              {/* Radiocarbon Age Control Column */}
              {dateColW > 0 && (
                <g>
                  <text
                    x={dateColX + dateColW / 2}
                    y={TOP_HEADER - 12}
                    textAnchor="middle"
                    fontFamily={plotFont}
                    fontSize={labelFontSize}
                    fontWeight="600"
                    fill="#334155"
                  >
                    {datesHeaderText}
                  </text>
                  {core.dates
                    .filter((d) => d.active)
                    .map((d) => {
                      const py = yToPx(d.depth, d.calAge);
                      if (py < TOP_HEADER - 4 || py > TOP_HEADER + PLOT_HEIGHT + 4) return null;
                      return (
                        <g key={d.id}>
                          <line x1={dateColX + 4} y1={py} x2={dateColX + 14} y2={py} stroke="#0f172a" strokeWidth="1.5" />
                          <circle cx={dateColX + 9} cy={py} r={2.5} fill="#0284c7" />
                          <text x={dateColX + 17} y={py + 3} fontFamily={tickFont} fontSize={Math.max(7, tickFontSize - 0.5)} fill="#0f172a">
                            {d.calAge}±{Math.round((d.calMax - d.calMin) / 2)}
                          </text>
                        </g>
                      );
                    })}
                </g>
              )}

              {/* Lithology Column */}
              {lithColW > 0 && (
                <g>
                  <text
                    x={lithColX + lithColW / 2}
                    y={TOP_HEADER - 12}
                    textAnchor="middle"
                    fontFamily={plotFont}
                    fontSize={labelFontSize}
                    fontWeight="600"
                    fill="#334155"
                  >
                    {lithHeaderText}
                  </text>
                  {core.lithology.map((u) => {
                    const ya = yToPx(u.topDepth);
                    const yb = yToPx(u.bottomDepth);
                    const y1 = Math.max(TOP_HEADER, Math.min(ya, yb));
                    const y2 = Math.min(TOP_HEADER + PLOT_HEIGHT, Math.max(ya, yb));
                    if (y2 <= y1) return null;
                    return (
                      <rect
                        key={u.id}
                        x={lithColX}
                        y={y1}
                        width={lithColW}
                        height={y2 - y1}
                        fill={`url(#lith-${u.lithology})`}
                        stroke="#334155"
                        strokeWidth="1"
                      />
                    );
                  })}
                </g>
              )}

              {/* LOI % Column */}
              {loiColW > 0 && (
                <g>
                  <text
                    x={activePage.labelAngle === 0 ? loiColX + loiColW / 2 : loiColX + 6}
                    y={TOP_HEADER - 12}
                    textAnchor={activePage.labelAngle === 0 ? 'middle' : 'start'}
                    transform={
                      activePage.labelAngle === 0
                        ? undefined
                        : `rotate(-${activePage.labelAngle}, ${loiColX + 6}, ${TOP_HEADER - 12})`
                    }
                    fontFamily={plotFont}
                    fontSize={labelFontSize}
                    fontWeight="600"
                    fill="#334155"
                  >
                    {loiHeaderText}
                  </text>
                  <line x1={loiColX} y1={TOP_HEADER} x2={loiColX} y2={TOP_HEADER + PLOT_HEIGHT} stroke="#0f172a" strokeWidth="1" />
                  <line x1={loiColX} y1={TOP_HEADER + PLOT_HEIGHT} x2={loiColX + loiColW} y2={TOP_HEADER + PLOT_HEIGHT} stroke="#475569" strokeWidth="0.9" />
                  {[0, 50, 100].map((tk) => {
                    const tx = loiColX + (tk / 100) * loiColW;
                    return (
                      <g key={tk}>
                        {showXGridlines && tk > 0 && (
                          <line
                            x1={tx}
                            y1={TOP_HEADER}
                            x2={tx}
                            y2={TOP_HEADER + PLOT_HEIGHT}
                            stroke="#e2e8f0"
                            strokeWidth="0.7"
                            strokeDasharray="2 2"
                          />
                        )}
                        <line x1={tx} y1={TOP_HEADER + PLOT_HEIGHT} x2={tx} y2={TOP_HEADER + PLOT_HEIGHT + 4} stroke="#475569" strokeWidth="0.9" />
                        <text x={tx} y={TOP_HEADER + PLOT_HEIGHT + 14} textAnchor="middle" fontFamily={tickFont} fontSize={tickFontSize} fill="#475569">
                          {tk}
                        </text>
                      </g>
                    );
                  })}
                  <polyline
                    fill="none"
                    stroke="#475569"
                    strokeWidth="1.6"
                    points={sortedSamples
                      .filter((s) => s.loi !== null)
                      .map((s) => {
                        const x = loiColX + (Math.min(100, Math.max(0, s.loi ?? 0)) / 100) * loiColW;
                        const y = yToPx(s.depth, s.age);
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ')}
                  />
                </g>
              )}

              {/* Taxon & Overlay Stratigraphic Curves */}
              {placedTracks.map((tr) => {
                const { taxon, vals, smoothed, domainMin, domainMax, isSigned, width, x, sourceSamples, isOverlay } = tr;
                const activeStyle = styleOverride === 'taxon' ? taxon.plotStyle : styleOverride;
                const isSelected = taxon.id === selectedTaxonId;
                const isItalic = taxon.italicLabel ?? taxon.group !== 'Geochemistry';
                const span = Math.max(1e-6, domainMax - domainMin);
                const valToPx = (v: number) =>
                  x + Math.max(0, Math.min(width, ((v - domainMin) / span) * width));
                const zeroPx = domainMin < 0 && domainMax > 0 ? valToPx(0) : x;

                const pts = sourceSamples.map((s, idx) => {
                  const y = yToPx(s.depth, s.age);
                  const val = vals[idx] ?? 0;
                  const sVal = smoothed[idx] ?? val;
                  const px = valToPx(val);
                  const spx = valToPx(sVal);
                  const exagPx = isSigned ? px : valToPx(val * taxon.exaggeration);
                  return { y, px, spx, exagPx, val };
                });

                const polyPoints =
                  pts.length > 0
                    ? `${zeroPx.toFixed(1)},${pts[0].y} ` +
                      pts.map((p) => `${p.px.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
                      ` ${zeroPx.toFixed(1)},${pts[pts.length - 1].y}`
                    : '';

                const exagPoints = pts.map((p) => `${p.exagPx.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                const midTick = domainMin + span / 2;
                const formatTick = (v: number) => {
                  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(0)}k`;
                  if (span <= 25 && Math.abs(v - Math.round(v)) > 0.05) return v.toFixed(1);
                  return String(Math.round(v));
                };

                return (
                  <g key={`${taxon.id}_${isOverlay ? 'ov' : 'main'}`}>
                    {isSelected && (
                      <rect
                        x={x - 2}
                        y={TOP_HEADER - 4}
                        width={width + 4}
                        height={PLOT_HEIGHT + 8}
                        fill="#0284c7"
                        fillOpacity="0.06"
                        stroke="#0284c7"
                        strokeDasharray="3 3"
                      />
                    )}

                    <rect x={x} y={TOP_HEADER - 6} width={width} height={3} fill={taxon.color} />

                    <text
                      x={activePage.labelAngle === 0 ? x + width / 2 : x + 6}
                      y={TOP_HEADER - 13}
                      textAnchor={activePage.labelAngle === 0 ? 'middle' : 'start'}
                      transform={
                        activePage.labelAngle === 0
                          ? undefined
                          : `rotate(-${activePage.labelAngle}, ${x + 6}, ${TOP_HEADER - 13})`
                      }
                      fontFamily={plotFont}
                      fontSize={labelFontSize}
                      fontStyle={isItalic ? 'italic' : 'normal'}
                      fontWeight="600"
                      fill="#0f172a"
                      style={{ cursor: isOverlay ? 'default' : 'pointer' }}
                    >
                      <title>{isOverlay ? `${taxon.name} (Overlay)` : 'Click to edit taxon label or curve'}</title>
                      {taxon.name}
                      {taxon.unit && taxon.unit !== '%' ? ` (${taxon.unit})` : ''}
                      {activePage.showExaggeration && !isSigned && taxon.exaggeration > 1
                        ? ` (${taxon.exaggeration}×)`
                        : ''}
                    </text>

                    <line x1={x} y1={TOP_HEADER} x2={x} y2={TOP_HEADER + PLOT_HEIGHT} stroke="#0f172a" strokeWidth="1" />

                    {showXGridlines && (
                      <>
                        <line
                          x1={x + width / 2}
                          y1={TOP_HEADER}
                          x2={x + width / 2}
                          y2={TOP_HEADER + PLOT_HEIGHT}
                          stroke="#e2e8f0"
                          strokeWidth="0.7"
                          strokeDasharray="2 2"
                        />
                        <line
                          x1={x + width}
                          y1={TOP_HEADER}
                          x2={x + width}
                          y2={TOP_HEADER + PLOT_HEIGHT}
                          stroke="#e2e8f0"
                          strokeWidth="0.7"
                          strokeDasharray="2 2"
                        />
                      </>
                    )}

                    {domainMin < 0 && domainMax > 0 && (
                      <line
                        x1={zeroPx}
                        y1={TOP_HEADER}
                        x2={zeroPx}
                        y2={TOP_HEADER + PLOT_HEIGHT}
                        stroke="#94a3b8"
                        strokeWidth="0.9"
                        strokeDasharray="3 3"
                      />
                    )}

                    {showSampleGridlines &&
                      pts.map((p, idx) => (
                        <line key={idx} x1={x} y1={p.y} x2={x + width} y2={p.y} stroke="#f1f5f9" strokeWidth="0.6" />
                      ))}

                    {activePage.showExaggeration && !isSigned && taxon.exaggeration > 1 && (
                      <polyline
                        fill="none"
                        stroke={taxon.color}
                        strokeOpacity="0.45"
                        strokeWidth="1"
                        strokeDasharray="3 2"
                        points={exagPoints}
                      />
                    )}

                    {(activeStyle === 'silhouette' || activeStyle === 'silhouette-bar') && (
                      <polygon
                        points={polyPoints}
                        fill={taxon.color}
                        fillOpacity={fillOpacity}
                        stroke={taxon.color}
                        strokeWidth={taxon.lineWidth ?? 1}
                      />
                    )}

                    {activeStyle === 'line' && (
                      <polyline
                        fill="none"
                        stroke={taxon.color}
                        strokeWidth={taxon.lineWidth ?? 1.6}
                        points={pts.map((p) => `${p.px.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                      />
                    )}

                    {(activeStyle === 'bar' || activeStyle === 'silhouette-bar') &&
                      pts.map((p, idx) => (
                        <line
                          key={idx}
                          x1={zeroPx}
                          y1={p.y}
                          x2={p.px}
                          y2={p.y}
                          stroke={activeStyle === 'bar' ? taxon.color : '#0f172a'}
                          strokeWidth={activeStyle === 'bar' ? 4.2 : 1.1}
                        />
                      ))}

                    {activeStyle === 'symbol' && (
                      <>
                        <polyline
                          fill="none"
                          stroke={taxon.color}
                          strokeWidth={taxon.lineWidth ?? 1}
                          points={pts.map((p) => `${p.px.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                        />
                        {pts.map((p, idx) => (
                          <circle key={idx} cx={p.px} cy={p.y} r={2.5} fill={taxon.color} />
                        ))}
                      </>
                    )}

                    {activeStyle === 'presence' &&
                      pts.map((p, idx) =>
                        p.val !== 0 ? (
                          <circle key={idx} cx={x + width * 0.35} cy={p.y} r={3} fill={taxon.color} />
                        ) : null
                      )}

                    {/* Smoothed Trend Overlay (DIA-009) */}
                    {activePage.smoothingWindow > 1 && (
                      <polyline
                        fill="none"
                        stroke="#0f172a"
                        strokeWidth="1.8"
                        points={pts.map((p) => `${p.spx.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                      />
                    )}

                    <line
                      x1={x}
                      y1={TOP_HEADER + PLOT_HEIGHT}
                      x2={x + width}
                      y2={TOP_HEADER + PLOT_HEIGHT}
                      stroke="#334155"
                      strokeWidth="0.9"
                    />
                    {[
                      { val: domainMin, tx: x },
                      { val: midTick, tx: x + width / 2 },
                      { val: domainMax, tx: x + width },
                    ].map((tk, i) => (
                      <g key={i}>
                        <line
                          x1={tk.tx}
                          y1={TOP_HEADER + PLOT_HEIGHT}
                          x2={tk.tx}
                          y2={TOP_HEADER + PLOT_HEIGHT + 4}
                          stroke="#334155"
                          strokeWidth="0.9"
                        />
                        <text
                          x={tk.tx}
                          y={TOP_HEADER + PLOT_HEIGHT + 14}
                          textAnchor="middle"
                          fontFamily={tickFont}
                          fontSize={tickFontSize}
                          fill="#475569"
                        >
                          {formatTick(tk.val)}
                        </text>
                      </g>
                    ))}
                  </g>
                );
              })}

              {/* Summary Composition Column (Dynamic across Pollen & Non-Pollen Proxies) */}
              {summaryColW > 0 && (
                <g>
                  <text
                    x={activePage.labelAngle === 0 ? summaryColX + summaryColW / 2 : summaryColX + 6}
                    y={TOP_HEADER - 13}
                    textAnchor={activePage.labelAngle === 0 ? 'middle' : 'start'}
                    transform={
                      activePage.labelAngle === 0
                        ? undefined
                        : `rotate(-${activePage.labelAngle}, ${summaryColX + 6}, ${TOP_HEADER - 13})`
                    }
                    fontFamily={plotFont}
                    fontSize={labelFontSize}
                    fontWeight="700"
                    fill="#0f172a"
                  >
                    {summaryHeaderText}
                  </text>
                  {(() => {
                    const sumTaxa = core.taxa.filter((t) => t.includeInSum);
                    if (sumTaxa.length === 0 || sortedSamples.length === 0) return null;
                    const activeGroups = Array.from(new Set(sumTaxa.map((t) => t.group)));

                    let slices: { label: string; color: string; matchIds: Set<string> }[] = [];
                    if (activeGroups.length >= 2) {
                      slices = activeGroups.map((g) => ({
                        label: g,
                        color: GROUP_COLORS[g] ?? '#64748b',
                        matchIds: new Set(sumTaxa.filter((t) => t.group === g).map((t) => t.id)),
                      }));
                    } else {
                      const ranked = [...sumTaxa]
                        .map((t) => ({
                          taxon: t,
                          tot: sortedSamples.reduce(
                            (acc, s) => acc + Math.max(0, Number(s.counts[t.id] ?? 0)),
                            0
                          ),
                        }))
                        .sort((a, b) => b.tot - a.tot);
                      const top = ranked.slice(0, 3);
                      const palette = ['#0369a1', '#0d9488', '#7c3aed'];
                      slices = top.map((item, i) => ({
                        label: item.taxon.code || item.taxon.name.slice(0, 6),
                        color: palette[i % palette.length],
                        matchIds: new Set([item.taxon.id]),
                      }));
                      if (ranked.length > 3) {
                        slices.push({
                          label: 'Other',
                          color: '#94a3b8',
                          matchIds: new Set(ranked.slice(3).map((r) => r.taxon.id)),
                        });
                      }
                    }

                    const rows = sortedSamples.map((s) => {
                      let tot = 0;
                      for (const t of sumTaxa) {
                        tot += Math.max(0, Number(s.counts[t.id] ?? 0));
                      }
                      let cum = 0;
                      const bounds = slices.map((sl) => {
                        let part = 0;
                        for (const id of sl.matchIds) {
                          part += Math.max(0, Number(s.counts[id] ?? 0));
                        }
                        const start = cum;
                        cum += tot > 0 ? part / tot : 0;
                        return { start, end: cum };
                      });
                      return { y: yToPx(s.depth, s.age), bounds };
                    });

                    const x0 = summaryColX;
                    return (
                      <>
                        {slices.map((sl, si) => {
                          const forward = rows
                            .map((r) => `${(x0 + r.bounds[si].start * summaryColW).toFixed(1)},${r.y.toFixed(1)}`)
                            .join(' ');
                          const backward = [...rows]
                            .reverse()
                            .map((r) => `${(x0 + r.bounds[si].end * summaryColW).toFixed(1)},${r.y.toFixed(1)}`)
                            .join(' ');
                          return (
                            <polygon
                              key={sl.label}
                              points={`${forward} ${backward}`}
                              fill={sl.color}
                              fillOpacity={Math.min(0.95, fillOpacity)}
                            />
                          );
                        })}
                        <rect
                          x={summaryColX}
                          y={TOP_HEADER}
                          width={summaryColW}
                          height={PLOT_HEIGHT}
                          fill="none"
                          stroke="#0f172a"
                          strokeWidth="1"
                        />
                        <text x={summaryColX} y={TOP_HEADER + PLOT_HEIGHT + 14} fontFamily={tickFont} fontSize={tickFontSize} fill="#475569">
                          0
                        </text>
                        <text x={summaryColX + summaryColW} y={TOP_HEADER + PLOT_HEIGHT + 14} textAnchor="end" fontFamily={tickFont} fontSize={tickFontSize} fill="#475569">
                          100%
                        </text>
                        <text x={summaryColX + summaryColW / 2} y={TOP_HEADER + PLOT_HEIGHT + 24} textAnchor="middle" fontFamily={plotFont} fontSize={Math.max(7, tickFontSize - 0.5)} fill="#64748b">
                          {slices.slice(0, 3).map((s) => s.label).join(' / ')}
                        </text>
                      </>
                    );
                  })()}
                </g>
              )}

              {/* Total Count Sum (n) Column */}
              {totalSumColW > 0 && (() => {
                const sumsArr = sortedSamples.map((s) => diversityById.get(s.id)?.totalCount ?? sampleSums[s.id] ?? 0);
                const maxSum = niceCeiling(Math.max(10, ...sumsArr), 'raw');
                const sx = (v: number) => totalSumColX + Math.min(1, Math.max(0, v / maxSum)) * totalSumColW;
                return (
                  <g>
                    <text
                      x={activePage.labelAngle === 0 ? totalSumColX + totalSumColW / 2 : totalSumColX + 6}
                      y={TOP_HEADER - 13}
                      textAnchor={activePage.labelAngle === 0 ? 'middle' : 'start'}
                      transform={
                        activePage.labelAngle === 0
                          ? undefined
                          : `rotate(-${activePage.labelAngle}, ${totalSumColX + 6}, ${TOP_HEADER - 13})`
                      }
                      fontFamily={plotFont}
                      fontSize={labelFontSize}
                      fontWeight="600"
                      fill="#334155"
                    >
                      Sum (n)
                    </text>
                    <line x1={totalSumColX} y1={TOP_HEADER} x2={totalSumColX} y2={TOP_HEADER + PLOT_HEIGHT} stroke="#0f172a" strokeWidth="1" />
                    <line x1={totalSumColX} y1={TOP_HEADER + PLOT_HEIGHT} x2={totalSumColX + totalSumColW} y2={TOP_HEADER + PLOT_HEIGHT} stroke="#475569" strokeWidth="0.9" />
                    {sortedSamples.map((s, idx) => (
                      <line
                        key={s.id}
                        x1={totalSumColX}
                        y1={yToPx(s.depth, s.age)}
                        x2={sx(sumsArr[idx])}
                        y2={yToPx(s.depth, s.age)}
                        stroke="#475569"
                        strokeWidth="3.5"
                      />
                    ))}
                    <text x={totalSumColX} y={TOP_HEADER + PLOT_HEIGHT + 14} fontFamily={tickFont} fontSize={tickFontSize} fill="#475569">
                      0
                    </text>
                    <text x={totalSumColX + totalSumColW} y={TOP_HEADER + PLOT_HEIGHT + 14} textAnchor="end" fontFamily={tickFont} fontSize={tickFontSize} fill="#475569">
                      {Math.round(maxSum)}
                    </text>
                  </g>
                );
              })()}

              {/* Shannon Diversity (H') Column */}
              {divColW > 0 && (() => {
                const hs = sortedSamples.map((s) => diversityById.get(s.id)?.shannonH ?? 0);
                const maxH = Math.max(1, Math.ceil(Math.max(1, ...hs) * 2) / 2);
                const hx = (h: number) => divColX + Math.min(1, Math.max(0, h / maxH)) * divColW;
                const linePts = sortedSamples
                  .map((s, idx) => `${hx(hs[idx]).toFixed(1)},${yToPx(s.depth, s.age).toFixed(1)}`)
                  .join(' ');
                return (
                  <g>
                    <text
                      x={activePage.labelAngle === 0 ? divColX + divColW / 2 : divColX + 6}
                      y={TOP_HEADER - 13}
                      textAnchor={activePage.labelAngle === 0 ? 'middle' : 'start'}
                      transform={
                        activePage.labelAngle === 0
                          ? undefined
                          : `rotate(-${activePage.labelAngle}, ${divColX + 6}, ${TOP_HEADER - 13})`
                      }
                      fontFamily={plotFont}
                      fontSize={labelFontSize}
                      fontWeight="600"
                      fill="#0d9488"
                    >
                      Shannon H&apos;
                    </text>
                    <line x1={divColX} y1={TOP_HEADER} x2={divColX} y2={TOP_HEADER + PLOT_HEIGHT} stroke="#0f172a" strokeWidth="1" />
                    <line x1={divColX} y1={TOP_HEADER + PLOT_HEIGHT} x2={divColX + divColW} y2={TOP_HEADER + PLOT_HEIGHT} stroke="#475569" strokeWidth="0.9" />
                    <polyline fill="none" stroke="#0d9488" strokeWidth="1.6" points={linePts} />
                    {sortedSamples.map((s, idx) => (
                      <circle key={s.id} cx={hx(hs[idx])} cy={yToPx(s.depth, s.age)} r={2} fill="#0f766e" />
                    ))}
                    <text x={divColX} y={TOP_HEADER + PLOT_HEIGHT + 14} fontFamily={tickFont} fontSize={tickFontSize} fill="#475569">
                      0
                    </text>
                    <text x={divColX + divColW} y={TOP_HEADER + PLOT_HEIGHT + 14} textAnchor="end" fontFamily={tickFont} fontSize={tickFontSize} fill="#475569">
                      {maxH.toFixed(1)}
                    </text>
                  </g>
                );
              })()}

              {/* Transfer Function & Relative Sea Level Reconstruction Tracks */}
              {placedReconstructions.map(({ rec, x: rX, width: rW, idx }) => {
                const trackPalette =
                  rec.kind === 'rsl'
                    ? '#0f766e'
                    : rec.kind === 'pme'
                    ? '#0891b2'
                    : idx % 2 === 0
                    ? '#0284c7'
                    : '#7c3aed';
                const vals = rec.values;
                const lows = vals.map((v) => v.predicted - v.error);
                const highs = vals.map((v) => v.predicted + v.error);
                const minV = Math.floor(Math.min(...lows) * 10) / 10;
                const maxV = Math.ceil(Math.max(...highs) * 10) / 10;
                const span = Math.max(1e-6, maxV - minV);
                const valX = (v: number) => rX + ((v - minV) / span) * rW;

                const envPts =
                  vals.map((v) => `${valX(v.predicted + v.error).toFixed(1)},${yToPx(v.depth).toFixed(1)}`).join(' ') +
                  ' ' +
                  [...vals]
                    .reverse()
                    .map((v) => `${valX(v.predicted - v.error).toFixed(1)},${yToPx(v.depth).toFixed(1)}`)
                    .join(' ');
                const linePts = vals
                  .map((v) => `${valX(v.predicted).toFixed(1)},${yToPx(v.depth).toFixed(1)}`)
                  .join(' ');

                return (
                  <g key={rec.id}>
                    <text
                      x={activePage.labelAngle === 0 ? rX + rW / 2 : rX + 6}
                      y={TOP_HEADER - 13}
                      textAnchor={activePage.labelAngle === 0 ? 'middle' : 'start'}
                      transform={
                        activePage.labelAngle === 0
                          ? undefined
                          : `rotate(-${activePage.labelAngle}, ${rX + 6}, ${TOP_HEADER - 13})`
                      }
                      fontFamily={plotFont}
                      fontSize={labelFontSize}
                      fontWeight="700"
                      fill={trackPalette}
                    >
                      {rec.label} ({rec.unit})
                    </text>
                    <rect
                      x={rX}
                      y={TOP_HEADER}
                      width={rW}
                      height={PLOT_HEIGHT}
                      fill="#f8fafc"
                      fillOpacity="0.55"
                      stroke="#0f172a"
                      strokeWidth="1"
                    />
                    {minV < 0 && maxV > 0 && (
                      <line
                        x1={valX(0)}
                        y1={TOP_HEADER}
                        x2={valX(0)}
                        y2={TOP_HEADER + PLOT_HEIGHT}
                        stroke="#94a3b8"
                        strokeDasharray="3 3"
                        strokeWidth="0.9"
                      />
                    )}
                    <polygon points={envPts} fill={trackPalette} fillOpacity="0.18" />
                    <polyline fill="none" stroke={trackPalette} strokeWidth="1.8" points={linePts} />
                    {vals.map((v, i) => (
                      <circle key={i} cx={valX(v.predicted)} cy={yToPx(v.depth)} r={2.2} fill={trackPalette} />
                    ))}
                    <text
                      x={rX}
                      y={TOP_HEADER + PLOT_HEIGHT + 14}
                      fontFamily={tickFont}
                      fontSize={tickFontSize}
                      fill="#475569"
                    >
                      {minV.toFixed(1)}
                    </text>
                    <text
                      x={rX + rW}
                      y={TOP_HEADER + PLOT_HEIGHT + 14}
                      textAnchor="end"
                      fontFamily={tickFont}
                      fontSize={tickFontSize}
                      fill="#475569"
                    >
                      {maxV.toFixed(1)}
                    </text>
                  </g>
                );
              })}

              {/* Modern Analogue Dissimilarity (MinDC) Track */}
              {minDCColW > 0 && effectiveMinDC && (() => {
                const mdItems = effectiveMinDC.values;
                if (mdItems.length === 0) return null;
                const p5 = effectiveMinDC.p5Threshold;
                const p10 = effectiveMinDC.p10Threshold;
                const maxMD = Math.max(0.1, ...mdItems.map((v) => v.minDC), p10 ?? 0, p5 ?? 0) * 1.15;
                const mx = (v: number) => minDCColX + Math.min(1, Math.max(0, v / maxMD)) * minDCColW;
                const linePts = mdItems
                  .map((v) => `${mx(v.minDC).toFixed(1)},${yToPx(v.depth).toFixed(1)}`)
                  .join(' ');
                return (
                  <g>
                    <text
                      x={activePage.labelAngle === 0 ? minDCColX + minDCColW / 2 : minDCColX + 6}
                      y={TOP_HEADER - 13}
                      textAnchor={activePage.labelAngle === 0 ? 'middle' : 'start'}
                      transform={
                        activePage.labelAngle === 0
                          ? undefined
                          : `rotate(-${activePage.labelAngle}, ${minDCColX + 6}, ${TOP_HEADER - 13})`
                      }
                      fontFamily={plotFont}
                      fontSize={labelFontSize}
                      fontWeight="700"
                      fill="#b45309"
                    >
                      {minDCHeaderText}
                    </text>
                    <rect x={minDCColX} y={TOP_HEADER} width={minDCColW} height={PLOT_HEIGHT} fill="#f8fafc" fillOpacity="0.45" stroke="#0f172a" strokeWidth="1" />
                    {p5 !== undefined && (
                      <line
                        x1={mx(p5)}
                        y1={TOP_HEADER}
                        x2={mx(p5)}
                        y2={TOP_HEADER + PLOT_HEIGHT}
                        stroke="#16a34a"
                        strokeWidth="1.1"
                        strokeDasharray="3 3"
                      />
                    )}
                    {p10 !== undefined && (
                      <line
                        x1={mx(p10)}
                        y1={TOP_HEADER}
                        x2={mx(p10)}
                        y2={TOP_HEADER + PLOT_HEIGHT}
                        stroke="#dc2626"
                        strokeWidth="1.1"
                        strokeDasharray="3 3"
                      />
                    )}
                    <polyline fill="none" stroke="#475569" strokeWidth="1.4" points={linePts} />
                    {mdItems.map((v, i) => {
                      const md = v.minDC;
                      const dotCol =
                        p5 !== undefined && md <= p5
                          ? '#16a34a'
                          : p10 !== undefined && md <= p10
                          ? '#d97706'
                          : '#dc2626';
                      return <circle key={i} cx={mx(md)} cy={yToPx(v.depth)} r={2.4} fill={dotCol} />;
                    })}
                    <text x={minDCColX} y={TOP_HEADER + PLOT_HEIGHT + 14} fontFamily={tickFont} fontSize={tickFontSize} fill="#475569">
                      0
                    </text>
                    <text x={minDCColX + minDCColW} y={TOP_HEADER + PLOT_HEIGHT + 14} textAnchor="end" fontFamily={tickFont} fontSize={tickFontSize} fill="#475569">
                      {maxMD.toFixed(2)}
                    </text>
                  </g>
                );
              })()}

              {/* Sedimentary Hiatus Horizons */}
              {showHiatusLines &&
                (core.hiatuses ?? []).map((h) => {
                  const py = yToPx(h.depth);
                  if (py < TOP_HEADER || py > TOP_HEADER + PLOT_HEIGHT) return null;
                  return (
                    <g key={h.id}>
                      <line
                        x1={68}
                        y1={py - 1.5}
                        x2={conissColX + conissColW}
                        y2={py - 1.5}
                        stroke="#e11d48"
                        strokeWidth="1.3"
                        strokeDasharray="6 3"
                      />
                      <line
                        x1={68}
                        y1={py + 1.5}
                        x2={conissColX + conissColW}
                        y2={py + 1.5}
                        stroke="#e11d48"
                        strokeWidth="1.3"
                        strokeDasharray="6 3"
                      />
                      <text
                        x={74}
                        y={py - 4}
                        fontFamily={tickFont}
                        fontSize={Math.max(7.5, tickFontSize)}
                        fontWeight="700"
                        fill="#be123c"
                      >
                        HIATUS · {h.label}
                      </text>
                    </g>
                  );
                })}

              {/* Zone Lines */}
              {activePage.showZones &&
                core.zones.map((z) => {
                  const py = yToPx(z.depth);
                  if (py < TOP_HEADER || py > TOP_HEADER + PLOT_HEIGHT) return null;
                  return (
                    <g key={z.id}>
                      <line
                        x1={68}
                        y1={py}
                        x2={conissColX + conissColW}
                        y2={py}
                        stroke="#0f172a"
                        strokeWidth="1.1"
                        strokeDasharray={zoneDash}
                      />
                      {zoneColW > 0 && (
                        <text x={zoneColX + 4} y={py - 4} fontFamily={tickFont} fontSize={Math.max(7.5, tickFontSize)} fontWeight="600" fill="#0f172a">
                          {z.label}
                        </text>
                      )}
                    </g>
                  );
                })}

              {/* CONISS Dendrogram */}
              {activePage.showConiss && conissColW > 0 && (
                <g>
                  <text x={conissColX + conissColW / 2} y={TOP_HEADER - 13} textAnchor="middle" fontFamily={plotFont} fontSize={labelFontSize} fontWeight="700" fill="#0f172a">
                    {conissHeaderText}
                  </text>
                  <line x1={conissColX} y1={TOP_HEADER} x2={conissColX} y2={TOP_HEADER + PLOT_HEIGHT} stroke="#0f172a" strokeWidth="1" />
                  {conissLines.map((seg, i) => (
                    <line key={i} x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke="#0f172a" strokeWidth="1.1" />
                  ))}
                  <line x1={conissColX} y1={TOP_HEADER + PLOT_HEIGHT} x2={conissColX + conissColW - 14} y2={TOP_HEADER + PLOT_HEIGHT} stroke="#334155" strokeWidth="0.9" />
                  <text x={conissColX + (conissColW - 14) / 2} y={TOP_HEADER + PLOT_HEIGHT + 14} textAnchor="middle" fontFamily={plotFont} fontSize={Math.max(7, tickFontSize - 0.5)} fill="#475569">
                    {conissXLabelText}
                  </text>
                </g>
              )}

              {/* Lithology Symbol Legend in SVG Footer */}
              {lithColW > 0 && core.lithology.length > 0 && (() => {
                const usedTypes = Array.from(new Set(core.lithology.map((u) => u.lithology)));
                const legY = TOP_HEADER + PLOT_HEIGHT + 36;
                return (
                  <g>
                    <text x={68} y={legY + 10} fontFamily={plotFont} fontSize={Math.max(8.5, tickFontSize + 0.5)} fontWeight="600" fill="#334155">
                      Lithology Key:
                    </text>
                    {usedTypes.map((lt, idx) => {
                      const meta = LITHOLOGY_CATALOG.find((m) => m.value === lt);
                      const lx = 148 + idx * 140;
                      return (
                        <g key={lt}>
                          <rect x={lx} y={legY} width={20} height={13} fill={`url(#lith-${lt})`} stroke="#334155" strokeWidth="0.8" />
                          <text x={lx + 26} y={legY + 10} fontFamily={plotFont} fontSize={Math.max(8, tickFontSize)} fill="#334155">
                            {meta ? meta.label.split(' / ')[0] : lt}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })()}

              {hoverInfo && (
                <line
                  x1={68}
                  y1={hoverInfo.yCoord}
                  x2={SVG_WIDTH - 16}
                  y2={hoverInfo.yCoord}
                  stroke="#0284c7"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  pointerEvents="none"
                />
              )}
            </svg>
          </div>
        </div>
      </div>

      <RScriptModal
        open={rModalOpen}
        onClose={() => setRModalOpen(false)}
        title="Reproducible Stratigraphic Diagram R Script"
        subtitle="Optional CRAN workflow (rioja::strat.plot & chclust CONISS) matching your active core, axis, and scale."
        filename={`${core.coreCode || 'core'}_strat_diagram.R`}
        code={diagramRScript}
      />
    </div>
  );
};
