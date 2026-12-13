import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  CoreDataset,
  ModernSite,
  ResearchProject,
  TaxonGroup,
  TaxonMeta,
  CoreSample,
} from '../types/paleo';
import {
  CoreColRole,
  CoreColumnMappingItem,
  importCoreWithMapping,
  importModernSetWithMapping,
  inferCoreColumnMappings,
  inferModernColumnMappings,
  ModernColRole,
  ModernColumnMappingItem,
  parseDelimitedText,
  readWorkbookFile,
} from '../utils/fileParsers';

interface SpreadsheetImportModalProps {
  open: boolean;
  initialTarget?: 'core' | 'modern';
  project: ResearchProject;
  core: CoreDataset;
  onClose: () => void;
  onApplyCoreImport: (
    mode: 'replace' | 'new',
    coreTitle: string,
    proxyType: CoreDataset['proxyType'],
    taxa: TaxonMeta[],
    samples: CoreSample[]
  ) => void;
  onApplyModernImport: (
    modernEnvVars: { key: string; label: string; unit: string }[],
    modernSites: ModernSite[]
  ) => void;
}

const TAXON_GROUPS: TaxonGroup[] = [
  'Trees',
  'Shrubs',
  'Herbs',
  'Spores',
  'Aquatics',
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

export const SpreadsheetImportModal: React.FC<SpreadsheetImportModalProps> = ({
  open,
  initialTarget = 'core',
  core,
  onClose,
  onApplyCoreImport,
  onApplyModernImport,
}) => {
  const [target, setTarget] = useState<'core' | 'modern'>(initialTarget);
  const [fileName, setFileName] = useState('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [sheetGetter, setSheetGetter] = useState<((name: string) => string[][]) | null>(null);
  const [grid, setGrid] = useState<string[][]>([]);
  const [headerRowIdx, setHeaderRowIdx] = useState(0);
  const [decimalSep, setDecimalSep] = useState<'.' | ','>('.');
  const [coreMode, setCoreMode] = useState<'replace' | 'new'>('replace');
  const [newCoreTitle, setNewCoreTitle] = useState(`${core.name} (Imported)`);
  const [proxyType, setProxyType] = useState<CoreDataset['proxyType']>(core.proxyType);
  const [coreMapping, setCoreMapping] = useState<CoreColumnMappingItem[]>([]);
  const [modernMapping, setModernMapping] = useState<ModernColumnMappingItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      setTarget(initialTarget);
      setErrorMsg(null);
    }
  }, [open, initialTarget]);

  const applyGridAndInfer = (
    nextGrid: string[][],
    nextHeaderIdx: number,
    nextTarget: 'core' | 'modern'
  ) => {
    setGrid(nextGrid);
    setHeaderRowIdx(nextHeaderIdx);
    const headers = nextGrid[nextHeaderIdx] ?? [];
    if (nextTarget === 'core') {
      setCoreMapping(inferCoreColumnMappings(headers, proxyType));
    } else {
      setModernMapping(inferModernColumnMappings(headers, 1));
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setFileName(file.name);
    const lower = file.name.toLowerCase();

    if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.ods')) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const buf = reader.result as ArrayBuffer;
          const wb = readWorkbookFile(buf);
          if (wb.sheetNames.length === 0) {
            setErrorMsg('No readable sheets found in this workbook.');
            return;
          }
          const preferred =
            target === 'modern'
              ? wb.sheetNames.find((s) => /mod|train|calib|surf/i.test(s)) ?? wb.sheetNames[0]
              : wb.sheetNames.find((s) => /core|assemblage|data|sheet1/i.test(s)) ??
                wb.sheetNames[0];
          setSheetNames(wb.sheetNames);
          setSelectedSheet(preferred);
          setSheetGetter(() => wb.getSheetGrid);
          const g = wb.getSheetGrid(preferred);
          applyGridAndInfer(g, 0, target);
        } catch {
          setErrorMsg('Could not parse this spreadsheet file. Verify it is a valid XLSX/XLS/ODS file.');
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        const g = parseDelimitedText(String(reader.result ?? ''), {
          delimiter: 'auto',
          decimalSeparator: decimalSep,
        });
        setSheetNames([]);
        setSelectedSheet('');
        setSheetGetter(null);
        if (g.length < 2) {
          setErrorMsg('File has fewer than 2 non-empty rows.');
          return;
        }
        applyGridAndInfer(g, 0, target);
      };
      reader.readAsText(file);
    }
    e.target.value = '';
  };

  const handleSheetChange = (sheet: string) => {
    setSelectedSheet(sheet);
    if (sheetGetter) {
      const g = sheetGetter(sheet);
      applyGridAndInfer(g, 0, target);
    }
  };

  const handleTargetSwitch = (nextTarget: 'core' | 'modern') => {
    setTarget(nextTarget);
    setErrorMsg(null);
    if (grid.length > headerRowIdx) {
      applyGridAndInfer(grid, headerRowIdx, nextTarget);
    }
  };

  const previewSummary = useMemo(() => {
    if (grid.length <= headerRowIdx + 1) return null;
    if (target === 'core') {
      const hasDepth = coreMapping.some((m) => m.role === 'depth');
      const taxaCount = coreMapping.filter((m) => m.role === 'taxon').length;
      return {
        valid: hasDepth && taxaCount > 0,
        detail: `${grid.length - headerRowIdx - 1} data rows · ${taxaCount} proxy/taxon columns`,
      };
    }
    const hasSite = modernMapping.some((m) => m.role === 'site');
    const envCount = modernMapping.filter((m) => m.role === 'env').length;
    const taxaCount = modernMapping.filter((m) => m.role === 'taxon').length;
    return {
      valid: hasSite && envCount > 0 && taxaCount > 0,
      detail: `${grid.length - headerRowIdx - 1} sites · ${envCount} env var(s) · ${taxaCount} taxa`,
    };
  }, [grid, headerRowIdx, target, coreMapping, modernMapping]);

  const handleApply = () => {
    setErrorMsg(null);
    if (target === 'core') {
      const parsed = importCoreWithMapping(grid, headerRowIdx, coreMapping, {
        decimalSeparator: decimalSep,
      });
      if (!parsed) {
        setErrorMsg(
          'Import requires at least 1 numeric Depth column, 1 Taxon/Proxy column, and 1 valid numeric row.'
        );
        return;
      }
      onApplyCoreImport(coreMode, newCoreTitle.trim() || `${core.name} (Imported)`, proxyType, parsed.taxa, parsed.samples);
      onClose();
    } else {
      const parsed = importModernSetWithMapping(grid, headerRowIdx, modernMapping, {
        decimalSeparator: decimalSep,
      });
      if (!parsed) {
        setErrorMsg(
          'Modern training set requires Site Name, at least 1 Environmental variable, 1 Taxon column, and ≥3 valid sites.'
        );
        return;
      }
      onApplyModernImport(parsed.modernEnvVars, parsed.modernSites);
      onClose();
    }
  };

  if (!open) return null;

  const samplePreviewRows = grid.slice(headerRowIdx + 1, headerRowIdx + 5);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Flexible Excel / CSV Data Import &amp; Manual Column Mapper
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No fixed template required — pick any sheet, header row, and assign columns manually.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            aria-label="Close Excel importer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Target Selector & File Picker */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md p-3">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded">
              <button
                type="button"
                onClick={() => handleTargetSwitch('core')}
                className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                  target === 'core'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Core Samples / Geochem Table
              </button>
              <button
                type="button"
                onClick={() => handleTargetSwitch('modern')}
                className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                  target === 'modern'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Modern Calibration Training Set
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.ods,.csv,.tsv,.txt"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {fileName ? 'Choose Another File' : 'Select .xlsx / .xls / .ods / .csv'}
              </button>
              {fileName && (
                <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                  {fileName}
                </span>
              )}
            </div>
          </div>

          {grid.length > 0 && (
            <>
              {/* Workbook Sheet, Header Row, Decimal Separator & Core Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-3">
                {sheetNames.length > 0 && (
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Worksheet Tab
                    </label>
                    <select
                      value={selectedSheet}
                      onChange={(e) => handleSheetChange(e.target.value)}
                      className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                    >
                      {sheetNames.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Header Row
                  </label>
                  <select
                    value={headerRowIdx}
                    onChange={(e) => applyGridAndInfer(grid, Number(e.target.value), target)}
                    className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                  >
                    {grid.slice(0, 8).map((row, idx) => (
                      <option key={idx} value={idx}>
                        Row {idx + 1}: {row.slice(0, 4).join(' | ').slice(0, 34)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Decimal Format
                  </label>
                  <select
                    value={decimalSep}
                    onChange={(e) => setDecimalSep(e.target.value as '.' | ',')}
                    className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                  >
                    <option value=".">Point (12.34)</option>
                    <option value=",">Comma (12,34)</option>
                  </select>
                </div>

                {target === 'core' && (
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Destination Core
                    </label>
                    <select
                      value={coreMode}
                      onChange={(e) => setCoreMode(e.target.value as 'replace' | 'new')}
                      className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                    >
                      <option value="replace">Update Active Core ({core.coreCode})</option>
                      <option value="new">Add as New Multi-Proxy Core</option>
                    </select>
                  </div>
                )}
              </div>

              {target === 'core' && coreMode === 'new' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md p-3">
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      New Core Title
                    </label>
                    <input
                      type="text"
                      value={newCoreTitle}
                      onChange={(e) => setNewCoreTitle(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Proxy Type
                    </label>
                    <select
                      value={proxyType}
                      onChange={(e) => setProxyType(e.target.value as CoreDataset['proxyType'])}
                      className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                    >
                      <option value="pollen">Pollen &amp; Spores</option>
                      <option value="diatoms">Diatoms</option>
                      <option value="chironomids">Chironomids</option>
                      <option value="foraminifera">Foraminifera</option>
                      <option value="isotopes">Stable Isotopes (δ18O / δ13C)</option>
                      <option value="geochemistry">Geochemistry / Biomarkers (Mg/Ca, UK&apos;37, XRF)</option>
                      <option value="multi-proxy">Multi-Proxy</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Column Mapping Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                <div className="px-3 py-2 bg-slate-100 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Manual Column Role Assignment
                  </span>
                  {previewSummary && (
                    <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {previewSummary.detail}
                    </span>
                  )}
                </div>
                <div className="max-h-64 overflow-y-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-1.5 text-left">Column Header</th>
                        <th className="px-3 py-1.5 text-left">Sample Preview</th>
                        <th className="px-3 py-1.5 text-left">Assigned Role</th>
                        {target === 'core' && <th className="px-3 py-1.5 text-left">Group</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {target === 'core'
                        ? coreMapping.map((item, idx) => (
                            <tr key={item.colIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              <td className="px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100">
                                {item.header}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {samplePreviewRows
                                  .map((r) => r[item.colIndex] ?? '')
                                  .filter(Boolean)
                                  .slice(0, 3)
                                  .join(', ') || '—'}
                              </td>
                              <td className="px-3 py-1.5">
                                <select
                                  value={item.role}
                                  onChange={(e) => {
                                    const role = e.target.value as CoreColRole;
                                    setCoreMapping((prev) =>
                                      prev.map((m, i) => (i === idx ? { ...m, role } : m))
                                    );
                                  }}
                                  className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                                >
                                  <option value="depth">Depth (cm)</option>
                                  <option value="age">Age (cal yr BP)</option>
                                  <option value="volume">Sample Volume (cm³)</option>
                                  <option value="spike">Exotic Spike</option>
                                  <option value="loi">LOI (%)</option>
                                  <option value="taxon">Taxon / Proxy Variable</option>
                                  <option value="ignore">Ignore Column</option>
                                </select>
                              </td>
                              <td className="px-3 py-1.5">
                                {item.role === 'taxon' ? (
                                  <select
                                    value={item.group}
                                    onChange={(e) => {
                                      const group = e.target.value as TaxonGroup;
                                      setCoreMapping((prev) =>
                                        prev.map((m, i) => (i === idx ? { ...m, group } : m))
                                      );
                                    }}
                                    className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                                  >
                                    {TAXON_GROUPS.map((g) => (
                                      <option key={g} value={g}>
                                        {g}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          ))
                        : modernMapping.map((item, idx) => (
                            <tr key={item.colIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              <td className="px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100">
                                {item.header}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {samplePreviewRows
                                  .map((r) => r[item.colIndex] ?? '')
                                  .filter(Boolean)
                                  .slice(0, 3)
                                  .join(', ') || '—'}
                              </td>
                              <td className="px-3 py-1.5">
                                <select
                                  value={item.role}
                                  onChange={(e) => {
                                    const role = e.target.value as ModernColRole;
                                    setModernMapping((prev) =>
                                      prev.map((m, i) => (i === idx ? { ...m, role } : m))
                                    );
                                  }}
                                  className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                                >
                                  <option value="site">Site / Lake Name</option>
                                  <option value="env">Environmental Variable (Target)</option>
                                  <option value="taxon">Taxon Abundance</option>
                                  <option value="ignore">Ignore Column</option>
                                </select>
                              </td>
                            </tr>
                          ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {grid.length === 0 && (
            <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-md p-8 text-center text-slate-500 dark:text-slate-400">
              Choose any Excel (<code>.xlsx</code>, <code>.xls</code>), LibreOffice (<code>.ods</code>), or delimited text (<code>.csv</code>, <code>.tsv</code>) file to preview worksheets and map columns interactively.
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Blank/NA cells remain missing (NA) rather than silently converting to 0.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={grid.length < 2}
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Apply Import
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
