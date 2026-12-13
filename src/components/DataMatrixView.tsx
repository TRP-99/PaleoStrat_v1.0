import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Calculator,
  CheckCircle2,
  ClipboardCopy,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Filter,
  GitMerge,
  History,
  Info,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  CoreDataset,
  CoreSample,
  CurvePlotStyle,
  DatingMethod,
  LithologyType,
  ResearchProject,
  ScaleMode,
  TaxonGroup,
  TaxonMeta,
  TransformationRecord,
} from '../types/paleo';
import {
  applyCoreTransformation,
  calibrate14C,
  computeDescriptiveStats,
  computeSampleSums,
  estimateSampleSedRates,
  filterRareTaxa,
  getTransformedValueOrNull,
  mergeCoreTaxa,
  validateCoreDataset,
} from '../engines/paleoMath';
import { GROUP_COLORS } from '../data/benchmarks';
import {
  CoreColRole,
  CoreColumnMappingItem,
  ModernColRole,
  ModernColumnMappingItem,
  detectGridStructure,
  downloadTextFile,
  exportCoreMatrixCSV,
  exportCoreWorkbookXLSX,
  generateSampleCSVTemplate,
  importCoreFromGrid,
  importCoreWithMapping,
  importModernSetFromGrid,
  importModernSetWithMapping,
  inferCoreColumnMappings,
  inferModernColumnMappings,
  parseDelimitedText,
  readWorkbookFile,
} from '../utils/fileParsers';
import {
  LITHOLOGY_CATALOG,
  LithologyLegendPalette,
  LithologySwatch,
} from './LithologySwatch';
import { InfoTip } from './InfoTip';

interface DataMatrixViewProps {
  project: ResearchProject;
  core: CoreDataset;
  onUpdateCore: (updatedCore: CoreDataset) => void;
  onUpdateProject: (updatedProject: ResearchProject) => void;
}

type MatrixTab = 'assemblage' | 'taxa' | 'chronology' | 'modern' | 'stats' | 'qc';

const GROUPS: TaxonGroup[] = [
  'Trees',
  'Shrubs',
  'Herbs',
  'Aquatics',
  'Spores',
  'Diatoms',
  'Chironomids',
  'Foraminifera',
  'Ostracods',
  'Testate Amoebae',
  'Cladocera',
  'Macrofossils',
  'Charcoal',
  'Geochemistry',
  'Other',
];

function getSumColumnLabel(proxyType: CoreDataset['proxyType']): string {
  switch (proxyType) {
    case 'diatoms':
      return 'Valve Sum';
    case 'chironomids':
      return 'Capsule Sum';
    case 'foraminifera':
      return 'Foram Sum';
    case 'ostracods':
      return 'Valve Sum';
    case 'charcoal':
      return 'Charcoal Sum';
    case 'isotopes':
    case 'geochemistry':
      return 'Bio Sum';
    case 'pollen':
      return 'Pollen Sum';
    default:
      return 'Sum';
  }
}

function getDefaultTaxonConfig(proxyType: CoreDataset['proxyType']): {
  group: TaxonGroup;
  unit: string;
  plotStyle: CurvePlotStyle;
  includeInSum: boolean;
} {
  switch (proxyType) {
    case 'diatoms':
      return { group: 'Diatoms', unit: 'valves', plotStyle: 'bar', includeInSum: true };
    case 'chironomids':
      return { group: 'Chironomids', unit: 'head capsules', plotStyle: 'silhouette', includeInSum: true };
    case 'foraminifera':
      return { group: 'Foraminifera', unit: 'tests', plotStyle: 'silhouette', includeInSum: true };
    case 'ostracods':
      return { group: 'Ostracods', unit: 'valves', plotStyle: 'bar', includeInSum: true };
    case 'charcoal':
      return { group: 'Charcoal', unit: 'fragments', plotStyle: 'bar', includeInSum: false };
    case 'isotopes':
      return { group: 'Geochemistry', unit: '‰ VPDB', plotStyle: 'line', includeInSum: false };
    case 'geochemistry':
      return { group: 'Geochemistry', unit: 'cps', plotStyle: 'line', includeInSum: false };
    default:
      return { group: 'Herbs', unit: 'grains', plotStyle: 'silhouette', includeInSum: true };
  }
}

export const DataMatrixView: React.FC<DataMatrixViewProps> = ({
  project,
  core,
  onUpdateCore,
  onUpdateProject,
}) => {
  const [subTab, setSubTab] = useState<MatrixTab>('assemblage');
  const [viewMode, setViewMode] = useState<ScaleMode>('raw');
  const [searchQuery, setSearchQuery] = useState('');
  const [taxonGroupFilter, setTaxonGroupFilter] = useState<'ALL' | TaxonGroup>('ALL');
  const [showPrepCols, setShowPrepCols] = useState(
    core.proxyType !== 'isotopes' && core.proxyType !== 'geochemistry'
  );
  const [selectedSampleIds, setSelectedSampleIds] = useState<Set<string>>(new Set());
  const [bulkScaleFactor, setBulkScaleFactor] = useState('2');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Undo / Redo history for CoreDataset edits (DAT-005)
  const [undoStack, setUndoStack] = useState<CoreDataset[]>([]);
  const [redoStack, setRedoStack] = useState<CoreDataset[]>([]);

  // Import Wizard State (DAT-001 / DAT-002 / DAT-004)
  const [showImportModal, setShowImportModal] = useState<'core' | 'modern' | null>(null);
  const [pasteBuffer, setPasteBuffer] = useState('');
  const [delimiter, setDelimiter] = useState<'auto' | ',' | '\t' | ';' | ' '>('auto');
  const [decimalSep, setDecimalSep] = useState<'.' | ','>('.');
  const [structureOpt, setStructureOpt] = useState<'auto' | 'wide' | 'long'>('auto');
  const [missingTokensRaw, setMissingTokensRaw] = useState('NA, null, -999');
  const [workbookSheets, setWorkbookSheets] = useState<{
    names: string[];
    active: string;
    getGrid: (name: string) => string[][];
  } | null>(null);
  const [modernEnvCount, setModernEnvCount] = useState(1);
  const [headerRowIdx, setHeaderRowIdx] = useState(0);
  const [mappingMode, setMappingMode] = useState<'auto' | 'manual'>('auto');
  const [coreMappings, setCoreMappings] = useState<CoreColumnMappingItem[]>([]);
  const [modernMappings, setModernMappings] = useState<ModernColumnMappingItem[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Transform, Merge, Rare Filter & No-Code Formula Builder (DAT-009 / DAT-010)
  const [showTransformBar, setShowTransformBar] = useState(false);
  const [customVarName, setCustomVarName] = useState('Betula_Pinus_Sum');
  const [customFormula, setCustomFormula] = useState(
    core.taxa.length >= 2 ? `${core.taxa[0].name} + ${core.taxa[1].name}` : 'Betula + Pinus sylvestris'
  );
  const [builderVarA, setBuilderVarA] = useState(core.taxa[0]?.name ?? '');
  const [builderOp, setBuilderOp] = useState<'+' | '-' | '/' | '*'>('/');
  const [builderVarB, setBuilderVarB] = useState(core.taxa[1]?.name ?? core.taxa[0]?.name ?? '');
  const [mergeSourceId, setMergeSourceId] = useState(core.taxa[1]?.id ?? '');
  const [mergeTargetId, setMergeTargetId] = useState(core.taxa[0]?.id ?? '');
  const [rareMinOcc, setRareMinOcc] = useState(2);
  const [rareMinPct, setRareMinPct] = useState(1);

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => setStatusNotice(null), 2600);
  };

  const commitCoreChange = (nextCore: CoreDataset) => {
    setUndoStack((prev) => [...prev.slice(-19), core]);
    setRedoStack([]);
    onUpdateCore(nextCore);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, core]);
    onUpdateCore(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, core]);
    onUpdateCore(next);
  };

  const sortedSamples = useMemo(
    () => [...core.samples].sort((a, b) => a.depth - b.depth),
    [core.samples]
  );

  const filteredSamples = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedSamples;
    return sortedSamples.filter(
      (s) => String(s.depth).includes(q) || String(s.age ?? '').includes(q)
    );
  }, [sortedSamples, searchQuery]);

  const displayedTaxa = useMemo(() => {
    if (taxonGroupFilter === 'ALL') return core.taxa;
    return core.taxa.filter((t) => t.group === taxonGroupFilter);
  }, [core.taxa, taxonGroupFilter]);

  const presentGroups = useMemo(
    () => Array.from(new Set(core.taxa.map((t) => t.group))),
    [core.taxa]
  );

  const sampleSums = useMemo(
    () => computeSampleSums(sortedSamples, core.taxa),
    [sortedSamples, core.taxa]
  );

  const sedRates = useMemo(() => estimateSampleSedRates(sortedSamples), [sortedSamples]);

  const descriptiveStats = useMemo(
    () => computeDescriptiveStats(sortedSamples, core.taxa, viewMode === 'raw' ? 'raw' : viewMode),
    [sortedSamples, core.taxa, viewMode]
  );

  const qcIssues = useMemo(() => validateCoreDataset(core), [core]);

  const parseTokenValue = (raw: string): number | null => {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed === '' || trimmed === 'na' || trimmed === 'null' || trimmed === '-999') return null;
    const normalized = decimalSep === ',' ? trimmed.replace(',', '.') : trimmed;
    const num = Number(normalized);
    return Number.isFinite(num) ? num : null;
  };

  const updateSampleField = (
    sampleId: string,
    field: keyof Omit<CoreSample, 'id' | 'counts'>,
    rawVal: string
  ) => {
    const val = rawVal.trim() === '' ? null : Number(rawVal);
    commitCoreChange({
      ...core,
      samples: core.samples.map((s) => {
        if (s.id !== sampleId) return s;
        if (field === 'age' || field === 'loi') {
          return { ...s, [field]: val !== null && Number.isFinite(val) ? val : null };
        }
        return { ...s, [field]: val !== null && Number.isFinite(val) ? val : 0 };
      }),
    });
  };

  const updateCount = (sampleId: string, taxonId: string, rawVal: string) => {
    const nextVal = parseTokenValue(rawVal);
    commitCoreChange({
      ...core,
      samples: core.samples.map((s) =>
        s.id === sampleId ? { ...s, counts: { ...s.counts, [taxonId]: nextVal } } : s
      ),
    });
  };

  /**
   * Multi-cell grid paste from Excel / LibreOffice / Google Sheets into raw Assemblage matrix
   */
  const handleCellPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    startRowIdx: number,
    startColIdx: number
  ) => {
    const text = e.clipboardData.getData('text/plain');
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;
    e.preventDefault();
    const grid = parseDelimitedText(text, { delimiter: text.includes('\t') ? '\t' : 'auto' });
    if (grid.length === 0) return;

    const targetSamples = filteredSamples.slice(startRowIdx, startRowIdx + grid.length);
    const patchBySample = new Map<string, Record<string, number | null>>();
    let updatedCells = 0;

    targetSamples.forEach((smp, rOffset) => {
      const row = grid[rOffset];
      const countsPatch: Record<string, number | null> = {};
      row.forEach((cellVal, cOffset) => {
        const taxon = displayedTaxa[startColIdx + cOffset];
        if (!taxon) return;
        countsPatch[taxon.id] = parseTokenValue(cellVal);
        updatedCells++;
      });
      patchBySample.set(smp.id, countsPatch);
    });

    if (updatedCells > 0) {
      commitCoreChange({
        ...core,
        samples: core.samples.map((s) => {
          const patch = patchBySample.get(s.id);
          return patch ? { ...s, counts: { ...s.counts, ...patch } } : s;
        }),
      });
      flashNotice(`Pasted ${updatedCells} cell(s) across ${targetSamples.length} sample rows`);
    }
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    let nextRow = rowIdx;
    let nextCol = colIdx;
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      nextRow = Math.min(filteredSamples.length - 1, rowIdx + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      nextRow = Math.max(0, rowIdx - 1);
    } else if (e.key === 'ArrowRight' && e.currentTarget.selectionStart === e.currentTarget.value.length) {
      nextCol = Math.min(displayedTaxa.length - 1, colIdx + 1);
    } else if (e.key === 'ArrowLeft' && e.currentTarget.selectionStart === 0) {
      nextCol = Math.max(0, colIdx - 1);
    } else {
      return;
    }
    const target = document.querySelector<HTMLInputElement>(
      `[data-grid-cell="${nextRow}-${nextCol}"]`
    );
    target?.focus();
    target?.select();
  };

  const addSampleRow = (afterSampleId?: string) => {
    let nextDepth = 10;
    let nextAge: number | null = null;
    if (afterSampleId) {
      const idx = sortedSamples.findIndex((s) => s.id === afterSampleId);
      const cur = sortedSamples[idx];
      const nxt = sortedSamples[idx + 1];
      if (cur && nxt) {
        nextDepth = Number(((cur.depth + nxt.depth) / 2).toFixed(2));
        nextAge =
          cur.age !== null && nxt.age !== null ? Math.round((cur.age + nxt.age) / 2) : cur.age;
      } else if (cur) {
        nextDepth = cur.depth + 20;
        nextAge = cur.age !== null ? cur.age + 350 : null;
      }
    } else {
      const last = sortedSamples[sortedSamples.length - 1];
      nextDepth = last ? last.depth + 20 : 10;
      nextAge = last && last.age !== null ? last.age + 350 : null;
    }
    const counts: Record<string, number | null> = {};
    for (const t of core.taxa) counts[t.id] = 0;
    commitCoreChange({
      ...core,
      samples: [
        ...core.samples,
        {
          id: `s_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          depth: nextDepth,
          age: nextAge,
          volume: 1.0,
          exoticSpike: 50,
          exoticAdded: 18583,
          loi: null,
          counts,
        },
      ],
    });
  };

  const duplicateSampleRow = (sample: CoreSample) => {
    const idx = sortedSamples.findIndex((s) => s.id === sample.id);
    const nxt = sortedSamples[idx + 1];
    const nextDepth = nxt
      ? Number(((sample.depth + nxt.depth) / 2).toFixed(2))
      : sample.depth + 5;
    commitCoreChange({
      ...core,
      samples: [
        ...core.samples,
        {
          ...sample,
          id: `s_dup_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          depth: nextDepth,
          counts: { ...sample.counts },
        },
      ],
    });
  };

  const removeSampleRow = (id: string) => {
    if (core.samples.length <= 2) return;
    setSelectedSampleIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    commitCoreChange({ ...core, samples: core.samples.filter((s) => s.id !== id) });
  };

  const runBulkAction = (action: 'fill_zero' | 'zero_to_na' | 'scale' | 'delete') => {
    if (selectedSampleIds.size === 0) return;
    if (action === 'delete') {
      const remaining = core.samples.filter((s) => !selectedSampleIds.has(s.id));
      if (remaining.length < 2) {
        flashNotice('At least 2 sample levels must remain in the core.');
        return;
      }
      commitCoreChange({ ...core, samples: remaining });
      setSelectedSampleIds(new Set());
      flashNotice(`Removed ${core.samples.length - remaining.length} sample row(s)`);
      return;
    }

    const factor = Number(bulkScaleFactor) || 1;
    commitCoreChange({
      ...core,
      samples: core.samples.map((s) => {
        if (!selectedSampleIds.has(s.id)) return s;
        const nextCounts: Record<string, number | null> = { ...s.counts };
        for (const t of displayedTaxa) {
          const cur = nextCounts[t.id];
          if (action === 'fill_zero' && (cur === null || cur === undefined)) {
            nextCounts[t.id] = 0;
          } else if (action === 'zero_to_na' && cur === 0) {
            nextCounts[t.id] = null;
          } else if (action === 'scale' && cur !== null && cur !== undefined) {
            nextCounts[t.id] = Number((cur * factor).toFixed(3));
          }
        }
        return { ...s, counts: nextCounts };
      }),
    });
    flashNotice(`Updated ${selectedSampleIds.size} selected row(s)`);
  };

  const addTaxonColumn = () => {
    const id = `tx_${Date.now()}`;
    const defaults = getDefaultTaxonConfig(core.proxyType);
    const newTaxon: TaxonMeta = {
      id,
      code: `TX${core.taxa.length + 1}`,
      name:
        defaults.group === 'Geochemistry'
          ? `Variable ${core.taxa.length + 1}`
          : `New Taxon ${core.taxa.length + 1}`,
      group: defaults.group,
      unit: defaults.unit,
      color: GROUP_COLORS[defaults.group],
      includeInSum: defaults.includeInSum,
      showInDiagram: true,
      exaggeration: 1,
      plotStyle: defaults.plotStyle,
      lineWidth: 1.2,
    };
    commitCoreChange({
      ...core,
      taxa: [...core.taxa, newTaxon],
      samples: core.samples.map((s) => ({ ...s, counts: { ...s.counts, [id]: 0 } })),
    });
  };

  const updateTaxon = (id: string, patch: Partial<TaxonMeta>) => {
    commitCoreChange({
      ...core,
      taxa: core.taxa.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
  };

  const removeTaxon = (id: string) => {
    if (core.taxa.length <= 1) return;
    commitCoreChange({ ...core, taxa: core.taxa.filter((t) => t.id !== id) });
  };

  const sortTaxaBy = (mode: 'alpha' | 'group' | 'abundance') => {
    const nextTaxa = [...core.taxa];
    if (mode === 'alpha') {
      nextTaxa.sort((a, b) => a.name.localeCompare(b.name));
    } else if (mode === 'group') {
      nextTaxa.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.name.localeCompare(b.name));
    } else {
      const totals = new Map<string, number>();
      for (const t of core.taxa) {
        const tot = core.samples.reduce((acc, s) => acc + Math.abs(Number(s.counts[t.id] ?? 0)), 0);
        totals.set(t.id, tot);
      }
      nextTaxa.sort((a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0));
    }
    commitCoreChange({ ...core, taxa: nextTaxa });
    flashNotice(`Sorted ${nextTaxa.length} columns by ${mode}`);
  };

  const handleCopyTSV = async () => {
    const tsv = exportCoreMatrixCSV(core, '\t');
    try {
      await navigator.clipboard.writeText(tsv);
      flashNotice('Copied tab-separated table to clipboard (ready to paste into Excel/R)');
    } catch {
      downloadTextFile(`${core.coreCode || 'core'}_matrix.tsv`, tsv, 'text/tab-separated-values');
    }
  };

  const handleFileRead = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          try {
            const wb = readWorkbookFile(reader.result);
            setWorkbookSheets({
              names: wb.sheetNames,
              active: wb.sheetNames[0] ?? '',
              getGrid: wb.getSheetGrid,
            });
            setPasteBuffer('');
          } catch {
            setImportError('Failed to read spreadsheet workbook.');
          }
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      setWorkbookSheets(null);
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') setPasteBuffer(reader.result);
      };
      reader.readAsText(file);
    }
    e.target.value = '';
  };

  const previewGrid = useMemo(() => {
    if (workbookSheets && workbookSheets.active) {
      return workbookSheets.getGrid(workbookSheets.active);
    }
    if (pasteBuffer.trim()) {
      return parseDelimitedText(pasteBuffer, { delimiter });
    }
    return [];
  }, [workbookSheets, pasteBuffer, delimiter]);

  const safeHeaderRowIdx = useMemo(() => {
    if (previewGrid.length === 0) return 0;
    return Math.min(headerRowIdx, Math.max(0, previewGrid.length - 2));
  }, [previewGrid.length, headerRowIdx]);

  useEffect(() => {
    if (previewGrid.length === 0) {
      setCoreMappings([]);
      setModernMappings([]);
      return;
    }
    const headers = previewGrid[safeHeaderRowIdx] ?? [];
    setCoreMappings(inferCoreColumnMappings(headers, core.proxyType));
    setModernMappings(inferModernColumnMappings(headers, modernEnvCount));
  }, [previewGrid, safeHeaderRowIdx, core.proxyType, modernEnvCount]);

  const applyImport = () => {
    if (previewGrid.length < 2) {
      setImportError('No valid table rows found to import.');
      return;
    }
    const missingTokens = missingTokensRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (showImportModal === 'core') {
      const useCustomMapping =
        (mappingMode === 'manual' || safeHeaderRowIdx > 0) &&
        structureOpt !== 'long' &&
        coreMappings.length > 0;

      const parsed = useCustomMapping
        ? importCoreWithMapping(previewGrid, safeHeaderRowIdx, coreMappings, {
            delimiter,
            decimalSeparator: decimalSep,
            missingTokens,
          })
        : importCoreFromGrid(previewGrid, core.proxyType, {
            delimiter,
            decimalSeparator: decimalSep,
            missingTokens,
            structure: structureOpt,
          });
      if (!parsed) {
        setImportError(
          useCustomMapping
            ? 'Could not import with the current column mapping. Ensure one column is assigned as Depth (cm) and at least one column is assigned as Taxon / Proxy.'
            : 'Could not parse core table. Check column headers, adjust Header Row, or switch to Manual Column Selection.'
        );
        return;
      }
      commitCoreChange({
        ...core,
        taxa: parsed.taxa,
        samples: parsed.samples,
        zones: [],
        originalSnapshot: {
          capturedAt: new Date().toISOString(),
          sourceLabel: workbookSheets ? `Workbook (${workbookSheets.active})` : 'Imported Delimited Text',
          taxa: JSON.parse(JSON.stringify(parsed.taxa)),
          samples: JSON.parse(JSON.stringify(parsed.samples)),
        },
        transformations: [],
      });
      setShowImportModal(null);
      setPasteBuffer('');
      setWorkbookSheets(null);
      setHeaderRowIdx(0);
    } else if (showImportModal === 'modern') {
      const useCustomMapping =
        (mappingMode === 'manual' || safeHeaderRowIdx > 0) && modernMappings.length > 0;

      const parsed = useCustomMapping
        ? importModernSetWithMapping(previewGrid, safeHeaderRowIdx, modernMappings, {
            delimiter,
            decimalSeparator: decimalSep,
          })
        : importModernSetFromGrid(previewGrid, modernEnvCount, {
            delimiter,
            decimalSeparator: decimalSep,
          });
      if (!parsed) {
        setImportError(
          useCustomMapping
            ? 'Could not import training set. Assign one Site Name column, at least one Environmental Variable column, and at least one Taxon column (minimum 3 sites).'
            : 'Expected columns: SiteName, EnvVar(s), Species1, Species2... Or switch to Manual Column Selection to map columns.'
        );
        return;
      }
      onUpdateProject({
        ...project,
        modernEnvVars: parsed.modernEnvVars,
        modernSites: parsed.modernSites,
      });
      setShowImportModal(null);
      setPasteBuffer('');
      setWorkbookSheets(null);
      setHeaderRowIdx(0);
    }
  };

  const runTransform = (type: TransformationRecord['type']) => {
    const next = applyCoreTransformation(
      core,
      type,
      type === 'custom' ? { variableName: customVarName, formula: customFormula } : undefined
    );
    commitCoreChange(next);
    flashNotice(`Applied ${type} transformation`);
  };

  const applyFormulaBuilder = () => {
    if (!builderVarA || !builderVarB) return;
    const opLabel = builderOp === '+' ? 'Sum' : builderOp === '-' ? 'Diff' : builderOp === '/' ? 'Ratio' : 'Prod';
    const nextName = `${builderVarA.slice(0, 6)}_${builderVarB.slice(0, 6)}_${opLabel}`;
    const nextExpr = `${builderVarA} ${builderOp} ${builderVarB}`;
    setCustomVarName(nextName);
    setCustomFormula(nextExpr);
    const next = applyCoreTransformation(core, 'custom', {
      variableName: nextName,
      formula: nextExpr,
    });
    commitCoreChange(next);
    flashNotice(`Added derived variable "${nextName}"`);
  };

  const handleMergeTaxa = () => {
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) return;
    const srcName = core.taxa.find((t) => t.id === mergeSourceId)?.name ?? '';
    const tgtName = core.taxa.find((t) => t.id === mergeTargetId)?.name ?? '';
    commitCoreChange(mergeCoreTaxa(core, mergeSourceId, mergeTargetId));
    flashNotice(`Merged "${srcName}" into "${tgtName}"`);
  };

  const handleFilterRareTaxa = () => {
    const { nextCore, removedNames } = filterRareTaxa(core, rareMinOcc, rareMinPct);
    if (removedNames.length === 0) {
      flashNotice('No taxa matched the rare-removal criteria.');
      return;
    }
    commitCoreChange(nextCore);
    flashNotice(`Filtered out ${removedNames.length} rare taxa`);
  };

  const calibrateAllDates = () => {
    const nextDates = core.dates.map((d) => {
      if (d.method && d.method !== '14C') return d;
      const cal = calibrate14C(d.age14C, d.error14C, d.reservoirOffset ?? 0);
      return { ...d, ...cal };
    });
    commitCoreChange({ ...core, dates: nextDates });
    flashNotice(`Calibrated ${nextDates.length} radiocarbon control dates`);
  };

  const modernSpeciesCols = useMemo(() => {
    const set = new Set<string>();
    for (const s of project.modernSites) {
      for (const k of Object.keys(s.abundances)) set.add(k);
    }
    return Array.from(set);
  }, [project.modernSites]);

  const errorCount = qcIssues.filter((i) => i.severity === 'error').length;
  const warnCount = qcIssues.filter((i) => i.severity === 'warning').length;

  const allFilteredSelected =
    filteredSamples.length > 0 && filteredSamples.every((s) => selectedSampleIds.has(s.id));

  return (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      {/* Spreadsheet Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-md">
          {(
            [
              { id: 'assemblage', label: 'Core Assemblage' },
              { id: 'taxa', label: `Taxa Dictionary (${core.taxa.length})` },
              { id: 'chronology', label: `Dates & Lithology (${core.dates.length})` },
              { id: 'modern', label: `Training Set (${project.modernSites.length})` },
              { id: 'stats', label: 'Summary Stats' },
              {
                id: 'qc',
                label:
                  errorCount + warnCount > 0
                    ? `QC Checks (${errorCount + warnCount})`
                    : 'QC Checks',
              },
            ] as { id: MatrixTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === t.id
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {statusNotice && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {statusNotice}
            </span>
          )}
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            title="Undo last matrix edit"
            className="p-1.5 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Redo edit"
            className="p-1.5 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          {subTab === 'assemblage' && (
            <>
              <button
                type="button"
                onClick={() => setShowTransformBar(!showTransformBar)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showTransformBar
                    ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-700'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                Transform &amp; Clean ({core.transformations.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportError(null);
                  setPasteBuffer('');
                  setWorkbookSheets(null);
                  setShowImportModal('core');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Import CSV / XLSX
              </button>
              <button
                type="button"
                onClick={handleCopyTSV}
                title="Copy full table to clipboard as tab-separated values for Excel or R"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                Copy TSV
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `${core.coreCode || 'core'}_matrix.csv`,
                    exportCoreMatrixCSV(core, ','),
                    'text/csv'
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => exportCoreWorkbookXLSX(project, core)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                XLSX
              </button>
            </>
          )}

          {subTab === 'modern' && (
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setPasteBuffer('');
                setWorkbookSheets(null);
                setShowImportModal('modern');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Training Set (CSV / XLSX)
            </button>
          )}
        </div>
      </div>

      {/* Transformations, No-Code Builder, Merge & Cleanup Bar */}
      {subTab === 'assemblage' && showTransformBar && (
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          {/* Row 1: One-click numeric transforms + Restore Original */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1">
                Transform Matrix
                <InfoTip text="Applies mathematical transformations across the matrix and logs provenance. Explicit NA missing cells stay NA. You can always restore the immutable original import below." />
              </span>
              <button
                type="button"
                onClick={() => runTransform('percentage')}
                className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                % Sum
              </button>
              <button
                type="button"
                onClick={() => runTransform('hellinger')}
                className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Hellinger √p
              </button>
              <button
                type="button"
                onClick={() => runTransform('sqrt')}
                className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                √x Square-Root
              </button>
              <button
                type="button"
                onClick={() => runTransform('log1p')}
                className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                ln(x + 1)
              </button>
              <button
                type="button"
                onClick={() => runTransform('zscore')}
                className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Z-Score Standardise
              </button>
            </div>

            <button
              type="button"
              onClick={() => runTransform('restore')}
              className="inline-flex items-center gap-1.5 px-3 py-1 font-medium text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded hover:bg-amber-100 dark:hover:bg-amber-900/60 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Original ({core.originalSnapshot.samples.length} rows)
            </button>
          </div>

          {/* Row 2: No-Code Point-and-Click Ratio/Sum Builder + Direct Formula */}
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800">
            <span className="text-slate-700 dark:text-slate-300 font-medium inline-flex items-center gap-1">
              No-Code Ratio / Sum Builder
              <InfoTip text="Pick two taxa or variables and an operator (+, −, ÷, ×) to compute a new derived column—no formula syntax required." />
            </span>
            <select
              value={builderVarA}
              onChange={(e) => setBuilderVarA(e.target.value)}
              className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 max-w-[150px]"
            >
              {core.taxa.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
            <select
              value={builderOp}
              onChange={(e) => setBuilderOp(e.target.value as '+' | '-' | '/' | '*')}
              className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 font-mono text-slate-800 dark:text-slate-100"
            >
              <option value="/">÷ (Ratio)</option>
              <option value="+">+ (Sum)</option>
              <option value="-">− (Difference)</option>
              <option value="*">× (Product)</option>
            </select>
            <select
              value={builderVarB}
              onChange={(e) => setBuilderVarB(e.target.value)}
              className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 max-w-[150px]"
            >
              {core.taxa.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={applyFormulaBuilder}
              className="px-2.5 py-1 font-medium text-white bg-sky-700 hover:bg-sky-600 rounded cursor-pointer"
            >
              Add Derived Column
            </button>

            <span className="text-slate-400 dark:text-slate-600 hidden md:inline">|</span>
            <span className="text-slate-600 dark:text-slate-400">Custom Formula:</span>
            <input
              type="text"
              value={customVarName}
              onChange={(e) => setCustomVarName(e.target.value)}
              placeholder="Variable name"
              className="w-32 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
            <span className="font-mono text-slate-500">=</span>
            <input
              type="text"
              value={customFormula}
              onChange={(e) => setCustomFormula(e.target.value)}
              placeholder="e.g. Betula + Pinus sylvestris"
              className="w-48 px-2 py-1 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => runTransform('custom')}
              className="px-2.5 py-1 font-medium text-white bg-slate-900 dark:bg-slate-700 rounded hover:bg-slate-800 dark:hover:bg-slate-600 cursor-pointer"
            >
              Compute
            </button>
          </div>

          {/* Row 3: Synonym Taxon Merge + Drop Rare Taxa + Column Sorting */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-200/70 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-700 dark:text-slate-300 font-medium inline-flex items-center gap-1">
                <GitMerge className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                Pool / Merge Taxa
                <InfoTip text="Combine two synonymous or fragmented taxon columns by summing their counts into the target taxon and recording the old name as a synonym." />
              </span>
              <select
                value={mergeSourceId}
                onChange={(e) => setMergeSourceId(e.target.value)}
                className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 max-w-[140px]"
              >
                {core.taxa.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <span className="text-slate-500">→</span>
              <select
                value={mergeTargetId}
                onChange={(e) => setMergeTargetId(e.target.value)}
                className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 max-w-[140px]"
              >
                {core.taxa.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleMergeTaxa}
                disabled={core.taxa.length < 2 || mergeSourceId === mergeTargetId}
                className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Merge Columns
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-700 dark:text-slate-300 font-medium inline-flex items-center gap-1">
                <Filter className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                Drop Rare Taxa
                <InfoTip text="Removes trace biological taxa below the minimum occurrences or peak % threshold before ordination/transfer functions. Geochemistry columns are kept." />
              </span>
              <label className="text-slate-500 dark:text-slate-400">
                Occ ≥
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={rareMinOcc}
                  onChange={(e) => setRareMinOcc(Math.max(1, Number(e.target.value)))}
                  className="w-11 ml-1 px-1.5 py-0.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 font-mono text-center"
                />
              </label>
              <label className="text-slate-500 dark:text-slate-400">
                Peak ≥
                <input
                  type="number"
                  min={0}
                  max={25}
                  step={0.5}
                  value={rareMinPct}
                  onChange={(e) => setRareMinPct(Math.max(0, Number(e.target.value)))}
                  className="w-12 ml-1 px-1.5 py-0.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 font-mono text-center"
                />
                %
              </label>
              <button
                type="button"
                onClick={handleFilterRareTaxa}
                className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Remove Rare
              </button>

              <span className="text-slate-400 dark:text-slate-600">|</span>
              <span className="text-slate-600 dark:text-slate-400 inline-flex items-center gap-1">
                <ArrowUpDown className="w-3.5 h-3.5" />
                Sort Cols:
              </span>
              <button
                type="button"
                onClick={() => sortTaxaBy('group')}
                className="px-2 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                Group
              </button>
              <button
                type="button"
                onClick={() => sortTaxaBy('abundance')}
                className="px-2 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                Abundance
              </button>
              <button
                type="button"
                onClick={() => sortTaxaBy('alpha')}
                className="px-2 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                A–Z
              </button>
            </div>
          </div>

          {core.transformations.length > 0 && (
            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
              <History className="w-3.5 h-3.5 shrink-0" />
              <span>
                Latest lineage: <strong>{core.transformations[core.transformations.length - 1].formula}</strong> ·{' '}
                {core.transformations[core.transformations.length - 1].missingPolicy}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 1: Core Assemblage Spreadsheet */}
      {subTab === 'assemblage' && (
        <div className="flex flex-col flex-1 min-h-0">
          {/* Quick Editing & Filtering Ribbon */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-2.5">
              <span>
                Core:{' '}
                <strong className="text-slate-800 dark:text-slate-200 font-medium">
                  {core.name} ({core.coreCode})
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                {(
                  [
                    { id: 'raw', label: 'Stored' },
                    { id: 'percentage', label: 'Percent (%)' },
                    { id: 'concentration', label: 'Concentration' },
                    { id: 'influx', label: 'Influx' },
                  ] as { id: ScaleMode; label: string }[]
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setViewMode(m.id)}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      viewMode === m.id
                        ? 'bg-slate-900 dark:bg-sky-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <InfoTip
                title="Excel Paste & Keyboard Navigation"
                text="Paste multi-cell blocks directly from Excel/Sheets into any Stored cell. Use Arrow keys or Enter to step between cells. Type NA for unmeasured levels (kept separate from true zeros)."
              />
              <span className="hidden xl:inline text-[11px]">
                Paste from Excel · Arrows/Enter navigate · <code className="font-mono text-slate-700 dark:text-slate-300">NA</code> = missing
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter depth/age..."
                  className="pl-7 pr-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 w-32 focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
              </div>
              <select
                value={taxonGroupFilter}
                onChange={(e) => setTaxonGroupFilter(e.target.value as 'ALL' | TaxonGroup)}
                title="Filter columns by ecological or geochemical group"
                className="px-2 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">All Groups ({core.taxa.length})</option>
                {presentGroups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowPrepCols(!showPrepCols)}
                title="Show or hide sample preparation columns (Volume, Spike, LOI)"
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded cursor-pointer"
              >
                {showPrepCols ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                Prep Columns
              </button>
              <button
                type="button"
                onClick={() => addSampleRow()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Sample
              </button>
              <button
                type="button"
                onClick={addTaxonColumn}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Taxon
              </button>
            </div>
          </div>

          {/* Bulk Row Manipulation Strip (appears when >=1 row checked) */}
          {selectedSampleIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-sky-50/80 dark:bg-sky-950/40 border-b border-sky-200 dark:border-sky-900 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-sky-950 dark:text-sky-200">
                  {selectedSampleIds.size} row(s) selected
                </span>
                <button
                  type="button"
                  onClick={() => runBulkAction('fill_zero')}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Fill NA → 0
                </button>
                <button
                  type="button"
                  onClick={() => runBulkAction('zero_to_na')}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Convert 0 → NA
                </button>
                <div className="inline-flex items-center gap-1">
                  <input
                    type="number"
                    step="0.1"
                    value={bulkScaleFactor}
                    onChange={(e) => setBulkScaleFactor(e.target.value)}
                    className="w-14 px-1.5 py-0.5 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-right"
                  />
                  <button
                    type="button"
                    onClick={() => runBulkAction('scale')}
                    className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Multiply Counts (×)
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => runBulkAction('delete')}
                  className="px-2.5 py-1 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
                >
                  Delete Selected
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSampleIds(new Set())}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Clear Selection
              </button>
            </div>
          )}

          <div className="flex-1 overflow-auto">
            <table className="w-full border-collapse text-xs font-mono tabular-nums">
              <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 border-b border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                <tr>
                  <th className="sticky left-0 z-30 bg-slate-100 dark:bg-slate-800 px-2 py-2 text-center border-r border-slate-200 dark:border-slate-700 min-w-[34px]">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedSampleIds(new Set(filteredSamples.map((s) => s.id)));
                        } else {
                          setSelectedSampleIds(new Set());
                        }
                      }}
                      title="Select all visible sample rows for bulk operations"
                      className="accent-sky-600"
                    />
                  </th>
                  <th className="sticky left-[34px] z-30 bg-slate-100 dark:bg-slate-800 px-2.5 py-2 text-left font-sans font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[80px]">
                    Depth (cm)
                  </th>
                  <th className="sticky left-[114px] z-30 bg-slate-100 dark:bg-slate-800 px-2.5 py-2 text-left font-sans font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[90px]">
                    Age (cal BP)
                  </th>
                  <th className="px-2.5 py-2 text-right font-sans font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[86px]">
                    <span className="inline-flex items-center gap-1 justify-end">
                      {getSumColumnLabel(core.proxyType)}
                      <InfoTip text="Sum of taxa marked In Sum in the Taxa Dictionary. Used as the denominator for percentage (%) and Hellinger transforms." />
                    </span>
                  </th>
                  {showPrepCols && (
                    <>
                      <th className="px-2.5 py-2 text-right font-sans font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[74px]">
                        <span className="inline-flex items-center gap-1 justify-end">
                          Vol (cm³)
                          <InfoTip text="Sediment subsample volume (cm³), used to compute concentration (grains/cm³) and influx." />
                        </span>
                      </th>
                      <th className="px-2.5 py-2 text-right font-sans font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[68px]">
                        <span className="inline-flex items-center gap-1 justify-end">
                          Spike
                          <InfoTip text="Exotic marker grains (e.g. Lycopodium spores) counted alongside fossil microfossils to compute absolute concentration." />
                        </span>
                      </th>
                      <th className="px-2.5 py-2 text-right font-sans font-semibold border-r border-slate-300 dark:border-slate-600 min-w-[68px]">
                        LOI (%)
                      </th>
                    </>
                  )}
                  {displayedTaxa.map((t) => (
                    <th
                      key={t.id}
                      className="px-2.5 py-2 text-right font-sans font-medium border-r border-slate-200 dark:border-slate-700 min-w-[104px]"
                    >
                      <div className="flex flex-col items-end">
                        <span
                          className={`truncate max-w-[110px] text-slate-900 dark:text-slate-100 ${
                            t.group === 'Geochemistry' ? '' : 'italic'
                          }`}
                          title={t.name}
                        >
                          {t.name}
                        </span>
                        <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                          {t.group} {t.unit ? `· ${t.unit}` : ''}
                        </span>
                      </div>
                    </th>
                  ))}
                  <th className="px-2 py-2 text-center font-sans font-medium min-w-[78px]">Row</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {filteredSamples.map((s, rowIdx) => {
                  const sum = sampleSums[s.id] ?? 0;
                  const rate = sedRates[s.id] ?? 0.05;
                  const checked = selectedSampleIds.has(s.id);
                  return (
                    <tr
                      key={s.id}
                      className={`transition-colors ${
                        checked
                          ? 'bg-sky-50/60 dark:bg-sky-950/30'
                          : 'hover:bg-sky-50/40 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-2 py-1 border-r border-slate-200 dark:border-slate-800 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = new Set(selectedSampleIds);
                            if (e.target.checked) next.add(s.id);
                            else next.delete(s.id);
                            setSelectedSampleIds(next);
                          }}
                          className="accent-sky-600"
                        />
                      </td>
                      <td className="sticky left-[34px] z-10 bg-white dark:bg-slate-900 px-2 py-1 border-r border-slate-200 dark:border-slate-800 font-semibold text-slate-900 dark:text-slate-100">
                        <input
                          type="number"
                          step="0.5"
                          value={s.depth}
                          onChange={(e) => updateSampleField(s.id, 'depth', e.target.value)}
                          className="w-16 px-1.5 py-1 text-right bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 rounded"
                        />
                      </td>
                      <td className="sticky left-[114px] z-10 bg-white dark:bg-slate-900 px-2 py-1 border-r border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                        <input
                          type="number"
                          value={s.age ?? ''}
                          placeholder="NA"
                          onChange={(e) => updateSampleField(s.id, 'age', e.target.value)}
                          className="w-20 px-1.5 py-1 text-right bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 rounded"
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-right border-r border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 bg-slate-50/60 dark:bg-slate-800/40">
                        {Math.round(sum)}
                      </td>
                      {showPrepCols && (
                        <>
                          <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-800">
                            <input
                              type="number"
                              step="0.1"
                              value={s.volume}
                              onChange={(e) => updateSampleField(s.id, 'volume', e.target.value)}
                              className="w-14 px-1 py-1 text-right bg-transparent focus:outline-none focus:ring-1 focus:ring-sky-500 rounded"
                            />
                          </td>
                          <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-800">
                            <input
                              type="number"
                              value={s.exoticSpike}
                              onChange={(e) => updateSampleField(s.id, 'exoticSpike', e.target.value)}
                              className="w-14 px-1 py-1 text-right bg-transparent focus:outline-none focus:ring-1 focus:ring-sky-500 rounded"
                            />
                          </td>
                          <td className="px-2 py-1 border-r border-slate-300 dark:border-slate-700">
                            <input
                              type="number"
                              step="0.1"
                              value={s.loi ?? ''}
                              placeholder="NA"
                              onChange={(e) => updateSampleField(s.id, 'loi', e.target.value)}
                              className="w-14 px-1 py-1 text-right bg-transparent focus:outline-none focus:ring-1 focus:ring-sky-500 rounded"
                            />
                          </td>
                        </>
                      )}
                      {displayedTaxa.map((t, colIdx) => {
                        const val = getTransformedValueOrNull(s, t, viewMode, sum, rate);
                        const rawCell = s.counts[t.id];
                        return (
                          <td
                            key={t.id}
                            className="px-2 py-1 border-r border-slate-100 dark:border-slate-800/70 text-right"
                          >
                            {viewMode === 'raw' ? (
                              <input
                                type="text"
                                data-grid-cell={`${rowIdx}-${colIdx}`}
                                value={rawCell === null || rawCell === undefined ? 'NA' : String(rawCell)}
                                onChange={(e) => updateCount(s.id, t.id, e.target.value)}
                                onPaste={(e) => handleCellPaste(e, rowIdx, colIdx)}
                                onKeyDown={(e) => handleCellKeyDown(e, rowIdx, colIdx)}
                                className={`w-20 px-1.5 py-1 text-right bg-transparent hover:bg-slate-50 dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 rounded ${
                                  rawCell === null || rawCell === undefined
                                    ? 'text-amber-600 dark:text-amber-400 italic'
                                    : rawCell === 0
                                    ? 'text-slate-300 dark:text-slate-600'
                                    : rawCell < 0
                                    ? 'text-sky-800 dark:text-sky-300'
                                    : 'text-slate-800 dark:text-slate-100'
                                }`}
                              />
                            ) : val === null ? (
                              <span className="text-amber-600 dark:text-amber-400 italic">NA</span>
                            ) : (
                              <span
                                className={
                                  val === 0
                                    ? 'text-slate-300 dark:text-slate-600'
                                    : val < 0
                                    ? 'text-sky-800 dark:text-sky-300'
                                    : 'text-slate-800 dark:text-slate-100'
                                }
                              >
                                {viewMode === 'percentage' && t.group !== 'Geochemistry'
                                  ? `${val.toFixed(1)}%`
                                  : t.group === 'Geochemistry' || Math.abs(val) < 100
                                  ? Number.isInteger(val)
                                    ? val.toString()
                                    : val.toFixed(2)
                                  : Math.round(val).toLocaleString()}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-1.5 py-1 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => addSampleRow(s.id)}
                          title="Insert midpoint sample below this depth"
                          className="p-1 text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateSampleRow(s)}
                          title="Duplicate row"
                          className="p-1 text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSampleRow(s.id)}
                          title="Delete row"
                          className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Taxonomic Dictionary & Group Settings */}
      {subTab === 'taxa' && (
        <div className="flex-1 overflow-auto p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <p className="text-xs text-slate-700 dark:text-slate-200 font-medium">
                Manage taxon codes, synonyms, measurement units, ecological groups, and curve geometry.
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Tip: Add comma-separated <strong>Synonyms</strong> to match fossil taxa against modern training sets, and uncheck <strong>In Sum</strong> for geochemistry, isotopes, charcoal, or spores.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => sortTaxaBy('group')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                Sort by Group
              </button>
              <button
                type="button"
                onClick={addTaxonColumn}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Taxon / Variable
              </button>
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-700 rounded-md overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                <tr>
                  <th className="px-2.5 py-2 text-left">Code</th>
                  <th className="px-2.5 py-2 text-left">Taxon Name</th>
                  <th className="px-2.5 py-2 text-left">
                    <span className="inline-flex items-center gap-1">
                      Synonyms
                      <InfoTip text="Comma-separated alternate spellings or legacy taxonomic names matched automatically in Transfer Functions." />
                    </span>
                  </th>
                  <th className="px-2.5 py-2 text-left">Group</th>
                  <th className="px-2.5 py-2 text-left">Unit</th>
                  <th className="px-2.5 py-2 text-center">Color</th>
                  <th className="px-2.5 py-2 text-center">
                    <span className="inline-flex items-center gap-1 justify-center">
                      In Sum
                      <InfoTip text="Include in denominator sum for % calculations. Uncheck for Aquatics, Spores, Charcoal, Isotopes, and XRF." />
                    </span>
                  </th>
                  <th className="px-2.5 py-2 text-center">Plot</th>
                  <th className="px-2.5 py-2 text-left">Exag</th>
                  <th className="px-2.5 py-2 text-left">Style</th>
                  <th className="px-2.5 py-2 text-center">Del</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {core.taxa.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-2 py-1.5 font-mono">
                      <input
                        type="text"
                        value={t.code ?? ''}
                        onChange={(e) => updateTaxon(t.id, { code: e.target.value })}
                        className="w-16 px-1.5 py-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded uppercase"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        value={t.name}
                        onChange={(e) => updateTaxon(t.id, { name: e.target.value })}
                        className={`w-40 px-2 py-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-slate-900 dark:text-slate-100 ${
                          t.group === 'Geochemistry' ? '' : 'italic'
                        }`}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        value={(t.synonyms ?? []).join(', ')}
                        placeholder="comma-separated"
                        onChange={(e) =>
                          updateTaxon(t.id, {
                            synonyms: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        className="w-36 px-2 py-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-slate-600 dark:text-slate-300"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        value={t.group}
                        onChange={(e) => {
                          const g = e.target.value as TaxonGroup;
                          updateTaxon(t.id, { group: g, color: GROUP_COLORS[g] });
                        }}
                        className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                      >
                        {GROUPS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        value={t.unit ?? ''}
                        placeholder="grains"
                        onChange={(e) => updateTaxon(t.id, { unit: e.target.value })}
                        className="w-20 px-2 py-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="color"
                        value={t.color}
                        onChange={(e) => updateTaxon(t.id, { color: e.target.value })}
                        className="w-7 h-6 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={t.includeInSum}
                        onChange={(e) => updateTaxon(t.id, { includeInSum: e.target.checked })}
                        className="w-4 h-4 accent-sky-600"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={t.showInDiagram}
                        onChange={(e) => updateTaxon(t.id, { showInDiagram: e.target.checked })}
                        className="w-4 h-4 accent-sky-600"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        value={t.exaggeration}
                        onChange={(e) => updateTaxon(t.id, { exaggeration: Number(e.target.value) })}
                        className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono"
                      >
                        <option value={1}>1×</option>
                        <option value={5}>5×</option>
                        <option value={10}>10×</option>
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        value={t.plotStyle}
                        onChange={(e) =>
                          updateTaxon(t.id, { plotStyle: e.target.value as CurvePlotStyle })
                        }
                        className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                      >
                        <option value="silhouette">Silhouette</option>
                        <option value="bar">Bar</option>
                        <option value="line">Line</option>
                        <option value="silhouette-bar">Sil + Bar</option>
                        <option value="symbol">Symbol Points</option>
                        <option value="presence">Presence (●)</option>
                      </select>
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => removeTaxon(t.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Dates (with Method & Reservoir Offset) & Lithology */}
      {subTab === 'chronology' && (
        <div className="flex-1 overflow-auto p-4 space-y-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Chronological Control Points (14C, 210Pb, Tephra, Reservoir Correction)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Enter 14C age and Reservoir ΔR (yr subtracted before IntCal20 calibration) or enter calibrated age directly for 210Pb / Tephra / OSL markers.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={calibrateAllDates}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 rounded hover:bg-sky-100 dark:hover:bg-sky-900/60 cursor-pointer"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  Calibrate All 14C
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitCoreChange({
                      ...core,
                      dates: [
                        ...core.dates,
                        {
                          id: `dt_${Date.now()}`,
                          labId: `LAB-${core.dates.length + 1}`,
                          depth: 100,
                          method: '14C',
                          age14C: 2000,
                          error14C: 40,
                          reservoirOffset: 0,
                          calAge: 1950,
                          calMin: 1840,
                          calMax: 2060,
                          material: 'Bulk sediment',
                          active: true,
                        },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Date
                </button>
              </div>
            </div>
            <div className="border border-slate-200 dark:border-slate-700 rounded-md overflow-x-auto">
              <table className="w-full text-xs border-collapse font-mono tabular-nums">
                <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-700 dark:text-slate-200">
                  <tr>
                    <th className="px-2 py-2 text-center">Active</th>
                    <th className="px-2 py-2 text-left">Lab ID</th>
                    <th className="px-2 py-2 text-left">Method</th>
                    <th className="px-2 py-2 text-right">Depth</th>
                    <th className="px-2 py-2 text-right">14C BP</th>
                    <th className="px-2 py-2 text-right">±1σ</th>
                    <th className="px-2 py-2 text-right">
                      <span className="inline-flex items-center gap-1 justify-end">
                        Reservoir
                        <InfoTip text="Marine or hard-water reservoir offset ΔR (yr) subtracted from raw 14C age prior to IntCal20 calibration." />
                      </span>
                    </th>
                    <th className="px-2 py-2 text-center">Calibrate</th>
                    <th className="px-2 py-2 text-right">Cal Median</th>
                    <th className="px-2 py-2 text-right">95% Min</th>
                    <th className="px-2 py-2 text-right">95% Max</th>
                    <th className="px-2 py-2 text-left">Material</th>
                    <th className="px-2 py-2 text-center">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {core.dates.map((d) => (
                    <tr key={d.id}>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={d.active}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, active: e.target.checked } : x
                              ),
                            })
                          }
                          className="accent-sky-600"
                        />
                      </td>
                      <td className="px-1.5 py-1 font-sans">
                        <input
                          type="text"
                          value={d.labId}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, labId: e.target.value } : x
                              ),
                            })
                          }
                          className="w-24 px-1.5 py-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                        />
                      </td>
                      <td className="px-1.5 py-1 font-sans">
                        <select
                          value={d.method ?? '14C'}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, method: e.target.value as DatingMethod } : x
                              ),
                            })
                          }
                          className="px-1.5 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800"
                        >
                          <option value="14C">14C</option>
                          <option value="210Pb">210Pb</option>
                          <option value="Tephra">Tephra</option>
                          <option value="OSL">OSL</option>
                          <option value="Surface">Surface</option>
                        </select>
                      </td>
                      <td className="px-1.5 py-1 text-right">
                        <input
                          type="number"
                          value={d.depth}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, depth: Number(e.target.value) } : x
                              ),
                            })
                          }
                          className="w-16 px-1.5 py-1 text-right border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                        />
                      </td>
                      <td className="px-1.5 py-1 text-right">
                        <input
                          type="number"
                          value={d.age14C}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, age14C: Number(e.target.value) } : x
                              ),
                            })
                          }
                          className="w-18 px-1.5 py-1 text-right border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                        />
                      </td>
                      <td className="px-1.5 py-1 text-right">
                        <input
                          type="number"
                          value={d.error14C}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, error14C: Number(e.target.value) } : x
                              ),
                            })
                          }
                          className="w-14 px-1.5 py-1 text-right border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                        />
                      </td>
                      <td className="px-1.5 py-1 text-right">
                        <input
                          type="number"
                          value={d.reservoirOffset ?? 0}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, reservoirOffset: Number(e.target.value) } : x
                              ),
                            })
                          }
                          className="w-14 px-1.5 py-1 text-right border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                        />
                      </td>
                      <td className="px-1.5 py-1 text-center font-sans">
                        <button
                          type="button"
                          onClick={() => {
                            const cal = calibrate14C(d.age14C, d.error14C, d.reservoirOffset ?? 0);
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) => (x.id === d.id ? { ...x, ...cal } : x)),
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 rounded hover:bg-sky-100 cursor-pointer"
                        >
                          <Calculator className="w-3 h-3" />
                          Calibrate
                        </button>
                      </td>
                      <td className="px-1.5 py-1 text-right">
                        <input
                          type="number"
                          value={d.calAge}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, calAge: Number(e.target.value) } : x
                              ),
                            })
                          }
                          className="w-18 px-1.5 py-1 text-right border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded font-semibold text-sky-800 dark:text-sky-300"
                        />
                      </td>
                      <td className="px-1.5 py-1 text-right">
                        <input
                          type="number"
                          value={d.calMin}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, calMin: Number(e.target.value) } : x
                              ),
                            })
                          }
                          className="w-16 px-1.5 py-1 text-right border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-slate-600 dark:text-slate-300"
                        />
                      </td>
                      <td className="px-1.5 py-1 text-right">
                        <input
                          type="number"
                          value={d.calMax}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, calMax: Number(e.target.value) } : x
                              ),
                            })
                          }
                          className="w-16 px-1.5 py-1 text-right border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded text-slate-600 dark:text-slate-300"
                        />
                      </td>
                      <td className="px-1.5 py-1 font-sans">
                        <input
                          type="text"
                          value={d.material}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.map((x) =>
                                x.id === d.id ? { ...x, material: e.target.value } : x
                              ),
                            })
                          }
                          className="w-32 px-1.5 py-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                        />
                      </td>
                      <td className="px-2 py-1 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            commitCoreChange({
                              ...core,
                              dates: core.dates.filter((x) => x.id !== d.id),
                            })
                          }
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Stratigraphic Lithology Units (Troels-Smith Symbols)
              </h3>
              <button
                type="button"
                onClick={() => {
                  const last = core.lithology[core.lithology.length - 1];
                  const top = last ? last.bottomDepth : 0;
                  commitCoreChange({
                    ...core,
                    lithology: [
                      ...core.lithology,
                      {
                        id: `lith_${Date.now()}`,
                        topDepth: top,
                        bottomDepth: top + 50,
                        lithology: 'gyttja',
                        description: 'Organic sediment unit',
                      },
                    ],
                  });
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Unit
              </button>
            </div>

            <LithologyLegendPalette />

            <div className="border border-slate-200 dark:border-slate-700 rounded-md overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-right">Top (cm)</th>
                    <th className="px-3 py-2 text-right">Bottom (cm)</th>
                    <th className="px-3 py-2 text-left">Lithology Symbol Preview</th>
                    <th className="px-3 py-2 text-left">Sediment Description</th>
                    <th className="px-3 py-2 text-center">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {core.lithology.map((u) => (
                    <tr key={u.id}>
                      <td className="px-2 py-1.5 text-right font-mono">
                        <input
                          type="number"
                          value={u.topDepth}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              lithology: core.lithology.map((x) =>
                                x.id === u.id ? { ...x, topDepth: Number(e.target.value) } : x
                              ),
                            })
                          }
                          className="w-20 px-2 py-1 text-right border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono">
                        <input
                          type="number"
                          value={u.bottomDepth}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              lithology: core.lithology.map((x) =>
                                x.id === u.id ? { ...x, bottomDepth: Number(e.target.value) } : x
                              ),
                            })
                          }
                          className="w-20 px-2 py-1 text-right border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-2">
                          <LithologySwatch type={u.lithology} width={38} height={24} />
                          <select
                            value={u.lithology}
                            onChange={(e) =>
                              commitCoreChange({
                                ...core,
                                lithology: core.lithology.map((x) =>
                                  x.id === u.id ? { ...x, lithology: e.target.value as LithologyType } : x
                                ),
                              })
                            }
                            className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800"
                          >
                            {LITHOLOGY_CATALOG.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label} ({item.troelsSmith})
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={u.description}
                          onChange={(e) =>
                            commitCoreChange({
                              ...core,
                              lithology: core.lithology.map((x) =>
                                x.id === u.id ? { ...x, description: e.target.value } : x
                              ),
                            })
                          }
                          className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            commitCoreChange({
                              ...core,
                              lithology: core.lithology.filter((x) => x.id !== u.id),
                            })
                          }
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 4: Modern Training Set */}
      {subTab === 'modern' && (
        <div className="flex-1 overflow-auto">
          {project.modernSites.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center p-6">
              <FileSpreadsheet className="w-8 h-8 text-slate-300 dark:text-slate-600 mb-2" />
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No Modern Training Set Loaded
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mt-1">
                Import a CSV/TSV/XLSX calibration set (Site, Environmental Var(s), Species abundances) to run WA, WA-PLS, PLS, and MAT transfer functions.
              </p>
              <button
                type="button"
                onClick={() => setShowImportModal('modern')}
                className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Training Set
              </button>
            </div>
          ) : (
            <table className="w-full border-collapse text-xs font-mono tabular-nums">
              <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 border-b border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                <tr>
                  <th className="sticky left-0 z-30 bg-slate-100 dark:bg-slate-800 px-3 py-2 text-left font-sans font-semibold border-r border-slate-200 dark:border-slate-700 min-w-[130px]">
                    Modern Site
                  </th>
                  {project.modernEnvVars.map((ev) => (
                    <th
                      key={ev.key}
                      className="px-3 py-2 text-right font-sans font-semibold border-r border-slate-300 dark:border-slate-700 bg-sky-50/60 dark:bg-sky-950/50 text-sky-900 dark:text-sky-200 min-w-[100px]"
                    >
                      {ev.label} {ev.unit ? `(${ev.unit})` : ''}
                    </th>
                  ))}
                  {modernSpeciesCols.map((sp) => (
                    <th
                      key={sp}
                      className="px-2.5 py-2 text-right font-sans font-medium italic border-r border-slate-200 dark:border-slate-700 min-w-[96px]"
                    >
                      {sp}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {project.modernSites.map((site) => (
                  <tr key={site.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-3 py-1.5 font-sans font-medium text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800">
                      {site.siteName}
                    </td>
                    {project.modernEnvVars.map((ev) => (
                      <td
                        key={ev.key}
                        className="px-3 py-1.5 text-right border-r border-slate-300 dark:border-slate-700 bg-sky-50/30 dark:bg-sky-950/20 text-sky-900 dark:text-sky-300 font-semibold"
                      >
                        {(site.env[ev.key] ?? 0).toFixed(2)}
                      </td>
                    ))}
                    {modernSpeciesCols.map((sp) => {
                      const val = site.abundances[sp];
                      return (
                        <td
                          key={sp}
                          className={`px-2.5 py-1.5 text-right border-r border-slate-100 dark:border-slate-800/70 ${
                            val === null || val === undefined
                              ? 'text-amber-600 dark:text-amber-400 italic'
                              : val === 0
                              ? 'text-slate-300 dark:text-slate-600'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {val === null || val === undefined ? 'NA' : `${val.toFixed(1)}%`}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Sub-tab 5: Descriptive Statistics (STA-001) */}
      {subTab === 'stats' && (
        <div className="flex-1 overflow-auto p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Descriptive Statistics ({viewMode === 'raw' ? 'Stored Values' : viewMode})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pairwise complete observations; explicit missing (NA) counts are tracked separately from zeros.
              </p>
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-700 rounded-md overflow-x-auto">
            <table className="w-full text-xs font-mono tabular-nums border-collapse">
              <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-700 dark:text-slate-200">
                <tr>
                  <th className="px-3 py-2 text-left">Taxon / Variable</th>
                  <th className="px-2.5 py-2 text-right">n Valid</th>
                  <th className="px-2.5 py-2 text-right">Missing</th>
                  <th className="px-2.5 py-2 text-right">Zeros</th>
                  <th className="px-2.5 py-2 text-right">Min</th>
                  <th className="px-2.5 py-2 text-right">Q25</th>
                  <th className="px-2.5 py-2 text-right">Median</th>
                  <th className="px-2.5 py-2 text-right">Mean</th>
                  <th className="px-2.5 py-2 text-right">Q75</th>
                  <th className="px-2.5 py-2 text-right">Max</th>
                  <th className="px-2.5 py-2 text-right">SD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {descriptiveStats.map((r) => (
                  <tr key={r.taxonId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td
                      className={`px-3 py-1.5 font-sans font-medium text-slate-900 dark:text-slate-100 ${
                        r.group === 'Geochemistry' ? '' : 'italic'
                      }`}
                    >
                      {r.name}
                    </td>
                    <td className="px-2.5 py-1.5 text-right">{r.nValid}</td>
                    <td
                      className={`px-2.5 py-1.5 text-right ${
                        r.nMissing > 0
                          ? 'text-amber-700 dark:text-amber-400 font-semibold'
                          : 'text-slate-400 dark:text-slate-600'
                      }`}
                    >
                      {r.nMissing}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-500 dark:text-slate-400">
                      {r.nZero}
                    </td>
                    <td className="px-2.5 py-1.5 text-right">{r.min.toFixed(2)}</td>
                    <td className="px-2.5 py-1.5 text-right">{r.q25.toFixed(2)}</td>
                    <td className="px-2.5 py-1.5 text-right font-semibold">{r.median.toFixed(2)}</td>
                    <td className="px-2.5 py-1.5 text-right text-sky-800 dark:text-sky-300 font-semibold">
                      {r.mean.toFixed(2)}
                    </td>
                    <td className="px-2.5 py-1.5 text-right">{r.q75.toFixed(2)}</td>
                    <td className="px-2.5 py-1.5 text-right">{r.max.toFixed(2)}</td>
                    <td className="px-2.5 py-1.5 text-right">{r.sd.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 6: Data Validation & QC Report (DAT-007) */}
      {subTab === 'qc' && (
        <div className="flex-1 overflow-auto p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Quality Control &amp; Validation Report
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Checks duplicate depths, proxy-aware low sum thresholds, missing-value semantics, and chronological inversions without altering records automatically.
              </p>
            </div>
            <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {errorCount} error{errorCount === 1 ? '' : 's'} · {warnCount} warning{warnCount === 1 ? '' : 's'}
            </div>
          </div>

          <div className="space-y-2">
            {qcIssues.map((iss) => (
              <div
                key={iss.id}
                className={`p-3 rounded-md border text-xs flex items-start gap-3 ${
                  iss.severity === 'error'
                    ? 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-950 dark:text-rose-200'
                    : iss.severity === 'warning'
                    ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-950 dark:text-amber-200'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                }`}
              >
                {iss.severity === 'error' ? (
                  <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                ) : iss.severity === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <div className="font-semibold">
                    [{iss.severity.toUpperCase()}] {iss.location}: {iss.message}
                  </div>
                  <div className="text-slate-600 dark:text-slate-400">
                    Suggested action: {iss.suggestion}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Enhanced Delimited / Excel / Wide-Long Import Wizard Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {showImportModal === 'core'
                  ? 'Import Core Dataset (CSV / TSV / XLSX / ODS / ASCII)'
                  : 'Import Modern Training Set (CSV / TSV / XLSX / ODS)'}
              </h3>
              <button
                type="button"
                onClick={() => setShowImportModal(null)}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="p-2.5 bg-sky-50/70 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded text-xs text-sky-950 dark:text-sky-200 flex items-start gap-2">
                <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <strong>No rigid Excel template required:</strong> upload any multi-sheet workbook (<code className="font-mono">.xlsx/.xls/.ods</code>) or <code className="font-mono">.csv/.tsv</code> file, pick the worksheet and header row, and either auto-detect columns or switch to <strong>Manual Column Selection</strong> to assign or ignore individual columns.
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Supports Wide Matrices and Long-form tables (<code className="font-mono">Depth, Taxon, Value</code>). Missing tokens stay distinct from zeros.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `paleostrat_${showImportModal}_template.csv`,
                        generateSampleCSVTemplate(showImportModal, core.proxyType),
                        'text/csv'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Sample Template CSV
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.tsv,.txt,.dat,.dta,.xlsx,.xls,.ods"
                    onChange={handleFileRead}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 rounded hover:bg-sky-100 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Choose File (.csv, .xlsx, .ods)...
                  </button>
                </div>
              </div>

              {workbookSheets && (
                <div className="flex flex-wrap items-center gap-3 text-xs bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded p-2.5">
                  <span className="font-semibold text-sky-900 dark:text-sky-200">Workbook Sheet:</span>
                  <select
                    value={workbookSheets.active}
                    onChange={(e) => {
                      setWorkbookSheets({ ...workbookSheets, active: e.target.value });
                      setHeaderRowIdx(0);
                    }}
                    className="px-2 py-1 border border-sky-300 dark:border-sky-700 rounded bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    {workbookSheets.names.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Delimiter</label>
                  <select
                    value={delimiter}
                    onChange={(e) => setDelimiter(e.target.value as 'auto' | ',' | '\t' | ';' | ' ')}
                    className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  >
                    <option value="auto">Auto-detect</option>
                    <option value=",">Comma (,)</option>
                    <option value={'\t'}>Tab (\t)</option>
                    <option value=";">Semicolon (;)</option>
                    <option value=" ">Space-delimited (ASCII)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Decimal</label>
                  <select
                    value={decimalSep}
                    onChange={(e) => setDecimalSep(e.target.value as '.' | ',')}
                    className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  >
                    <option value=".">Period (12.5)</option>
                    <option value=",">Comma (12,5)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Structure</label>
                  <select
                    value={structureOpt}
                    onChange={(e) => setStructureOpt(e.target.value as 'auto' | 'wide' | 'long')}
                    className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  >
                    <option value="auto">Auto ({detectGridStructure(previewGrid)})</option>
                    <option value="wide">Wide Matrix</option>
                    <option value="long">Long (Sample/Taxon/Val)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Header Row</label>
                  <select
                    value={safeHeaderRowIdx}
                    onChange={(e) => setHeaderRowIdx(Number(e.target.value))}
                    disabled={previewGrid.length < 2}
                    className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 disabled:opacity-50"
                  >
                    {Array.from({ length: Math.min(10, Math.max(1, previewGrid.length - 1)) }, (_, idx) => (
                      <option key={idx} value={idx}>
                        Row {idx + 1}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Missing Tokens</label>
                  <input
                    type="text"
                    value={missingTokensRaw}
                    onChange={(e) => setMissingTokensRaw(e.target.value)}
                    className="w-full px-2 py-1.5 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              {showImportModal === 'modern' && mappingMode === 'auto' && (
                <div className="flex items-center gap-2 text-xs">
                  <label className="text-slate-700 dark:text-slate-300 font-medium">
                    Environmental variable columns after Site Name:
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={modernEnvCount}
                    onChange={(e) => setModernEnvCount(Math.max(1, Number(e.target.value)))}
                    className="w-16 px-2 py-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded font-mono"
                  />
                </div>
              )}

              {!workbookSheets && (
                <textarea
                  value={pasteBuffer}
                  onChange={(e) => setPasteBuffer(e.target.value)}
                  rows={5}
                  placeholder={
                    showImportModal === 'core'
                      ? 'Depth,Age,Betula,Pinus,Quercus,Poaceae\n10,180,45,32,20,88\n30,520,52,NA,25,65'
                      : 'Site,pH,Tabellaria flocculosa,Achnanthidium minutissimum\nLake1,5.2,34.5,4.1'
                  }
                  className="w-full p-3 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
              )}

              {previewGrid.length > 0 && (
                <div className="space-y-3">
                  {/* Auto vs Manual Column Mapping Switcher */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded p-2.5 text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      Column Assignment Mode
                    </span>
                    <div className="inline-flex p-0.5 bg-slate-200/80 dark:bg-slate-950 rounded">
                      <button
                        type="button"
                        onClick={() => setMappingMode('auto')}
                        className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                          mappingMode === 'auto'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Auto-Detect Columns
                      </button>
                      <button
                        type="button"
                        onClick={() => setMappingMode('manual')}
                        className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                          mappingMode === 'manual'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Manual Column Selection ({(previewGrid[safeHeaderRowIdx] ?? []).length} cols)
                      </button>
                    </div>
                  </div>

                  {mappingMode === 'manual' && structureOpt !== 'long' && (
                    <div className="border border-slate-200 dark:border-slate-700 rounded overflow-hidden">
                      <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-center justify-between">
                        <span>Assign Excel / Sheet Columns to PaleoStrat Fields</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          Set unused metadata/notes columns to &quot;Ignore&quot;
                        </span>
                      </div>
                      <div className="max-h-52 overflow-y-auto">
                        {showImportModal === 'core' ? (
                          <table className="w-full text-xs border-collapse">
                            <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                              <tr>
                                <th className="px-2.5 py-1.5 text-left">Sheet Header</th>
                                <th className="px-2.5 py-1.5 text-left">1st Value</th>
                                <th className="px-2.5 py-1.5 text-left">Import As</th>
                                <th className="px-2.5 py-1.5 text-left">Group (if Taxon)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {coreMappings.map((cm, idx) => (
                                <tr key={cm.colIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                  <td className="px-2.5 py-1 font-medium text-slate-900 dark:text-slate-100">
                                    <input
                                      type="text"
                                      value={cm.header}
                                      onChange={(e) =>
                                        setCoreMappings((prev) =>
                                          prev.map((m, i) => (i === idx ? { ...m, header: e.target.value } : m))
                                        )
                                      }
                                      className="w-full px-1.5 py-0.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                    />
                                  </td>
                                  <td className="px-2.5 py-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                    {previewGrid[safeHeaderRowIdx + 1]?.[cm.colIndex] ?? '—'}
                                  </td>
                                  <td className="px-2.5 py-1">
                                    <select
                                      value={cm.role}
                                      onChange={(e) => {
                                        const nextRole = e.target.value as CoreColRole;
                                        setCoreMappings((prev) =>
                                          prev.map((m, i) => {
                                            if (i === idx) return { ...m, role: nextRole };
                                            if (nextRole === 'depth' && m.role === 'depth') return { ...m, role: 'ignore' };
                                            return m;
                                          })
                                        );
                                      }}
                                      className="w-full px-1.5 py-0.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
                                    >
                                      <option value="depth">Depth (cm)</option>
                                      <option value="age">Age (cal BP)</option>
                                      <option value="volume">Sample Volume (cm³)</option>
                                      <option value="spike">Exotic Spike</option>
                                      <option value="loi">LOI (%)</option>
                                      <option value="taxon">Taxon / Proxy Variable</option>
                                      <option value="ignore">Ignore (Skip)</option>
                                    </select>
                                  </td>
                                  <td className="px-2.5 py-1">
                                    {cm.role === 'taxon' ? (
                                      <select
                                        value={cm.group}
                                        onChange={(e) =>
                                          setCoreMappings((prev) =>
                                            prev.map((m, i) =>
                                              i === idx ? { ...m, group: e.target.value as TaxonGroup } : m
                                            )
                                          )
                                        }
                                        className="w-full px-1.5 py-0.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
                                      >
                                        {GROUPS.map((g) => (
                                          <option key={g} value={g}>
                                            {g}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <span className="text-[11px] text-slate-400">—</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <table className="w-full text-xs border-collapse">
                            <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                              <tr>
                                <th className="px-2.5 py-1.5 text-left">Sheet Header</th>
                                <th className="px-2.5 py-1.5 text-left">1st Value</th>
                                <th className="px-2.5 py-1.5 text-left">Import As</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {modernMappings.map((mm, idx) => (
                                <tr key={mm.colIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                  <td className="px-2.5 py-1 font-medium text-slate-900 dark:text-slate-100">
                                    <input
                                      type="text"
                                      value={mm.header}
                                      onChange={(e) =>
                                        setModernMappings((prev) =>
                                          prev.map((m, i) => (i === idx ? { ...m, header: e.target.value } : m))
                                        )
                                      }
                                      className="w-full px-1.5 py-0.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                    />
                                  </td>
                                  <td className="px-2.5 py-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                    {previewGrid[safeHeaderRowIdx + 1]?.[mm.colIndex] ?? '—'}
                                  </td>
                                  <td className="px-2.5 py-1">
                                    <select
                                      value={mm.role}
                                      onChange={(e) => {
                                        const nextRole = e.target.value as ModernColRole;
                                        setModernMappings((prev) =>
                                          prev.map((m, i) => {
                                            if (i === idx) return { ...m, role: nextRole };
                                            if (nextRole === 'site' && m.role === 'site') return { ...m, role: 'ignore' };
                                            return m;
                                          })
                                        );
                                      }}
                                      className="w-full px-1.5 py-0.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
                                    >
                                      <option value="site">Modern Site Name</option>
                                      <option value="env">Environmental Variable</option>
                                      <option value="taxon">Taxon / Species</option>
                                      <option value="ignore">Ignore (Skip)</option>
                                    </select>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="border border-slate-200 dark:border-slate-700 rounded overflow-hidden">
                    <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 flex justify-between">
                      <span>
                        Parsed Preview ({Math.max(0, previewGrid.length - safeHeaderRowIdx - 1)} data rows × {(previewGrid[safeHeaderRowIdx] ?? []).length} cols)
                      </span>
                      <span className="font-mono">Detected: {detectGridStructure(previewGrid)}</span>
                    </div>
                    <div className="max-h-36 overflow-auto">
                      <table className="w-full text-[11px] font-mono border-collapse">
                        <thead className="bg-slate-100 dark:bg-slate-800">
                          <tr>
                            {(previewGrid[safeHeaderRowIdx] ?? []).slice(0, 8).map((h, i) => (
                              <th
                                key={i}
                                className="px-2 py-1 text-left border-r border-slate-200 dark:border-slate-700"
                              >
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {previewGrid.slice(safeHeaderRowIdx + 1, safeHeaderRowIdx + 6).map((row, r) => (
                            <tr key={r}>
                              {row.slice(0, 8).map((cell, c) => (
                                <td
                                  key={c}
                                  className="px-2 py-1 border-r border-slate-100 dark:border-slate-800"
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {importError && (
                <div className="p-2.5 text-xs text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded">
                  {importError}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowImportModal(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={applyImport}
                  disabled={previewGrid.length < 2}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Confirm &amp; Import
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
