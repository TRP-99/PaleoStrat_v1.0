import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  Check,
  Clock,
  Compass,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Layers,
  Play,
  Search,
  X,
} from 'lucide-react';
import { ResearchProject } from '../types/paleo';
import { PRACTICE_DATASETS_META } from '../data/benchmarks';
import { downloadTextFile, exportPracticeWorkbookXLSX } from '../utils/fileParsers';
import { ForamLogo } from './ForamLogo';

type ManualChapterId = 'workflow' | 'agedepth' | 'reconstructions' | 'plotting' | 'practice';

interface PaleoStratManualModalProps {
  open: boolean;
  onClose: () => void;
  projects: ResearchProject[];
  onLoadPracticeProject: (
    projectId: string,
    targetView?: 'diagram' | 'matrix' | 'agedepth' | 'transfer' | 'ordination'
  ) => void;
}

const CHAPTERS: { id: ManualChapterId; label: string; icon: React.ReactNode }[] = [
  { id: 'workflow', label: '1. Workflow & Excel Import', icon: <FileSpreadsheet className="w-3.5 h-3.5" /> },
  { id: 'agedepth', label: '2. Age-Depth & Hiatuses', icon: <Clock className="w-3.5 h-3.5" /> },
  { id: 'reconstructions', label: '3. Reconstructions & Equations', icon: <FlaskConical className="w-3.5 h-3.5" /> },
  { id: 'plotting', label: '4. Plots, Ordination & R', icon: <Layers className="w-3.5 h-3.5" /> },
  { id: 'practice', label: '5. Practice Datasets (.xlsx)', icon: <Database className="w-3.5 h-3.5" /> },
];

export const PaleoStratManualModal: React.FC<PaleoStratManualModalProps> = ({
  open,
  onClose,
  projects,
  onLoadPracticeProject,
}) => {
  const [chapter, setChapter] = useState<ManualChapterId>('workflow');
  const [searchTerm, setSearchTerm] = useState('');
  const [citeCopied, setCiteCopied] = useState(false);

  const citationText =
    'Pillay, T.R (2026). PaleoStrat: Unified Palaeoecological Data Analysis & Stratigraphic Workbench (v1.0.0). Zenodo. https://doi.org/10.5281/zenodo.25155495';

  const filteredPractice = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return PRACTICE_DATASETS_META;
    return PRACTICE_DATASETS_META.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.proxyFocus.toLowerCase().includes(q) ||
        d.bestTools.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q)
    );
  }, [searchTerm]);

  const downloadOfflineHtmlManual = () => {
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>PaleoStrat Scientific Reference Manual</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; max-width: 920px; margin: 40px auto; padding: 0 24px; line-height: 1.65; }
  header { border-bottom: 2px solid #0284c7; padding-bottom: 16px; margin-bottom: 28px; }
  h1 { margin: 0; font-size: 26px; color: #0f172a; }
  h2 { margin-top: 30px; font-size: 18px; color: #0369a1; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 2px 6px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 13px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; }
</style>
</head>
<body>
<header>
  <h1>PaleoStrat Scientific Reference &amp; User Manual</h1>
  <p>By T.R Pillay · DOI: <a href="https://doi.org/10.5281/zenodo.25155495">10.5281/zenodo.25155495</a> · Multi-Proxy Stratigraphy, Radiocarbon &amp; Sea-Level Chronology, Quantitative Reconstructions, and Publication Diagrams</p>
</header>
<h2>1. Flexible Spreadsheet Import (No Fixed Template)</h2>
<p>Import <code>.xlsx</code>, <code>.xls</code>, <code>.ods</code>, <code>.csv</code>, or <code>.tsv</code> files directly in <strong>Data Matrix</strong> or <strong>Reconstructions</strong>. Pick any worksheet tab, select your header row, and manually map columns (Depth, Age, Volume, Spike, LOI, Taxa/Proxies, or Modern Site &amp; Environmental targets). Missing values stay <code>NA</code> rather than converting silently to <code>0</code>.</p>
<h2>2. Age-Depth Models &amp; Sedimentary Hiatuses</h2>
<p>Calibrate 14C dates with marine or hardwater reservoir offsets (ΔR) and pair with 210Pb, Tephra, or OSL markers. Mark sedimentary hiatuses at sharp stratigraphic breaks so interpolation and age curves break cleanly across unconformities.</p>
<h2>3. Quantitative Reconstructions</h2>
<ul>
  <li><strong>Biological Transfer Functions:</strong> WA-PLS, WA (Inverse/Classical, tolerance downweighted), Linear PLS, and Modern Analogue Technique (MAT) with leave-one-out or k-fold cross-validation, van der Voet randomization tests, bootstrap uncertainty, and MinDC Squared Chord Distance analogue diagnostics.</li>
  <li><strong>Relative Sea Level (SWLI → PME → RSL):</strong> Converts Standardized Water Level Index or direct elevation into Paleo-Marsh Elevation and Sea-Level Index Points (SLIPs) with HOLSEA-style propagated survey, tidal, and decompaction uncertainties.</li>
  <li><strong>Geochemistry &amp; Biomarkers:</strong> Epstein/Shackleton &amp; Kim–O'Neil δ18O, Bemis δ18O, Anand/Elderfield Mg/Ca, Müller U^K'_37 alkenones, Kim TEX86^H, and custom linear regression Y = mX + c.</li>
  <li><strong>Pollen Biomization:</strong> Plant Functional Type → Biome affinity scores (Prentice et al. 1996 / Peyron et al. 1998) across 8 Quaternary biomes plus Arboreal Forest Index.</li>
</ul>
<h2>4. Stratigraphic Diagrams &amp; Reproducible R Scripts</h2>
<p>Customize open-source typography, edit titles and labels directly, overlay multiple cores, toggle MinDC and multiple environmental/RSL curves, and export vector SVG, 300-DPI PNG/TIFF, or PDF. Experienced researchers can inspect optional CRAN R scripts (<code>rioja</code>, <code>analogue</code>, <code>vegan</code>, <code>ggplot2</code>) from the Reconstructions header.</p>
</body>
</html>`;
    downloadTextFile('PaleoStrat_Manual.html', html, 'text/html');
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-2xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Branded PaleoStrat Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ForamLogo className="w-9 h-9 shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  PaleoStrat Scientific Manual &amp; Practice Library
                </h2>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  by T.R Pillay
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Complete step-by-step methodology, paleocalibration equations, and packaged datasets for multi-proxy research.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={downloadOfflineHtmlManual}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Save Offline HTML Manual
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
              aria-label="Close manual"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body Split: Sidebar Chapters + Scrollable Content */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          <nav className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60 p-3 space-y-1">
            {CHAPTERS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setChapter(c.id)}
                className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md text-left transition-colors cursor-pointer ${
                  chapter === c.id
                    ? 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-300 border border-slate-200 dark:border-slate-700 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {c.icon}
                <span>{c.label}</span>
              </button>
            ))}

            <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 px-2 space-y-2.5 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="space-y-1">
                <div className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <BookMarked className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  Zero-Code &amp; Offline Ready
                </div>
                <p className="leading-relaxed">
                  Every calculation runs locally in your browser. Beginners never need code; optional CRAN R scripts are tucked behind the <strong>R Script</strong> button across Age-Depth, Ordination, Stratigraphic Plot, and Reconstructions.
                </p>
              </div>
              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-semibold text-slate-700 dark:text-slate-300">How to Cite</div>
                <p className="leading-relaxed">
                  Pillay, T.R (2026). <em>PaleoStrat</em> (v1.0.0). Zenodo.{' '}
                  <a
                    href="https://doi.org/10.5281/zenodo.25155495"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-[10px] text-sky-700 dark:text-sky-400 hover:underline break-all"
                  >
                    https://doi.org/10.5281/zenodo.25155495
                  </a>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(citationText);
                    setCiteCopied(true);
                    setTimeout(() => setCiteCopied(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  {citeCopied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  {citeCopied ? 'Citation Copied' : 'Copy Citation'}
                </button>
              </div>
            </div>
          </nav>

          <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            {chapter === 'workflow' && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    End-to-End PaleoStrat Pipeline
                  </h3>
                  <p className="text-slate-600 dark:text-slate-400">
                    PaleoStrat integrates sediment core data management, radiocarbon &amp; isotopic age-depth modeling, multivariate ordination, quantitative environmental &amp; sea-level reconstructions, and publication-grade stratigraphic plotting in one workspace.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-slate-50/70 dark:bg-slate-950 space-y-2">
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Does my Excel file need to match a rigid template?
                    </h4>
                    <p>
                      <strong>No.</strong> Any <code>.xlsx</code>, <code>.xls</code>, <code>.ods</code>, <code>.csv</code>, or <code>.tsv</code> sheet works out of the box—whether formatted wide (samples as rows, taxa/geochem variables as columns) or normalized long tables.
                    </p>
                    <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-400">
                      <li>Choose any worksheet tab in multi-sheet Excel files.</li>
                      <li>Set whichever row contains your column headers (skipping title notes).</li>
                      <li>Manually override any column role (<code>Depth</code>, <code>Age</code>, <code>Volume</code>, <code>Spike</code>, <code>LOI</code>, <code>Taxon / Proxy</code>, or <code>Ignore</code>) and assign ecological groups before importing.</li>
                    </ul>
                  </div>

                  <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-slate-50/70 dark:bg-slate-950 space-y-2">
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Why NA vs. 0 Matters in Palaeoecology
                    </h4>
                    <p>
                      A counted pollen slide with zero <em>Ulmus</em> means <code>0</code>% abundance, whereas a level where <code>LOI</code> or <code>δ18O</code> was not measured must stay <code>NA</code>.
                    </p>
                    <p className="text-slate-600 dark:text-slate-400">
                      PaleoStrat preserves <code>NA</code> cells across imports, ordination, geochemistry calibration, and stratigraphic curves so unmeasured depths never bias means or pull lines artificially to zero.
                    </p>
                  </div>
                </div>
              </>
            )}

            {chapter === 'agedepth' && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    Chronology Calibration, Reservoir Offsets &amp; Hiatus Handling
                  </h3>
                  <p className="text-slate-600 dark:text-slate-400">
                    Combine <code>14C</code> radiocarbon dates, <code>210Pb</code> surface chronologies, known <code>Tephra</code> isochrons, and <code>OSL</code> ages in a single depth-age table.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-2">
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Modeling Algorithms
                    </h4>
                    <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-400">
                      <li><strong>Bacon Piecewise / Bchron / OxCal P-Sequence:</strong> Monotonic accumulation envelopes with realistic age-uncertainty bands.</li>
                      <li><strong>PCHIP Monotone Cubic:</strong> Smooth monotonic interpolation guaranteed free of age reversals between chronological tie-points.</li>
                      <li><strong>LOESS / Linear Interpolation:</strong> Useful for uniform sedimentation regimes or quick exploratory checks.</li>
                    </ul>
                  </div>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-2">
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Sedimentary Hiatuses &amp; Reservoir Offsets (ΔR)
                    </h4>
                    <p className="text-slate-600 dark:text-slate-400">
                      Add a <strong>Hiatus Depth</strong> wherever lithology indicates erosion, desiccation, or missing sediment. PaleoStrat splits accumulation curves across each hiatus, reports estimated missing time, and renders clean unconformity markers on both Age-Depth and Stratigraphic diagrams.
                    </p>
                    <p className="text-slate-600 dark:text-slate-400">
                      For marine foraminifera or hardwater lake carbonates, enter a non-zero <strong>Reservoir Offset ΔR</strong> (e.g. 400 yr in the Equatorial Atlantic practice core) before calibration.
                    </p>
                  </div>
                </div>
              </>
            )}

            {chapter === 'reconstructions' && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    Quantitative Environmental, Sea-Level &amp; Geochemical Reconstructions
                  </h3>
                  <p className="text-slate-600 dark:text-slate-400">
                    Open the <strong>Reconstructions</strong> tab to run biological training-set models, salt-marsh sea-level pipelines, direct geochemical/biomarker equations, and pollen biomization.
                  </p>
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                  <table className="w-full border-collapse text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="px-3 py-2 text-left">Module</th>
                        <th className="px-3 py-2 text-left">Method / Formula</th>
                        <th className="px-3 py-2 text-left">When to Use &amp; Key Output</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      <tr>
                        <td className="px-3 py-2 font-semibold">Transfer Functions</td>
                        <td className="px-3 py-2 font-mono text-[11px]">WA-PLS, WA, PLS, MAT</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                          Requires modern calibration set (LOO/k-fold CV, van der Voet test, bootstrap ±SE, MinDC SCD percentiles).
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 font-semibold">Sea Level (RSL)</td>
                        <td className="px-3 py-2 font-mono text-[11px]">RSL = SampleAlt − PME</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                          Converts salt-marsh foraminifera or diatom SWLI (100=MTL, 200=MHHW) to Paleo-Marsh Elevation and HOLSEA SLIP CSV.
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 font-semibold">δ18O Paleotemp</td>
                        <td className="px-3 py-2 font-mono text-[11px]">Epstein / Kim &amp; O&apos;Neil / Bemis</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                          Adjust δ18O_sw (VSMOW) for ice-volume or lake water; propagates analytical + calibration RMSE.
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 font-semibold">Mg/Ca &amp; Biomarkers</td>
                        <td className="px-3 py-2 font-mono text-[11px]">Mg/Ca = B·exp(A·T); UK&apos;37; TEX86^H</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                          Anand et al. (2003), Müller et al. (1998), Kim et al. (2010), plus Custom Linear Y = mX + c.
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 font-semibold">Pollen Biomization</td>
                        <td className="px-3 py-2 font-mono text-[11px]">Σ √(pct − 0.5%)</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                          Prentice et al. (1996) / Peyron et al. (1998) PFT → Biome affinity scores + Forest Index %.
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {chapter === 'plotting' && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    Ordination, Stratigraphic Diagrams &amp; Optional R Scripts
                  </h3>
                  <p className="text-slate-600 dark:text-slate-400">
                    Customize every label, open-source font, curve style, and zonal overlay before exporting crisp publication graphics.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-2">
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Checking Analogue Quality (MinDC) on Diagrams
                    </h4>
                    <p className="text-slate-600 dark:text-slate-400">
                      In <strong>Stratigraphic Plot → Columns &amp; Zones</strong>, enable <strong>Analogue Dissimilarity (MinDC)</strong> to plot downcore Squared Chord Distance alongside dashed 5th and 10th percentile close-analogue reference lines. Toggle any number of saved environmental, RSL, SST, or Forest Index curves simultaneously.
                    </p>
                  </div>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-2">
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Typography, Panning &amp; Reproducibility
                    </h4>
                    <p className="text-slate-600 dark:text-slate-400">
                      Select publication fonts (DM Sans, Inter, Source Serif 4, IBM Plex Sans, JetBrains Mono), double-click diagram titles/subtitles or rename taxon labels, and drag or scroll the high-contrast horizontal scrollbar on wide multi-proxy diagrams. Click <strong>R Script</strong> inside Reconstructions whenever you want matching <code>rioja</code>/<code>analogue</code>/<code>vegan</code> code for a manuscript supplement.
                    </p>
                  </div>
                </div>
              </>
            )}

            {chapter === 'practice' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Packaged Practice Datasets &amp; Excel Workbooks
                    </h3>
                    <p className="text-slate-600 dark:text-slate-400">
                      Load any multi-proxy dataset directly in PaleoStrat, or download its multi-sheet Excel (<code>.xlsx</code>) file to practice sheet selection and manual column mapping.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Filter by proxy or method..."
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  {filteredPractice.map((item) => {
                    const liveProj =
                      projects.find((p) => p.id === item.projectId) ?? item.create();
                    return (
                      <div
                        key={item.projectId}
                        className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 bg-slate-50/70 dark:bg-slate-950 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {item.title}
                            </h4>
                            <span className="font-mono text-[11px] text-sky-700 dark:text-sky-400">
                              {item.levelCount}
                            </span>
                          </div>
                          <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            {item.proxyFocus} · <span className="text-slate-500 dark:text-slate-400">{item.bestTools}</span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            {item.summary}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              exportPracticeWorkbookXLSX(liveProj, item.hasModernTrainingSet)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            Download .xlsx
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onLoadPracticeProject(item.projectId, 'transfer');
                              onClose();
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Open in Reconstructions
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onLoadPracticeProject(item.projectId, 'diagram');
                              onClose();
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 rounded-md hover:bg-sky-100 dark:hover:bg-sky-900/60 cursor-pointer"
                          >
                            <Compass className="w-3.5 h-3.5" />
                            View Plot
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
