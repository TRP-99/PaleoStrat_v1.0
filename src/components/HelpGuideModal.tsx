import React from 'react';
import { BookOpen, CheckCircle2, Compass, Info, Layers, X } from 'lucide-react';

interface HelpGuideModalProps {
  open: boolean;
  onClose: () => void;
  onOpenManual?: () => void;
}

const WORKFLOW_STEPS = [
  {
    step: '1',
    title: 'Data Matrix & Proxy Setup',
    desc: 'Enter or import CSV, TSV, XLSX, or ODS sheets (auto-detected or manually mapped columns). Keep missing cells as NA—never zero—so statistics and transfer functions distinguish absent taxa from unmeasured levels.',
  },
  {
    step: '2',
    title: 'Chronology & Age-Depth Modeling',
    desc: 'Add 14C, 210Pb, tephra, or OSL dates and mark sedimentary hiatuses. Calibrate radiocarbon ages with reservoir offset ΔR, then fit Bacon Piecewise, Bchron, OxCal P-Sequence, PCHIP, LOESS, or Spline models.',
  },
  {
    step: '3',
    title: 'Ordination, Zonation & Turnover',
    desc: 'Check DCA Axis 1 gradient length: ≥3 SD suits unimodal CA/WA-PLS; <3 SD or geochemistry suits PCA/PLS. Run CONISS + Broken-Stick, PERMANOVA, RoC, and Baselga Beta Turnover, then push zones to the diagram.',
  },
  {
    step: '4',
    title: 'Reconstructions & Sea Level',
    desc: 'Run WA-PLS, WA, PLS, or MAT transfer functions, convert foraminifera/diatom SWLI to Paleo-Marsh Elevation & Relative Sea Level (RSL) with HOLSEA error propagation, and inspect Past Environment guild shifts.',
  },
  {
    step: '5',
    title: 'Stratigraphic Plotting & Export',
    desc: 'Overlay multi-proxy cores, multiple environmental/RSL reconstructions, Analogue Dissimilarity (MinDC), diversity/sums, and hiatuses on depth or age axes, customize fonts, and export SVG, PNG, TIFF, or PDF.',
  },
];

const PROXY_GUIDE = [
  {
    proxy: 'Pollen & Spores',
    sumSetting: 'Terrestrial taxa In Sum; Aquatics/Spores excluded',
    plotStyle: 'Silhouette (5×/10× exaggeration for rare herbs)',
    scaleMode: 'Percentage (%) · Conc./Influx with exotic spike',
    statsNote: 'Use CONISS + DCA; WA-PLS for climate or moisture reconstructions.',
  },
  {
    proxy: 'Diatoms',
    sumSetting: 'All counted valves In Sum (target ≥100–300 valves)',
    plotStyle: 'Bar or Silhouette-Bar',
    scaleMode: 'Percentage (%)',
    statsNote: 'Ideal for pH, Total Phosphorus, or Salinity WA-PLS transfer functions.',
  },
  {
    proxy: 'Chironomids',
    sumSetting: 'All head capsules In Sum (target ≥50 capsules)',
    plotStyle: 'Silhouette or Bar',
    scaleMode: 'Percentage (%)',
    statsNote: 'Standard proxy for July air temperature (TJuly) via WA-PLS & MAT.',
  },
  {
    proxy: 'Foraminifera & Ostracods',
    sumSetting: 'Benthic/planktic counts In Sum (≥50–100 specimens)',
    plotStyle: 'Silhouette or Bar',
    scaleMode: 'Percentage (%) or Raw Count',
    statsNote: 'Supports sea-level, salinity, and bottom-water oxygenation reconstructions.',
  },
  {
    proxy: 'Testate Amoebae & Cladocera',
    sumSetting: 'All counted tests/remains In Sum (≥50–100)',
    plotStyle: 'Silhouette-Bar or Symbol',
    scaleMode: 'Percentage (%)',
    statsNote: 'Peatland water-table depth (WTD) & lake trophic transfer functions.',
  },
  {
    proxy: 'Macrofossils & Charcoal',
    sumSetting: 'Often excluded from pollen sum; plot raw counts or influx',
    plotStyle: 'Bar or Presence (●) for rare seeds/needles',
    scaleMode: 'Stored Values, Concentration (#/cm³), or Influx (#/cm²/yr)',
    statsNote: 'Presence (●) highlights sparse finds; Influx normalizes for sedimentation rate.',
  },
  {
    proxy: 'Stable Isotopes & XRF',
    sumSetting: 'Exclude from biological sum (In Sum = off)',
    plotStyle: 'Line or Symbol Points',
    scaleMode: 'Stored Values (signed δ18O, δ13C, log Ti/Ca preserved)',
    statsNote: 'PCA & CONISS automatically Z-score standardize signed geochemical curves.',
  },
];

export const HelpGuideModal: React.FC<HelpGuideModalProps> = ({ open, onClose, onOpenManual }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Quick-Start Guide &amp; Multi-Proxy Reference
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                PaleoStrat by T.R Pillay · Step-by-step workflow and recommended defaults for every palaeoecological &amp; geochemical proxy.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            aria-label="Close quick-start guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* 5-step workflow */}
          <section>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              Typical 5-Step Analysis Workflow
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              {WORKFLOW_STEPS.map((s) => (
                <div
                  key={s.step}
                  className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/70 dark:bg-slate-950 space-y-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-sky-600 text-white text-[11px] font-mono font-semibold flex items-center justify-center shrink-0">
                      {s.step}
                    </span>
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-tight">{s.title}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">{s.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* All paleo-proxies table */}
          <section>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              Recommended Settings by Paleo-Proxy
            </h3>
            <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-slate-100 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2 text-left">Proxy Type</th>
                    <th className="px-3 py-2 text-left">Sum Inclusion</th>
                    <th className="px-3 py-2 text-left">Plot Style</th>
                    <th className="px-3 py-2 text-left">Scale Mode</th>
                    <th className="px-3 py-2 text-left">Statistics &amp; Models</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {PROXY_GUIDE.map((row) => (
                    <tr key={row.proxy} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.proxy}</td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{row.sumSetting}</td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{row.plotStyle}</td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{row.scaleMode}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{row.statsNote}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Practical beginner tips & spreadsheet shortcuts */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3.5 bg-sky-50/40 dark:bg-sky-950/30 space-y-2 text-xs text-slate-700 dark:text-slate-300">
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                Spreadsheet Editing &amp; No-Code Tools
              </div>
              <p>
                Copy blocks directly from <strong>Excel / Google Sheets</strong> and paste (<kbd className="px-1 py-0.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded text-[10px] font-mono">Ctrl/Cmd+V</kbd>) into any cell to auto-fill rows &amp; columns. Move with <strong>Arrow keys</strong> or <strong>Enter</strong>, select rows for bulk <strong>NA ↔ 0</strong> or multiplication, and use the visual <strong>Ratio/Sum Builder</strong>, <strong>Pool/Merge Taxa</strong>, and <strong>Drop Rare Taxa</strong> controls without writing code.
              </p>
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3.5 bg-slate-50 dark:bg-slate-950 space-y-2 text-xs text-slate-700 dark:text-slate-300">
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                Combining Multiple Proxies on One Diagram
              </div>
              <p>
                Open <strong>Projects &amp; Reports</strong> to add another core or proxy table (e.g. an Isotope or XRF log alongside a Chironomid or Pollen core). Then in{' '}
                <strong>Stratigraphic Plot → Multi-Proxy Core Overlays</strong>, tick the secondary core to plot all curves aligned by depth or calibrated age.
              </p>
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3.5 bg-slate-50 dark:bg-slate-950 space-y-2 text-xs text-slate-700 dark:text-slate-300">
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                Benchmarks, Dark Mode &amp; Local Storage
              </div>
              <p>
                Explore <strong>Loch Maree (Pollen)</strong>, <strong>Nordic Lake (Diatom pH)</strong>,{' '}
                <strong>Schwarzsee (Chironomids + δ18O/XRF)</strong>,{' '}
                <strong>North Norfolk (Foraminifera Sea Level)</strong>, and{' '}
                <strong>Equatorial Atlantic (Marine δ18O / Mg/Ca / Biomarkers)</strong>. Toggle <strong>Dark / Light mode</strong> anytime from the top toolbar.
              </p>
            </div>
          </section>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Tip: Hover over any <strong className="text-sky-600 dark:text-sky-400">(?)</strong> badge in the workspace for scientific guidance and parameter explanations.</span>
          <div className="flex items-center gap-2">
            {onOpenManual && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenManual();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 rounded-md hover:bg-sky-100 dark:hover:bg-sky-900/60 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                Open Full PaleoStrat Manual &amp; Practice Datasets
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
