import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Calculator, CheckCircle2, Clock, Code2, Download, ImageDown, Info, Plus, Search, Scissors, Trash2 } from 'lucide-react';
import { AgeModelMethod, CoreDataset, CoreHiatus, ResearchProject } from '../types/paleo';
import { calibrate14C, computeAgeDepthModel, RadiocarbonCurve } from '../engines/paleoMath';
import { generateReproducibleRScript } from '../engines/rScriptGenerator';
import { downloadTextFile, exportSvgChart } from '../utils/fileParsers';
import { InfoTip } from './InfoTip';
import { RScriptModal } from './RScriptModal';

interface AgeDepthViewProps {
  project: ResearchProject;
  core: CoreDataset;
  onUpdateCore: (updatedCore: CoreDataset) => void;
  onLogAnalysis: (record: {
    module: 'Age-Depth';
    method: string;
    parameters: Record<string, string | number | boolean>;
    summaryMetrics: Record<string, string | number>;
    warnings: string[];
  }) => void;
}

const MODEL_OPTIONS: { id: AgeModelMethod; label: string; desc: string }[] = [
  { id: 'pchip', label: 'Monotone Spline (PCHIP)', desc: 'Smooth monotonic fit; prevents age reversals' },
  { id: 'bacon_piecewise', label: 'Bacon Piecewise Bayesian', desc: 'Autoregressive Gamma section accumulation MCMC ensemble' },
  { id: 'bchron_compound', label: 'Bchron Compound Poisson-Gamma', desc: 'Irregular hiatus/pulse monotonic Bayesian process' },
  { id: 'oxcal_psequence', label: 'OxCal P-Sequence (Poisson)', desc: 'Poisson deposition model controlled by rigidity k' },
  { id: 'bayesian_mc', label: 'Bayesian MC Ensemble', desc: '250 monotonic PCHIP draws + empirical 95% CI' },
  { id: 'smooth_spline', label: 'Penalized Smoothing Spline', desc: 'Clam-style penalized spline balancing fit & curvature' },
  { id: 'loess', label: 'Weighted LOESS Regression', desc: 'Locally weighted tricube regression over noisy dates' },
  { id: 'akima', label: 'Akima Local Cubic Spline', desc: 'Overshoot-resistant local cubic curve through anchors' },
  { id: 'linear', label: 'Linear Interpolation', desc: 'Point-to-point linear interpolation between anchors' },
  { id: 'spline', label: 'Natural Cubic Spline', desc: 'Smooth continuous cubic segments through anchors' },
  { id: 'wls_linear', label: 'Weighted Linear Regression (WLS)', desc: 'Clam inverse-variance straight-line basin trend' },
  { id: 'poly', label: 'Weighted Polynomial', desc: 'Error-weighted global polynomial regression (deg 1–4)' },
];

export const AgeDepthView: React.FC<AgeDepthViewProps> = ({
  project,
  core,
  onUpdateCore,
  onLogAnalysis,
}) => {
  const [method, setMethod] = useState<AgeModelMethod>('pchip');
  const [compareMethod, setCompareMethod] = useState<'none' | AgeModelMethod>('bayesian_mc');
  const [polyDegree, setPolyDegree] = useState(2);
  const [modelParam, setModelParam] = useState(0.6);
  const [appliedFlash, setAppliedFlash] = useState(false);
  const [rModalOpen, setRModalOpen] = useState(false);

  const [calc14C, setCalc14C] = useState(4250);
  const [calcErr, setCalcErr] = useState(40);
  const [calcRes, setCalcRes] = useState(0);
  const [calCurve, setCalCurve] = useState<RadiocarbonCurve>('intcal20');
  const calPreview = useMemo(
    () => calibrate14C(calc14C, calcErr, calcRes, calCurve),
    [calc14C, calcErr, calcRes, calCurve]
  );

  const [newHiatusDepth, setNewHiatusDepth] = useState<number>(120);
  const [newHiatusGap, setNewHiatusGap] = useState<string>('');
  const [newHiatusLabel, setNewHiatusLabel] = useState<string>('Unconformity');

  const ageSvgRef = useRef<SVGSVGElement | null>(null);

  const ageRScript = useMemo(
    () =>
      generateReproducibleRScript({
        project,
        core,
        mode: 'agedepth',
        ageMethod: method,
        calCurve,
      }),
    [project, core, method, calCurve]
  );
  const sedSvgRef = useRef<SVGSVGElement | null>(null);

  const initialMidDepth = useMemo(() => {
    if (core.samples.length === 0) return 100;
    const sorted = [...core.samples].sort((a, b) => a.depth - b.depth);
    return sorted[Math.floor(sorted.length / 2)].depth;
  }, [core.samples]);
  const [lookupDepth, setLookupDepth] = useState<number>(initialMidDepth);

  const hiatuses = core.hiatuses ?? [];

  const model = useMemo(
    () => computeAgeDepthModel(core.dates, core.samples, method, polyDegree, modelParam, hiatuses),
    [core.dates, core.samples, method, polyDegree, modelParam, hiatuses]
  );

  const refModel = useMemo(
    () =>
      compareMethod !== 'none' && compareMethod !== method
        ? computeAgeDepthModel(core.dates, core.samples, compareMethod, 2, 0.6, hiatuses)
        : null,
    [core.dates, core.samples, compareMethod, method, hiatuses]
  );

  const addHiatus = () => {
    if (!Number.isFinite(newHiatusDepth)) return;
    const gapNum = Number(newHiatusGap);
    const entry: CoreHiatus = {
      id: `hiatus_${Date.now()}`,
      depth: Number(newHiatusDepth),
      gapYears: newHiatusGap.trim() !== '' && Number.isFinite(gapNum) && gapNum > 0 ? gapNum : undefined,
      label: newHiatusLabel.trim() || `Hiatus ${hiatuses.length + 1}`,
    };
    const next = [...hiatuses, entry].sort((a, b) => a.depth - b.depth);
    onUpdateCore({ ...core, hiatuses: next });
    setNewHiatusGap('');
  };

  const removeHiatus = (id: string) => {
    onUpdateCore({ ...core, hiatuses: hiatuses.filter((h) => h.id !== id) });
  };

  const lookupResult = useMemo(() => {
    const curve = model.curve;
    if (curve.length === 0 || Number.isNaN(lookupDepth)) return null;
    if (lookupDepth <= curve[0].depth) {
      return {
        age: Math.round(curve[0].age),
        lower95: Math.round(curve[0].lower95),
        upper95: Math.round(curve[0].upper95),
        sedRate: curve[0].sedRate,
      };
    }
    const last = curve[curve.length - 1];
    if (lookupDepth >= last.depth) {
      return {
        age: Math.round(last.age),
        lower95: Math.round(last.lower95),
        upper95: Math.round(last.upper95),
        sedRate: last.sedRate,
      };
    }
    for (let i = 0; i < curve.length - 1; i++) {
      const a = curve[i];
      const b = curve[i + 1];
      if (lookupDepth >= a.depth && lookupDepth <= b.depth) {
        const t = (lookupDepth - a.depth) / Math.max(1e-9, b.depth - a.depth);
        return {
          age: Math.round(a.age + t * (b.age - a.age)),
          lower95: Math.round(a.lower95 + t * (b.lower95 - a.lower95)),
          upper95: Math.round(a.upper95 + t * (b.upper95 - a.upper95)),
          sedRate: a.sedRate + t * (b.sedRate - a.sedRate),
        };
      }
    }
    return null;
  }, [model.curve, lookupDepth]);

  const activeModelLabel = MODEL_OPTIONS.find((m) => m.id === method)?.label ?? method;
  const compareModelLabel =
    compareMethod === 'none'
      ? ''
      : MODEL_OPTIONS.find((m) => m.id === compareMethod)?.label ?? compareMethod;

  const applyAgesToSamples = () => {
    const map = new Map(model.samplePredictions.map((p) => [p.sampleId, p.age]));
    onUpdateCore({
      ...core,
      samples: core.samples.map((s) => ({
        ...s,
        age: map.get(s.id) ?? s.age,
      })),
    });
    onLogAnalysis({
      module: 'Age-Depth',
      method: activeModelLabel,
      parameters: {
        polyDegree,
        modelParam: Number(modelParam.toFixed(2)),
        activeDates: core.dates.filter((d) => d.active).length,
      },
      summaryMetrics: { r2: Number(model.r2.toFixed(4)), rmseYr: Math.round(model.rmse) },
      warnings: model.warnings,
    });
    setAppliedFlash(true);
    setTimeout(() => setAppliedFlash(false), 2400);
  };

  const exportAgeTableCSV = () => {
    const header = 'Depth_cm,Modeled_Age_calBP,Lower95_calBP,Upper95_calBP,Sed_Rate_cm_yr,Dep_Time_yr_cm';
    const rows = [...model.samplePredictions]
      .sort((a, b) => a.depth - b.depth)
      .map(
        (p) =>
          `${p.depth},${p.age},${p.lower95},${p.upper95},${p.sedRate.toFixed(4)},${p.depTime.toFixed(2)}`
      );
    downloadTextFile(
      `${core.coreCode || 'core'}_${method}_age_model.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
  };

  const W = 760;
  const H = 400;
  const PAD = { top: 24, right: 28, bottom: 48, left: 68 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const activeDates = core.dates.filter((d) => d.active);
  const allDepths = [
    ...model.curve.map((c) => c.depth),
    ...activeDates.map((d) => d.depth),
    ...core.samples.map((s) => s.depth),
  ];
  const minD = allDepths.length ? Math.min(...allDepths) : 0;
  const maxD = allDepths.length ? Math.max(...allDepths) : 500;

  const allAges = [
    ...model.curve.map((c) => c.upper95),
    ...model.curve.map((c) => c.lower95),
    ...activeDates.map((d) => d.calMax),
    ...activeDates.map((d) => d.calMin),
  ];
  const minA = allAges.length ? Math.min(...allAges) : 0;
  const maxA = allAges.length ? Math.max(...allAges) : 10000;

  const xPx = (depth: number) => PAD.left + ((depth - minD) / Math.max(1, maxD - minD)) * plotW;
  const yPx = (age: number) => PAD.top + plotH - ((age - minA) / Math.max(1, maxA - minA)) * plotH;

  const curveSegments = useMemo(() => {
    const groups = new Map<number, typeof model.curve>();
    for (const pt of model.curve) {
      const seg = pt.segment ?? 0;
      if (!groups.has(seg)) groups.set(seg, []);
      groups.get(seg)!.push(pt);
    }
    return Array.from(groups.values());
  }, [model.curve]);

  const refSegments = useMemo(() => {
    if (!refModel) return [];
    const groups = new Map<number, typeof refModel.curve>();
    for (const pt of refModel.curve) {
      const seg = pt.segment ?? 0;
      if (!groups.has(seg)) groups.set(seg, []);
      groups.get(seg)!.push(pt);
    }
    return Array.from(groups.values());
  }, [refModel]);

  const H2 = 170;
  const plotH2 = H2 - 20 - 38;
  const maxSed = Math.max(0.05, ...model.curve.map((c) => c.sedRate));
  const ySedPx = (sr: number) => 20 + plotH2 - (sr / (maxSed * 1.15)) * plotH2;

  const meanSed =
    model.samplePredictions.length > 0
      ? model.samplePredictions.reduce((a, b) => a + b.sedRate, 0) / model.samplePredictions.length
      : 0;

  const maxModelDiff = useMemo(() => {
    if (!refModel) return null;
    const refMap = new Map(refModel.samplePredictions.map((p) => [p.sampleId, p.age]));
    let maxDiff = 0;
    for (const p of model.samplePredictions) {
      const diff = Math.abs(p.age - (refMap.get(p.sampleId) ?? p.age));
      if (diff > maxDiff) maxDiff = diff;
    }
    return maxDiff;
  }, [model, refModel]);

  return (
    <div className="flex flex-col lg:flex-row gap-4 h-full">
      <aside className="w-full lg:w-[320px] shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-5">
        <div>
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <span>Age-Depth Model Algorithm</span>
            <InfoTip
              title="Choosing an Age Model"
              text="PCHIP and Bayesian MC enforce monotonically increasing age with depth (no reversals). Smoothing Spline and LOESS are best when 14C dates have scatter."
            />
          </h3>
          <div className="space-y-1.5 text-xs">
            {MODEL_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMethod(opt.id)}
                className={`w-full text-left p-2 rounded border transition-colors cursor-pointer ${
                  method === opt.id
                    ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500 text-sky-950 dark:text-sky-100'
                    : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="font-semibold">{opt.label}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</div>
              </button>
            ))}

            {method === 'poly' && (
              <div className="pt-2">
                <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                  Polynomial Degree ({polyDegree})
                </label>
                <input
                  type="range"
                  min={1}
                  max={4}
                  value={polyDegree}
                  onChange={(e) => setPolyDegree(Number(e.target.value))}
                  className="w-full accent-sky-600"
                />
              </div>
            )}

            {(method === 'loess' ||
              method === 'smooth_spline' ||
              method === 'bacon_piecewise' ||
              method === 'bchron_compound' ||
              method === 'oxcal_psequence') && (
              <div className="pt-2">
                <label className="flex items-center justify-between text-slate-700 dark:text-slate-300 font-medium mb-1">
                  <span>
                    {method === 'loess'
                      ? 'LOESS Span'
                      : method === 'smooth_spline'
                      ? 'Smoothing Penalty'
                      : method === 'bacon_piecewise'
                      ? 'Section Memory (ω)'
                      : method === 'bchron_compound'
                      ? 'Event Volatility'
                      : 'Poisson Rigidity (k)'}
                  </span>
                  <span className="font-mono text-[11px] text-sky-700 dark:text-sky-400">
                    {method === 'oxcal_psequence'
                      ? `${(0.08 * Math.pow(10, 2.0 * Math.max(0.15, Math.min(0.95, modelParam)))).toFixed(2)} cm⁻¹`
                      : modelParam.toFixed(2)}
                  </span>
                </label>
                <input
                  type="range"
                  min={0.2}
                  max={0.95}
                  step={0.05}
                  value={modelParam}
                  onChange={(e) => setModelParam(Number(e.target.value))}
                  className="w-full accent-sky-600"
                />
              </div>
            )}

            <div className="pt-2">
              <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium mb-1">
                <span>Compare With Model</span>
                <InfoTip
                  title="Model Sensitivity Overlay"
                  text="Overlays a second age-depth model as a dashed grey line and reports the maximum age discrepancy (yr) across all levels."
                />
              </label>
              <select
                value={compareMethod}
                onChange={(e) => setCompareMethod(e.target.value as 'none' | AgeModelMethod)}
                className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                <option value="none">No Comparison Overlay</option>
                {MODEL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={applyAgesToSamples}
          disabled={activeDates.length < 2}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-40 transition-colors cursor-pointer"
        >
          {appliedFlash ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Ages Applied &amp; Logged
            </>
          ) : (
            <>
              <Clock className="w-4 h-4" />
              Apply Age Model to Core
            </>
          )}
        </button>

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* Quick Arbitrary Depth-to-Age Lookup */}
        <div className="space-y-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
            <Search className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span>Target Depth Age Lookup</span>
            <InfoTip
              title="Point Age Interpolator"
              text="Enter any arbitrary depth (e.g. a tephra horizon or hiatus) to read its modeled cal yr BP age, 95% confidence interval, and sedimentation rate without modifying your sample table."
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              step="0.5"
              value={lookupDepth}
              onChange={(e) => setLookupDepth(Number(e.target.value))}
              className="w-28 px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
            />
            <span className="text-slate-500 dark:text-slate-400">cm depth</span>
          </div>
          {lookupResult && (
            <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded font-mono tabular-nums space-y-0.5">
              <div className="text-sm font-semibold text-sky-700 dark:text-sky-400">
                {lookupResult.age} cal yr BP
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                95% CI: {lookupResult.lower95} – {lookupResult.upper95} BP
              </div>
              <div className="text-[11px] text-teal-700 dark:text-teal-400">
                Sed. Rate: {(lookupResult.sedRate * 10).toFixed(2)} mm/yr ({(1 / Math.max(1e-4, lookupResult.sedRate)).toFixed(1)} yr/cm)
              </div>
            </div>
          )}
        </div>

        <hr className="border-slate-200 dark:border-slate-800" />

        {/* Stratigraphic Hiatus Horizons */}
        <div className="space-y-2.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
            <Scissors className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            <span>Sedimentary Hiatuses</span>
            <InfoTip
              title="Age-Depth Discontinuities (Hiatus)"
              text="Splits the core at unconformities or erosional horizons so age-depth segments above and below are modeled independently instead of forcing a continuous slope across a missing time gap."
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">Depth (cm)</label>
              <input
                type="number"
                step="0.5"
                value={newHiatusDepth}
                onChange={(e) => setNewHiatusDepth(Number(e.target.value))}
                className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">Fallback Gap (yr)</label>
              <input
                type="number"
                min={0}
                placeholder="Auto"
                value={newHiatusGap}
                onChange={(e) => setNewHiatusGap(e.target.value)}
                className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newHiatusLabel}
              onChange={(e) => setNewHiatusLabel(e.target.value)}
              placeholder="Hiatus label (e.g. Erosional gap)"
              className="flex-1 min-w-0 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={addHiatus}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-rose-600 text-white rounded hover:bg-rose-700 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
          {hiatuses.length > 0 && (
            <div className="space-y-1">
              {hiatuses.map((h) => {
                const jump = model.hiatusJumps?.find((j) => Math.abs(j.depth - h.depth) < 0.1);
                return (
                  <div
                    key={h.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-rose-900 dark:text-rose-200 truncate">
                        {h.depth} cm · {h.label}
                      </div>
                      <div className="text-[10px] font-mono text-rose-700 dark:text-rose-300">
                        {jump
                          ? `${jump.topAge} → ${jump.bottomAge} BP (Δ ${jump.gapYears} yr)`
                          : h.gapYears
                          ? `Fallback gap: ${h.gapYears} yr`
                          : 'Segmented boundary'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeHiatus(h.id)}
                      className="p-1 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded cursor-pointer"
                      title="Remove hiatus"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <hr className="border-slate-200 dark:border-slate-800" />

        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
            <Calculator className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span>14C Calibrator (Curve &amp; Reservoir)</span>
            <InfoTip
              title="Radiocarbon Calibration"
              text="Converts conventional 14C yr BP using IntCal20 (Northern Hemisphere), SHCal20 (Southern Hemisphere), or Marine20 (surface ocean + ΔR reservoir correction)."
            />
          </div>
          <div className="text-xs">
            <label className="block text-slate-500 dark:text-slate-400 mb-1">Calibration Curve</label>
            <select
              value={calCurve}
              onChange={(e) => setCalCurve(e.target.value as RadiocarbonCurve)}
              className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="intcal20">IntCal20 (Northern Hemisphere Terrestrial)</option>
              <option value="shcal20">SHCal20 (Southern Hemisphere Terrestrial)</option>
              <option value="marine20">Marine20 (Marine Carbonate + Regional ΔR)</option>
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">14C BP</label>
              <input
                type="number"
                value={calc14C}
                onChange={(e) => setCalc14C(Number(e.target.value))}
                className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">±1σ</label>
              <input
                type="number"
                value={calcErr}
                onChange={(e) => setCalcErr(Number(e.target.value))}
                className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">Reservoir ΔR</label>
              <input
                type="number"
                value={calcRes}
                onChange={(e) => setCalcRes(Number(e.target.value))}
                className="w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
              />
            </div>
          </div>
          <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-xs font-mono tabular-nums">
            <div className="text-slate-500 dark:text-slate-400 font-sans text-[11px]">
              {calCurve === 'intcal20' ? 'IntCal20' : calCurve === 'shcal20' ? 'SHCal20' : 'Marine20'} Approx. Median
            </div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{calPreview.calAge} cal yr BP</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
              95.4% range: {calPreview.calMin} – {calPreview.calMax} BP
            </div>
          </div>
        </div>

        <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
          <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
            <Info className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            Model Selection Guide
          </div>
          <p>
            Use <strong>Bacon Piecewise</strong>, <strong>Bchron</strong>, <strong>OxCal P-Sequence</strong>, or <strong>PCHIP</strong> when strict monotonic age-depth order is required. Use <strong>Smoothing Spline</strong>, <strong>LOESS</strong>, or <strong>WLS Linear</strong> for noisy dates; use <strong>Akima</strong> to suppress cubic ringing across sharp shifts.
          </p>
        </div>
      </aside>

      <div className="flex-1 flex flex-col gap-4 min-w-0">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <span>Active Control Dates</span>
              <InfoTip text="Number of enabled radiocarbon, 210Pb, tephra, or OSL anchors currently included in the age-depth curve." />
            </div>
            <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {activeDates.length}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <span>Model Goodness (R²)</span>
              <InfoTip text="Proportion of calibrated anchor age variance captured by the selected age-depth model (1.00 = exact fit through all tie-points)." />
            </div>
            <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {model.r2.toFixed(4)}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <span>Anchor Fit RMSE</span>
              <InfoTip text="Root Mean Square Error (in years) between modeled ages and calibrated median ages at the dating anchor depths." />
            </div>
            <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {Math.round(model.rmse)} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">yr</span>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <span>{maxModelDiff !== null ? `Max Δ vs ${compareModelLabel}` : 'Mean Sed. Rate'}</span>
              <InfoTip text="Shows either the maximum age difference vs. the comparison model, or average sedimentation rate (mm/yr) used for influx/PAR calculations." />
            </div>
            <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {maxModelDiff !== null ? (
                <>
                  {maxModelDiff} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">yr</span>
                </>
              ) : (
                <>
                  {(meanSed * 10).toFixed(2)}{' '}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">mm/yr</span>
                </>
              )}
            </div>
          </div>
        </div>

        {model.warnings.length > 0 && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg p-3 text-xs text-amber-950 dark:text-amber-200 space-y-1">
            {model.warnings.map((w, i) => (
              <div key={i} className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Age-Depth Calibration Curve ({activeModelLabel})
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Shaded band = 95% chronological envelope · Dashed = comparison model · Rose line = hiatus break
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {activeDates.length >= 2 && (
                <>
                  <button
                    type="button"
                    onClick={() => exportSvgChart(ageSvgRef.current, `${core.coreCode || 'core'}_age_depth`, 'svg')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> SVG
                  </button>
                  <button
                    type="button"
                    onClick={() => exportSvgChart(ageSvgRef.current, `${core.coreCode || 'core'}_age_depth`, 'png')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <ImageDown className="w-3 h-3" /> PNG
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setRModalOpen(true)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                title="View reproducible rbacon / Bchron / rintcal R script"
              >
                <Code2 className="w-3 h-3 text-sky-600 dark:text-sky-400" /> R Script
              </button>
            </div>
          </div>

          {activeDates.length < 2 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Add at least 2 active chronological dates in Data Matrix → Dates &amp; Lithology.
            </div>
          ) : (
            <>
              <svg ref={ageSvgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto max-h-[380px]">
                <rect
                  x={PAD.left}
                  y={PAD.top}
                  width={plotW}
                  height={plotH}
                  className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                />
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const dVal = minD + t * (maxD - minD);
                  const aVal = minA + t * (maxA - minA);
                  const gx = xPx(dVal);
                  const gy = yPx(aVal);
                  return (
                    <g key={t}>
                      <line x1={gx} y1={PAD.top} x2={gx} y2={PAD.top + plotH} className="stroke-slate-200 dark:stroke-slate-800" strokeWidth="0.8" />
                      <text x={gx} y={H - 22} textAnchor="middle" fontFamily="JetBrains Mono" fontSize="10" className="fill-slate-600 dark:fill-slate-400">
                        {Math.round(dVal)}
                      </text>
                      <line x1={PAD.left} y1={gy} x2={PAD.left + plotW} y2={gy} className="stroke-slate-200 dark:stroke-slate-800" strokeWidth="0.8" />
                      <text x={PAD.left - 8} y={gy + 3.5} textAnchor="end" fontFamily="JetBrains Mono" fontSize="10" className="fill-slate-600 dark:fill-slate-400">
                        {Math.round(aVal)}
                      </text>
                    </g>
                  );
                })}

                <text x={PAD.left + plotW / 2} y={H - 5} textAnchor="middle" fontSize="11" fontWeight="600" className="fill-slate-700 dark:fill-slate-200">
                  Core Depth (cm)
                </text>
                <text
                  x={16}
                  y={PAD.top + plotH / 2}
                  transform={`rotate(-90, 16, ${PAD.top + plotH / 2})`}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="600"
                  className="fill-slate-700 dark:fill-slate-200"
                >
                  Calibrated Age (cal yr BP)
                </text>

                {curveSegments.map((segPts, sIdx) => {
                  const poly =
                    segPts.map((p) => `${xPx(p.depth).toFixed(1)},${yPx(p.upper95).toFixed(1)}`).join(' ') +
                    ' ' +
                    [...segPts]
                      .reverse()
                      .map((p) => `${xPx(p.depth).toFixed(1)},${yPx(p.lower95).toFixed(1)}`)
                      .join(' ');
                  const linePts = segPts.map((p) => `${xPx(p.depth).toFixed(1)},${yPx(p.age).toFixed(1)}`).join(' ');
                  return (
                    <g key={sIdx}>
                      <polygon points={poly} fill="#0284c7" fillOpacity="0.16" />
                      <polyline fill="none" stroke="#0284c7" strokeWidth="2.2" points={linePts} />
                    </g>
                  );
                })}

                {refSegments.map((segPts, sIdx) => (
                  <polyline
                    key={`ref_${sIdx}`}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="1.5"
                    strokeDasharray="5 4"
                    points={segPts.map((p) => `${xPx(p.depth).toFixed(1)},${yPx(p.age).toFixed(1)}`).join(' ')}
                  />
                ))}

                {/* Hiatus horizon vertical markers + jump brackets */}
                {(model.hiatusJumps ?? []).map((jump, jIdx) => {
                  const hx = xPx(jump.depth);
                  const yTop = yPx(jump.topAge);
                  const yBot = yPx(jump.bottomAge);
                  const midY = 0.5 * (yTop + yBot);
                  return (
                    <g key={`h_${jIdx}`}>
                      <line
                        x1={hx}
                        y1={PAD.top}
                        x2={hx}
                        y2={PAD.top + plotH}
                        stroke="#e11d48"
                        strokeWidth="1.6"
                        strokeDasharray="4 3"
                      />
                      <line x1={hx} y1={yTop} x2={hx} y2={yBot} stroke="#e11d48" strokeWidth="3" />
                      <circle cx={hx} cy={yTop} r={3.5} fill="#ffffff" stroke="#e11d48" strokeWidth="1.8" />
                      <circle cx={hx} cy={yBot} r={3.5} fill="#e11d48" stroke="#ffffff" strokeWidth="1.4" />
                      <text
                        x={hx + 5}
                        y={PAD.top + 13}
                        fontFamily="JetBrains Mono"
                        fontSize="9"
                        fontWeight="700"
                        fill="#e11d48"
                      >
                        HIATUS ({jump.depth} cm)
                      </text>
                      <text
                        x={hx + 6}
                        y={midY + 3}
                        fontFamily="JetBrains Mono"
                        fontSize="9"
                        fontWeight="600"
                        fill="#be123c"
                      >
                        Δ {jump.gapYears} yr
                      </text>
                    </g>
                  );
                })}

                {model.samplePredictions.map((sp) => (
                  <circle key={sp.sampleId} cx={xPx(sp.depth)} cy={yPx(sp.age)} r={2.5} className="fill-slate-900 dark:fill-slate-200" opacity={0.65} />
                ))}

                {activeDates.map((d) => (
                  <g key={d.id}>
                    <line x1={xPx(d.depth)} y1={yPx(d.calMin)} x2={xPx(d.depth)} y2={yPx(d.calMax)} stroke="#0284c7" strokeWidth="2.2" />
                    <line x1={xPx(d.depth) - 4} y1={yPx(d.calMin)} x2={xPx(d.depth) + 4} y2={yPx(d.calMin)} stroke="#0284c7" strokeWidth="1.5" />
                    <line x1={xPx(d.depth) - 4} y1={yPx(d.calMax)} x2={xPx(d.depth) + 4} y2={yPx(d.calMax)} stroke="#0284c7" strokeWidth="1.5" />
                    <circle cx={xPx(d.depth)} cy={yPx(d.calAge)} r={4} className="fill-white dark:fill-slate-950" stroke="#0284c7" strokeWidth="2" />
                    <text x={xPx(d.depth) + 7} y={yPx(d.calAge) - 5} fontFamily="JetBrains Mono" fontSize="9" className="fill-slate-900 dark:fill-slate-100">
                      {d.labId}
                    </text>
                  </g>
                ))}
              </svg>

              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between mb-1">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Sediment Accumulation Rate (cm / yr)
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => exportSvgChart(sedSvgRef.current, `${core.coreCode || 'core'}_sed_rate`, 'svg')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      SVG
                    </button>
                    <button
                      type="button"
                      onClick={() => exportSvgChart(sedSvgRef.current, `${core.coreCode || 'core'}_sed_rate`, 'png')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      PNG
                    </button>
                  </div>
                </div>
                <svg ref={sedSvgRef} viewBox={`0 0 ${W} ${H2}`} className="w-full h-auto max-h-[160px]">
                  <rect
                    x={PAD.left}
                    y={20}
                    width={plotW}
                    height={plotH2}
                    className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                  />
                  {curveSegments.map((segPts, sIdx) => (
                    <polyline
                      key={`sed_${sIdx}`}
                      fill="none"
                      stroke="#0d9488"
                      strokeWidth="2"
                      points={segPts.map((c) => `${xPx(c.depth).toFixed(1)},${ySedPx(c.sedRate).toFixed(1)}`).join(' ')}
                    />
                  ))}
                  {(model.hiatusJumps ?? []).map((jump, jIdx) => (
                    <line
                      key={`hsed_${jIdx}`}
                      x1={xPx(jump.depth)}
                      y1={20}
                      x2={xPx(jump.depth)}
                      y2={20 + plotH2}
                      stroke="#e11d48"
                      strokeWidth="1.4"
                      strokeDasharray="4 3"
                    />
                  ))}
                  {[0, 0.5, 1].map((t) => {
                    const val = t * maxSed;
                    const yy = ySedPx(val);
                    return (
                      <g key={t}>
                        <line x1={PAD.left} y1={yy} x2={PAD.left + plotW} y2={yy} className="stroke-slate-200 dark:stroke-slate-800" strokeWidth="0.7" />
                        <text x={PAD.left - 8} y={yy + 3} textAnchor="end" fontFamily="JetBrains Mono" fontSize="9.5" className="fill-slate-600 dark:fill-slate-400">
                          {val.toFixed(3)}
                        </text>
                      </g>
                    );
                  })}
                  <text x={PAD.left + plotW / 2} y={H2 - 6} textAnchor="middle" fontSize="10.5" className="fill-slate-600 dark:fill-slate-400">
                    Depth (cm)
                  </text>
                </svg>
              </div>
            </>
          )}
        </div>

        {/* Sample Age Predictions & Confidence Bounds Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Interpolated Sample Ages &amp; Deposition Rates
            </h3>
            <button
              type="button"
              onClick={exportAgeTableCSV}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Ages CSV
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded">
            <table className="w-full text-xs font-mono tabular-nums border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-700 dark:text-slate-300 sticky top-0">
                <tr>
                  <th className="px-3 py-2 text-right">Depth (cm)</th>
                  <th className="px-3 py-2 text-right">Modeled Age (BP)</th>
                  <th className="px-3 py-2 text-right">95% Min</th>
                  <th className="px-3 py-2 text-right">95% Max</th>
                  <th className="px-3 py-2 text-right">Sed. Rate (cm/yr)</th>
                  <th className="px-3 py-2 text-right">Dep. Time (yr/cm)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {[...model.samplePredictions]
                  .sort((a, b) => a.depth - b.depth)
                  .map((p) => (
                    <tr key={p.sampleId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-3 py-1.5 text-right font-semibold text-slate-900 dark:text-slate-100">{p.depth}</td>
                      <td className="px-3 py-1.5 text-right text-sky-700 dark:text-sky-400 font-semibold">{p.age}</td>
                      <td className="px-3 py-1.5 text-right text-slate-500 dark:text-slate-400">{p.lower95}</td>
                      <td className="px-3 py-1.5 text-right text-slate-500 dark:text-slate-400">{p.upper95}</td>
                      <td className="px-3 py-1.5 text-right text-teal-700 dark:text-teal-400">{p.sedRate.toFixed(4)}</td>
                      <td className="px-3 py-1.5 text-right text-slate-600 dark:text-slate-300">{p.depTime.toFixed(1)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <RScriptModal
        open={rModalOpen}
        onClose={() => setRModalOpen(false)}
        title="Reproducible Age-Depth R Script"
        subtitle="Optional CRAN workflow (rbacon, Bchron, rintcal) matching your calibration curve & hiatus horizons."
        filename={`${core.coreCode || 'core'}_age_depth.R`}
        code={ageRScript}
      />
    </div>
  );
};
