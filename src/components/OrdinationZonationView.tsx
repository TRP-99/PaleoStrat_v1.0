import React, { useMemo, useState } from 'react';
import { CheckCircle2, Code2, Download, GitBranch, Info } from 'lucide-react';
import {
  CoreDataset,
  OrdinationMethod,
  OrdinationTransform,
  ScaleMode,
} from '../types/paleo';
import {
  computeBinnedRateOfChange,
  computeCorrelationMatrix,
  computeDiversityAndRoC,
  computeTrendAndChangePoints,
} from '../engines/paleoMath';
import {
  computeTemporalBetaDiversity,
  runCONISS,
  runOrdination,
  runZoneHypothesisAndIndVal,
} from '../engines/ordinationZonation';
import { generateReproducibleRScript } from '../engines/rScriptGenerator';
import { downloadTextFile } from '../utils/fileParsers';
import { InfoTip } from './InfoTip';
import { RScriptModal } from './RScriptModal';

interface OrdinationZonationViewProps {
  core: CoreDataset;
  onUpdateCore: (updatedCore: CoreDataset) => void;
  onLogAnalysis: (record: {
    module: 'Ordination' | 'Zonation';
    method: string;
    parameters: Record<string, string | number | boolean>;
    summaryMetrics: Record<string, string | number>;
    warnings: string[];
  }) => void;
}

type AnalysisPanel =
  | 'ordination'
  | 'coniss'
  | 'zonestats'
  | 'diversity'
  | 'beta'
  | 'trends'
  | 'correlation';

export const OrdinationZonationView: React.FC<OrdinationZonationViewProps> = ({
  core,
  onUpdateCore,
  onLogAnalysis,
}) => {
  const [panel, setPanel] = useState<AnalysisPanel>('ordination');
  const [ordMethod, setOrdMethod] = useState<OrdinationMethod>('PCA');
  const [ordTransform, setOrdTransform] = useState<OrdinationTransform>('hellinger');
  const [zonationMethod, setZonationMethod] = useState<'CONISS' | 'CONIIC'>('CONISS');
  const [numZones, setNumZones] = useState<number>(Math.max(2, core.zones.length + 1));
  const [rareTarget, setRareTarget] = useState<number>(150);
  const [binWidthYr, setBinWidthYr] = useState<number>(250);
  const [betaMode, setBetaMode] = useState<'sequential' | 'cumulative'>('sequential');
  const [trendScale, setTrendScale] = useState<ScaleMode>('percentage');
  const [corrMethod, setCorrMethod] = useState<'pearson' | 'spearman'>('pearson');
  const [appliedZonesFlash, setAppliedZonesFlash] = useState(false);
  const [rModalOpen, setRModalOpen] = useState(false);

  const ordRScript = useMemo(
    () =>
      generateReproducibleRScript({
        core,
        mode: 'ordination',
        ordMethod,
        ordTransform,
        zonationMethod,
        numZones,
      }),
    [core, ordMethod, ordTransform, zonationMethod, numZones]
  );

  const ordination = useMemo(
    () => runOrdination(core.samples, core.taxa, ordMethod, ordTransform),
    [core.samples, core.taxa, ordMethod, ordTransform]
  );

  const coniss = useMemo(
    () => runCONISS(core.samples, core.taxa, numZones, zonationMethod),
    [core.samples, core.taxa, numZones, zonationMethod]
  );

  const zoneStats = useMemo(
    () => runZoneHypothesisAndIndVal(core.samples, core.taxa, core.zones, 199),
    [core.samples, core.taxa, core.zones]
  );

  const diversityRows = useMemo(
    () => computeDiversityAndRoC(core.samples, core.taxa, rareTarget),
    [core.samples, core.taxa, rareTarget]
  );

  const binnedRoC = useMemo(
    () => computeBinnedRateOfChange(core.samples, core.taxa, binWidthYr),
    [core.samples, core.taxa, binWidthYr]
  );

  const betaRows = useMemo(
    () => computeTemporalBetaDiversity(core.samples, core.taxa),
    [core.samples, core.taxa]
  );

  const trendRows = useMemo(
    () => computeTrendAndChangePoints(core.samples, core.taxa, trendScale),
    [core.samples, core.taxa, trendScale]
  );

  const correlation = useMemo(
    () => computeCorrelationMatrix(core.samples, core.taxa, corrMethod),
    [core.samples, core.taxa, corrMethod]
  );

  const applyZones = () => {
    onUpdateCore({
      ...core,
      zones: coniss.suggestedBoundaries.map((b, i) => ({
        id: `coniss_z_${i}_${Date.now()}`,
        depth: b.depth,
        label: b.label,
        source: zonationMethod === 'CONISS' ? 'coniss' : 'coniic',
      })),
    });
    onLogAnalysis({
      module: 'Zonation',
      method: zonationMethod,
      parameters: { numZones },
      summaryMetrics: {
        totalSumSquares: Number(coniss.totalSumSquares.toFixed(3)),
        zonesApplied: coniss.suggestedBoundaries.length + 1,
      },
      warnings: [],
    });
    setAppliedZonesFlash(true);
    setTimeout(() => setAppliedZonesFlash(false), 2200);
  };

  const exportActivePanelCSV = () => {
    const prefix = core.coreCode || 'core';
    if (panel === 'ordination') {
      const sampleHeader = 'Type,ID_or_Taxon,Depth_cm,Age_calBP,Axis1,Axis2';
      const sRows = ordination.sampleScores.map(
        (s) => `Sample,${s.sampleId},${s.depth},${s.age ?? ''},${s.axis1.toFixed(5)},${s.axis2.toFixed(5)}`
      );
      const tRows = ordination.speciesLoadings.map(
        (sp) => `Taxon,"${sp.name.replace(/"/g, '""')}",,,${sp.axis1.toFixed(5)},${sp.axis2.toFixed(5)}`
      );
      downloadTextFile(`${prefix}_${ordMethod}_ordination.csv`, [sampleHeader, ...sRows, ...tRows].join('\n'), 'text/csv');
      return;
    }
    if (panel === 'coniss') {
      const header = 'Zones,Observed_Reduction_Pct,Broken_Stick_Pct,Significant';
      const rows = coniss.brokenStick.map(
        (r) => `${r.zones},${r.observedReductionPct.toFixed(3)},${r.brokenStickPct.toFixed(3)},${r.significant}`
      );
      const bHeader = '\nBoundary_Label,Depth_cm';
      const bRows = coniss.suggestedBoundaries.map((b) => `"${b.label}",${b.depth}`);
      downloadTextFile(`${prefix}_${zonationMethod}_broken_stick.csv`, [header, ...rows, bHeader, ...bRows].join('\n'), 'text/csv');
      return;
    }
    if (panel === 'zonestats' && zoneStats) {
      const meta = `PERMANOVA_F=${zoneStats.permanovaF.toFixed(3)},p=${zoneStats.permanovaP.toFixed(4)},R2=${zoneStats.permanovaR2.toFixed(4)},ANOSIM_R=${zoneStats.anosimR.toFixed(4)},p=${zoneStats.anosimP.toFixed(4)}`;
      const header = 'Taxon,Group,Peak_Zone,IndVal_Pct,Specificity_A,Fidelity_B,Perm_p,SIMPER_Pct';
      const rows = zoneStats.indicatorTaxa.map(
        (r) =>
          `"${r.name.replace(/"/g, '""')}","${r.group}","${r.bestZone}",${r.indVal.toFixed(2)},${r.specificity.toFixed(3)},${r.fidelity.toFixed(3)},${r.pValue.toFixed(3)},${r.simperPct.toFixed(2)}`
      );
      downloadTextFile(`${prefix}_permanova_indval_simper.csv`, [meta, header, ...rows].join('\n'), 'text/csv');
      return;
    }
    if (panel === 'diversity') {
      const header = `Depth_cm,Age_calBP,Sum,Richness_S,Chao1,Rarefaction_ET${rareTarget},Shannon_H,Hill_N1,Hill_N2,Simpson_1D,Berger_Parker_d,RoC_per_100yr`;
      const rows = diversityRows.map(
        (r) =>
          `${r.depth},${r.age ?? ''},${r.totalCount},${r.richness},${r.chao1.toFixed(2)},${r.rarefactionET.toFixed(3)},${r.shannonH.toFixed(4)},${r.hillN1.toFixed(3)},${r.hillN2.toFixed(3)},${r.simpson1D.toFixed(4)},${r.bergerParker.toFixed(4)},${r.rateOfChange !== null ? r.rateOfChange.toFixed(5) : ''}`
      );
      const rocSection =
        binnedRoC.length > 0
          ? [
              '',
              `Binned_RoC_${binWidthYr}yr_MidAge_BP,Bin_Start_BP,Bin_End_BP,Samples,RoC_per_100yr,Peak_Turnover`,
              ...binnedRoC.map(
                (b) => `${Math.round(b.binMidAge)},${Math.round(b.binStartAge)},${Math.round(b.binEndAge)},${b.sampleCount},${b.rocPer100Yr.toFixed(5)},${b.isPeak}`
              ),
            ]
          : [];
      downloadTextFile(`${prefix}_diversity_hill_roc.csv`, [header, ...rows, ...rocSection].join('\n'), 'text/csv');
      return;
    }
    if (panel === 'beta') {
      const header = 'Depth_cm,Age_calBP,Seq_Total_Jaccard,Seq_Replacement,Seq_Nestedness,Cum_Total_Jaccard,Cum_Replacement,Cum_Nestedness';
      const rows = betaRows.map(
        (b) =>
          `${b.depth},${b.age ?? ''},${b.seqTotal.toFixed(4)},${b.seqReplacement.toFixed(4)},${b.seqNestedness.toFixed(4)},${b.cumTotal.toFixed(4)},${b.cumReplacement.toFixed(4)},${b.cumNestedness.toFixed(4)}`
      );
      downloadTextFile(`${prefix}_temporal_beta_diversity.csv`, [header, ...rows].join('\n'), 'text/csv');
      return;
    }
    if (panel === 'trends') {
      const header = 'Taxon,Group,n,MK_S,MK_Z,MK_p,Sens_Slope_per100cm,Direction,Pettitt_Depth_cm,Pettitt_p';
      const rows = trendRows.map(
        (r) =>
          `"${r.name.replace(/"/g, '""')}","${r.group}",${r.n},${r.mannKendallS},${r.mannKendallZ.toFixed(3)},${r.mannKendallP.toFixed(4)},${r.sensSlope.toFixed(4)},${r.direction},${r.pettittDepth ?? ''},${r.pettittP.toFixed(4)}`
      );
      downloadTextFile(`${prefix}_trends_changepoints.csv`, [header, ...rows].join('\n'), 'text/csv');
      return;
    }
    if (panel === 'correlation') {
      const header = ['Taxon', ...correlation.labels.map((l) => `"${l.replace(/"/g, '""')}"`)].join(',');
      const rows = correlation.labels.map((lbl, i) =>
        [`"${lbl.replace(/"/g, '""')}"`, ...correlation.matrix[i].map((v) => v.toFixed(4))].join(',')
      );
      downloadTextFile(`${prefix}_${corrMethod}_correlation.csv`, [header, ...rows].join('\n'), 'text/csv');
    }
  };

  const BW = 640;
  const BH = 440;
  const BPAD = 48;
  const allX = [
    ...ordination.sampleScores.map((s) => s.axis1),
    ...ordination.speciesLoadings.slice(0, 10).map((s) => s.axis1),
  ];
  const allY = [
    ...ordination.sampleScores.map((s) => s.axis2),
    ...ordination.speciesLoadings.slice(0, 10).map((s) => s.axis2),
  ];
  const xMin = ordMethod === 'DCA' ? Math.min(0, ...allX) : -Math.max(0.2, ...allX.map(Math.abs)) * 1.18;
  const xMax = ordMethod === 'DCA' ? Math.max(1, ...allX) * 1.12 : Math.max(0.2, ...allX.map(Math.abs)) * 1.18;
  const yMin = ordMethod === 'DCA' ? Math.min(0, ...allY) : -Math.max(0.2, ...allY.map(Math.abs)) * 1.18;
  const yMax = ordMethod === 'DCA' ? Math.max(1, ...allY) * 1.12 : Math.max(0.2, ...allY.map(Math.abs)) * 1.18;
  const bx = (v: number) => BPAD + ((v - xMin) / Math.max(1e-6, xMax - xMin)) * (BW - 2 * BPAD);
  const by = (v: number) => BH - BPAD - ((v - yMin) / Math.max(1e-6, yMax - yMin)) * (BH - 2 * BPAD);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-md">
          {(
            [
              { id: 'ordination', label: 'Ordination' },
              { id: 'coniss', label: 'Zonation' },
              { id: 'zonestats', label: 'Zone Tests' },
              { id: 'diversity', label: 'Diversity & RoC' },
              { id: 'beta', label: 'Beta Turnover' },
              { id: 'trends', label: 'Trends & Shifts' },
              { id: 'correlation', label: 'Correlations' },
            ] as { id: AnalysisPanel; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setPanel(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                panel === t.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {panel === 'ordination' && (
            <>
              <select
                value={ordMethod}
                onChange={(e) => setOrdMethod(e.target.value as OrdinationMethod)}
                className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-medium"
              >
                <option value="PCA">PCA (Principal Components)</option>
                <option value="CA">CA (Correspondence Analysis)</option>
                <option value="DCA">DCA (Detrended CA — SD Units)</option>
                <option value="NMDS">NMDS (Bray-Curtis Stress-1)</option>
              </select>
              <select
                value={ordTransform}
                onChange={(e) => setOrdTransform(e.target.value as OrdinationTransform)}
                className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                <option value="hellinger">Hellinger / Sqrt Transform</option>
                <option value="none">Untransformed Proportions</option>
                <option value="log1p">Log(x + 1) Transform</option>
              </select>
            </>
          )}

          {panel === 'coniss' && (
            <>
              <select
                value={zonationMethod}
                onChange={(e) => setZonationMethod(e.target.value as 'CONISS' | 'CONIIC')}
                className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-medium"
              >
                <option value="CONISS">CONISS (Incremental Sum of Squares)</option>
                <option value="CONIIC">CONIIC (Information Content)</option>
              </select>
              <label className="font-medium text-slate-700 dark:text-slate-300">
                Zones: <span className="font-mono">{numZones}</span>
              </label>
              <input
                type="range"
                min={2}
                max={Math.min(7, Math.max(2, core.samples.length - 1))}
                value={numZones}
                onChange={(e) => setNumZones(Number(e.target.value))}
                className="w-24 accent-sky-600"
              />
              <button
                type="button"
                onClick={applyZones}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
              >
                {appliedZonesFlash ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    Zones Applied
                  </>
                ) : (
                  <>
                    <GitBranch className="w-3.5 h-3.5" />
                    Apply Zones to Diagram
                  </>
                )}
              </button>
            </>
          )}

          {panel === 'diversity' && (
            <>
              <label className="font-medium text-slate-700 dark:text-slate-300">
                Rarefaction n = <span className="font-mono">{rareTarget}</span>
              </label>
              <input
                type="range"
                min={50}
                max={300}
                step={25}
                value={rareTarget}
                onChange={(e) => setRareTarget(Number(e.target.value))}
                className="w-28 accent-sky-600"
              />
              <label className="font-medium text-slate-700 dark:text-slate-300 ml-1">RoC Bin:</label>
              <select
                value={binWidthYr}
                onChange={(e) => setBinWidthYr(Number(e.target.value))}
                className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-mono"
              >
                <option value={100}>100 yr</option>
                <option value={250}>250 yr</option>
                <option value={500}>500 yr</option>
              </select>
            </>
          )}

          {panel === 'beta' && (
            <select
              value={betaMode}
              onChange={(e) => setBetaMode(e.target.value as 'sequential' | 'cumulative')}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-medium"
            >
              <option value="sequential">Sequential (Adjacent Levels)</option>
              <option value="cumulative">Cumulative (vs Basal Sample)</option>
            </select>
          )}

          {panel === 'trends' && (
            <select
              value={trendScale}
              onChange={(e) => setTrendScale(e.target.value as ScaleMode)}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-medium"
            >
              <option value="percentage">% Sum Basis</option>
              <option value="raw">Raw Counts / Geochem Values</option>
              <option value="concentration">Concentration (grains/cm³)</option>
            </select>
          )}

          {panel === 'correlation' && (
            <select
              value={corrMethod}
              onChange={(e) => setCorrMethod(e.target.value as 'pearson' | 'spearman')}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-medium"
            >
              <option value="pearson">Pearson Product-Moment (r)</option>
              <option value="spearman">Spearman Rank (ρ)</option>
            </select>
          )}

          <button
            type="button"
            onClick={exportActivePanelCSV}
            disabled={panel === 'zonestats' && !zoneStats}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            title="Download active statistical table as CSV"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => setRModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            title="View reproducible vegan / rioja / betapart R script"
          >
            <Code2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            R Script
          </button>
        </div>
      </div>

      {/* Panel 1: PCA / CA / DCA / NMDS */}
      {panel === 'ordination' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span>{ordMethod} Stratigraphic Trajectory &amp; Taxon Scores</span>
                <InfoTip
                  title="Ordination Trajectory"
                  text="Connected points trace sample turnover chronologically from core base (amber) to core top (dark/white). Green vectors point toward assemblages dominated by each taxon."
                />
              </h3>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                {ordMethod === 'NMDS' && ordination.stress !== undefined ? (
                  <>Kruskal Stress-1: {ordination.stress.toFixed(4)}</>
                ) : (
                  <>
                    Axis 1: {(ordination.varianceExplained[0] ?? 0).toFixed(1)}% · Axis 2:{' '}
                    {(ordination.varianceExplained[1] ?? 0).toFixed(1)}%
                    {ordination.gradientLengthsSD
                      ? ` · DCA Grad1: ${ordination.gradientLengthsSD[0].toFixed(2)} SD`
                      : ''}
                  </>
                )}
              </span>
            </div>

            {ordination.gradientLengthsSD && (
              <div className="mb-2 text-xs text-sky-900 dark:text-sky-200 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded px-3 py-1.5">
                DCA Axis 1 Gradient Length = <strong>{ordination.gradientLengthsSD[0].toFixed(2)} SD</strong>{' '}
                ({ordination.gradientLengthsSD[0] >= 3
                  ? 'Unimodal response dominant (> 3 SD): WA / WA-PLS / CA recommended.'
                  : 'Short/intermediate gradient (< 3 SD): PCA / PLS linear models are also appropriate.'})
              </div>
            )}

            {ordMethod === 'NMDS' && ordination.stress !== undefined && (
              <div className="mb-2 text-xs text-sky-900 dark:text-sky-200 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded px-3 py-1.5">
                Bray-Curtis NMDS Stress-1 = <strong>{ordination.stress.toFixed(4)}</strong>{' '}
                ({ordination.stress < 0.05
                  ? 'Excellent ordination representation (< 0.05).'
                  : ordination.stress < 0.1
                  ? 'Good 2D configuration (< 0.10).'
                  : ordination.stress < 0.2
                  ? 'Usable 2D fit (< 0.20).'
                  : 'High stress (≥ 0.20); interpret distances with caution.'})
              </div>
            )}

            <svg viewBox={`0 0 ${BW} ${BH}`} className="w-full h-auto max-h-[450px]">
              <rect
                x={BPAD}
                y={BPAD}
                width={BW - 2 * BPAD}
                height={BH - 2 * BPAD}
                className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
              />
              <line x1={BPAD} y1={by(0)} x2={BW - BPAD} y2={by(0)} className="stroke-slate-300 dark:stroke-slate-700" strokeDasharray="4 3" />
              <line x1={bx(0)} y1={BPAD} x2={bx(0)} y2={BH - BPAD} className="stroke-slate-300 dark:stroke-slate-700" strokeDasharray="4 3" />

              {ordMethod !== 'DCA' &&
                ordination.speciesLoadings.slice(0, 10).map((sp) => (
                  <g key={sp.taxonId}>
                    <line x1={bx(0)} y1={by(0)} x2={bx(sp.axis1)} y2={by(sp.axis2)} stroke="#0d9488" strokeOpacity="0.6" strokeWidth="1.4" />
                    <text
                      x={bx(sp.axis1) + (sp.axis1 >= 0 ? 4 : -4)}
                      y={by(sp.axis2)}
                      textAnchor={sp.axis1 >= 0 ? 'start' : 'end'}
                      fontSize="10"
                      fontStyle="italic"
                      className="fill-teal-700 dark:fill-teal-400"
                    >
                      {sp.name}
                    </text>
                  </g>
                ))}

              <polyline
                fill="none"
                stroke="#0284c7"
                strokeWidth="1.6"
                strokeOpacity="0.7"
                points={ordination.sampleScores.map((s) => `${bx(s.axis1).toFixed(1)},${by(s.axis2).toFixed(1)}`).join(' ')}
              />

              {ordination.sampleScores.map((s, idx) => {
                const isTop = idx === 0;
                const isBase = idx === ordination.sampleScores.length - 1;
                return (
                  <g key={s.sampleId}>
                    <circle
                      cx={bx(s.axis1)}
                      cy={by(s.axis2)}
                      r={isTop || isBase ? 4.8 : 3.4}
                      fill={isTop ? '#0ea5e9' : isBase ? '#d97706' : '#0284c7'}
                      className="stroke-white dark:stroke-slate-950"
                      strokeWidth="1"
                    >
                      <title>
                        Depth {s.depth} cm ({s.age ?? '—'} BP): Axis1={s.axis1.toFixed(3)}, Axis2={s.axis2.toFixed(3)}
                      </title>
                    </circle>
                    {(idx % 3 === 0 || isTop || isBase) && (
                      <text x={bx(s.axis1) + 5} y={by(s.axis2) - 4} fontFamily="JetBrains Mono" fontSize="8.5" className="fill-slate-700 dark:fill-slate-300">
                        {s.depth}cm
                      </text>
                    )}
                  </g>
                );
              })}

              <text x={BW / 2} y={BH - 12} textAnchor="middle" fontSize="11" fontWeight="600" className="fill-slate-700 dark:fill-slate-200">
                {ordMethod} Axis 1{' '}
                {ordMethod === 'DCA'
                  ? '(SD units)'
                  : ordMethod === 'NMDS'
                  ? '(Bray-Curtis NMDS1)'
                  : `(${(ordination.varianceExplained[0] ?? 0).toFixed(1)}%)`}
              </text>
              <text
                x={16}
                y={BH / 2}
                transform={`rotate(-90, 16, ${BH / 2})`}
                textAnchor="middle"
                fontSize="11"
                fontWeight="600"
                className="fill-slate-700 dark:fill-slate-200"
              >
                {ordMethod} Axis 2{' '}
                {ordMethod === 'DCA'
                  ? '(SD units)'
                  : ordMethod === 'NMDS'
                  ? '(Bray-Curtis NMDS2)'
                  : `(${(ordination.varianceExplained[1] ?? 0).toFixed(1)}%)`}
              </text>
            </svg>
          </div>

          <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
                {ordMethod === 'NMDS' ? 'Initial PCoA Eigenstructure' : 'Scree Summary (Axes 1–5)'}
              </h3>
              <div className="space-y-2">
                {ordination.varianceExplained.map((pct, i) => (
                  <div key={i} className="text-xs">
                    <div className="flex justify-between font-mono tabular-nums mb-0.5">
                      <span className="font-sans text-slate-700 dark:text-slate-300">Axis {i + 1}</span>
                      <span className="text-slate-900 dark:text-slate-100 font-semibold">{pct.toFixed(2)}%</span>
                    </div>
                    <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                      <div className="h-full bg-sky-600" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                  <Info className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  Ordination &amp; Proxy Tip
                </div>
                <p>
                  Start with <strong>DCA</strong>: gradient length ≥ 3 SD suits <strong>CA / WA-PLS</strong>; &lt; 3 SD suits <strong>PCA</strong>. Geochemistry/isotope cores are automatically Z-score standardized in PCA and CONISS.
                </p>
              </div>
            </div>

            <hr className="border-slate-200 dark:border-slate-800" />

            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-2">
                Strongest Taxon Scores / Loadings
              </h3>
              <div className="max-h-60 overflow-y-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-2 py-1 text-left">Taxon</th>
                      <th className="px-2 py-1 text-right">Axis 1</th>
                      <th className="px-2 py-1 text-right">Axis 2</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ordination.speciesLoadings.slice(0, 12).map((sp) => (
                      <tr key={sp.taxonId}>
                        <td className="px-2 py-1 font-sans italic text-slate-800 dark:text-slate-200">{sp.name}</td>
                        <td className="px-2 py-1 text-right text-slate-700 dark:text-slate-300">{sp.axis1.toFixed(3)}</td>
                        <td className="px-2 py-1 text-right text-slate-700 dark:text-slate-300">{sp.axis2.toFixed(3)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Panel 2: CONISS & CONIIC */}
      {panel === 'coniss' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1 flex items-center gap-1.5">
              <span>{zonationMethod} Broken-Stick Zone Significance Test</span>
              <InfoTip
                title="Broken-Stick Model"
                text="Compares variance explained by k stratigraphic zones against random stick partitioning. Click any row to preview that number of zone boundaries."
              />
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              Zones where observed variance reduction exceeds the Broken-Stick expectation are statistically supported.
            </p>
            <table className="w-full text-xs font-mono tabular-nums border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-700 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 text-left">Zones</th>
                  <th className="px-3 py-2 text-right">Observed (%)</th>
                  <th className="px-3 py-2 text-right">Broken-Stick (%)</th>
                  <th className="px-3 py-2 text-left">Assessment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {coniss.brokenStick.map((row) => (
                  <tr
                    key={row.zones}
                    onClick={() => row.zones >= 2 && setNumZones(row.zones)}
                    className={`cursor-pointer ${
                      row.zones === numZones
                        ? 'bg-sky-50 dark:bg-sky-950/50 font-semibold text-slate-900 dark:text-sky-100'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <td className="px-3 py-2 font-sans">{row.zones} zones</td>
                    <td className="px-3 py-2 text-right">{row.observedReductionPct.toFixed(2)}%</td>
                    <td className="px-3 py-2 text-right text-slate-500 dark:text-slate-400">{row.brokenStickPct.toFixed(2)}%</td>
                    <td className="px-3 py-2 font-sans">
                      {row.zones === 1 ? (
                        <span className="text-slate-400">Baseline</span>
                      ) : row.significant ? (
                        <span className="text-emerald-700 dark:text-emerald-400 font-medium">Significant (&gt; BS)</span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">Non-significant</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Suggested {zonationMethod} Boundaries ({numZones} Zones)
            </h3>
            <div className="space-y-2">
              {coniss.suggestedBoundaries.map((b, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-xs"
                >
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{b.label}</span>
                  <span className="font-mono tabular-nums text-sky-700 dark:text-sky-400 font-semibold">{b.depth} cm</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Panel 3: Zone Hypothesis Tests (PERMANOVA / ANOSIM) & Indicator Taxa (IndVal / SIMPER) */}
      {panel === 'zonestats' && (
        <div className="space-y-4">
          {!zoneStats ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Apply at least 1 zone boundary in the Zonation tab (or place zones on the Stratigraphic Plot) so PERMANOVA, ANOSIM, IndVal, and SIMPER can compare assemblages across zones.
            </div>
          ) : (
            <>
              <div className="bg-sky-50/60 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded-lg px-3.5 py-2 text-xs text-sky-950 dark:text-sky-200 flex items-center gap-2">
                <Info className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>
                  High <strong>PERMANOVA pseudo-F</strong> (p ≤ 0.05) and <strong>ANOSIM R</strong> (&gt; 0.25) confirm that applied CONISS/manual zones capture genuine compositional shifts.
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <span>PERMANOVA pseudo-F</span>
                    <InfoTip text="Permutation multivariate ANOVA on Bray-Curtis distances across your applied stratigraphic zones." />
                  </div>
                  <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {zoneStats.permanovaF.toFixed(2)}
                  </div>
                  <div className="text-[11px] font-mono text-sky-700 dark:text-sky-400">
                    p = {zoneStats.permanovaP.toFixed(3)} ({zoneStats.permutations} perm)
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">PERMANOVA R² (Zone Expl.)</div>
                  <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {(zoneStats.permanovaR2 * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <span>ANOSIM Global R</span>
                    <InfoTip text="Analysis of Similarities R ranges from -1 to +1. Values > 0.5 indicate well-separated assemblage zones." />
                  </div>
                  <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {zoneStats.anosimR.toFixed(3)}
                  </div>
                  <div className="text-[11px] font-mono text-sky-700 dark:text-sky-400">
                    p = {zoneStats.anosimP.toFixed(3)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Stratigraphic Zones Tested</div>
                  <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {zoneStats.zoneLabels.length}
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Indicator Species Analysis (IndVal) &amp; SIMPER Dissimilarity Contribution
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Dufrêne–Legendre IndVal identifies diagnostic taxa per zone (Specificity A × Fidelity B × 100); SIMPER ranks drivers of between-zone Bray–Curtis turnover.
                    </p>
                  </div>
                </div>
                <table className="w-full text-xs font-mono tabular-nums border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-700 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2 text-left">Taxon</th>
                      <th className="px-3 py-2 text-left">Group</th>
                      <th className="px-3 py-2 text-left">Peak Zone</th>
                      <th className="px-3 py-2 text-right">IndVal (%)</th>
                      <th className="px-3 py-2 text-right">Specificity A</th>
                      <th className="px-3 py-2 text-right">Fidelity B</th>
                      <th className="px-3 py-2 text-right">Perm p</th>
                      <th className="px-3 py-2 text-right">SIMPER (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {zoneStats.indicatorTaxa.map((row) => (
                      <tr key={row.taxonId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-3 py-1.5 font-sans italic font-medium text-slate-900 dark:text-slate-100">{row.name}</td>
                        <td className="px-3 py-1.5 font-sans text-slate-500 dark:text-slate-400">{row.group}</td>
                        <td className="px-3 py-1.5 font-sans font-medium text-sky-700 dark:text-sky-400">{row.bestZone}</td>
                        <td className="px-3 py-1.5 text-right font-semibold text-slate-900 dark:text-slate-100">{row.indVal.toFixed(1)}</td>
                        <td className="px-3 py-1.5 text-right text-slate-700 dark:text-slate-300">{row.specificity.toFixed(2)}</td>
                        <td className="px-3 py-1.5 text-right text-slate-700 dark:text-slate-300">{row.fidelity.toFixed(2)}</td>
                        <td className={`px-3 py-1.5 text-right ${row.pValue <= 0.05 ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}`}>
                          {row.pValue.toFixed(2)}
                        </td>
                        <td className="px-3 py-1.5 text-right text-amber-700 dark:text-amber-400">{row.simperPct.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Panel 4: Diversity, Hill Numbers, Chao1 & rRatepol Binned RoC */}
      {panel === 'diversity' && (
        <div className="space-y-4">
          {binnedRoC.length >= 2 && (() => {
            const RW = 840;
            const RH = 200;
            const RP = { top: 20, right: 24, bottom: 38, left: 54 };
            const minA = Math.min(...binnedRoC.map((b) => b.binMidAge));
            const maxA = Math.max(...binnedRoC.map((b) => b.binMidAge));
            const maxRoC = Math.max(0.05, ...binnedRoC.map((b) => b.rocPer100Yr)) * 1.15;
            const rx = (a: number) =>
              RP.left + ((a - minA) / Math.max(1, maxA - minA)) * (RW - RP.left - RP.right);
            const ry = (v: number) =>
              RP.top + (RH - RP.top - RP.bottom) - (v / maxRoC) * (RH - RP.top - RP.bottom);
            const peaks = binnedRoC.filter((b) => b.isPeak);
            return (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <span>rRatepol Binned Rate-of-Change ({binWidthYr}-yr Working Units)</span>
                    <InfoTip
                      title="rRatepol Age-Binned Rate-of-Change"
                      text="Groups samples into equal-duration time bins to eliminate uneven sampling-resolution artifacts, computing Chord distance turnover per 100 yr and flagging statistical IQR peak turnover episodes."
                    />
                  </h3>
                  <span className="text-xs font-mono text-rose-700 dark:text-rose-400">
                    {peaks.length > 0
                      ? `Peak Turnover Events: ${peaks.map((p) => `${Math.round(p.binMidAge)} BP`).join(', ')}`
                      : 'No anomalous turnover spikes detected'}
                  </span>
                </div>
                <svg viewBox={`0 0 ${RW} ${RH}`} className="w-full h-auto max-h-[195px]">
                  <rect
                    x={RP.left}
                    y={RP.top}
                    width={RW - RP.left - RP.right}
                    height={RH - RP.top - RP.bottom}
                    className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                  />
                  <polyline
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth="2"
                    points={binnedRoC.map((b) => `${rx(b.binMidAge).toFixed(1)},${ry(b.rocPer100Yr).toFixed(1)}`).join(' ')}
                  />
                  {binnedRoC.map((b) => (
                    <g key={b.binIndex}>
                      <circle
                        cx={rx(b.binMidAge)}
                        cy={ry(b.rocPer100Yr)}
                        r={b.isPeak ? 5 : 3}
                        fill={b.isPeak ? '#e11d48' : '#0284c7'}
                        className="stroke-white dark:stroke-slate-950"
                        strokeWidth="1"
                      >
                        <title>
                          {Math.round(b.binStartAge)}–{Math.round(b.binEndAge)} cal BP: RoC = {b.rocPer100Yr.toFixed(4)} /100yr ({b.sampleCount} samples)
                        </title>
                      </circle>
                      {b.isPeak && (
                        <text x={rx(b.binMidAge)} y={ry(b.rocPer100Yr) - 8} textAnchor="middle" fontFamily="JetBrains Mono" fontSize="9" fontWeight="700" fill="#e11d48">
                          Peak {Math.round(b.binMidAge)} BP
                        </text>
                      )}
                    </g>
                  ))}
                  {[0, 0.5, 1].map((t) => {
                    const aVal = minA + t * (maxA - minA);
                    const rVal = t * maxRoC;
                    return (
                      <g key={t}>
                        <text x={rx(aVal)} y={RH - 20} textAnchor="middle" fontFamily="JetBrains Mono" fontSize="9.5" className="fill-slate-600 dark:fill-slate-400">
                          {Math.round(aVal)} BP
                        </text>
                        <text x={RP.left - 8} y={ry(rVal) + 3} textAnchor="end" fontFamily="JetBrains Mono" fontSize="9.5" className="fill-slate-600 dark:fill-slate-400">
                          {rVal.toFixed(2)}
                        </text>
                      </g>
                    );
                  })}
                  <text x={RP.left + (RW - RP.left - RP.right) / 2} y={RH - 5} textAnchor="middle" fontSize="10" className="fill-slate-600 dark:fill-slate-400">
                    Bin Midpoint Age (cal yr BP)
                  </text>
                </svg>
              </div>
            );
          })()}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 overflow-x-auto space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span>Taxonomic Richness, Rarefaction E(T{rareTarget}), Hill Numbers &amp; Sample RoC</span>
                <InfoTip
                  title="Diversity & Palynological Rate of Change"
                  text="E(Tn) standardizes species richness to a fixed count sum. Hill N1 = exp(H') and Hill N2 = 1/Σp² express effective numbers of common and dominant taxa. RoC measures Chord distance turnover per 100 yr."
                />
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Works across pollen, diatoms, chironomids, foraminifera, and other count proxies. Includes Hill&apos;s N1 = exp(H&apos;), Hill&apos;s N2 = 1/Σp², Chao1 richness, and Berger–Parker dominance.
              </p>
            </div>
            <table className="w-full text-xs font-mono tabular-nums border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-700 dark:text-slate-300">
                <tr>
                  <th className="px-2.5 py-2 text-right">Depth</th>
                  <th className="px-2.5 py-2 text-right">Age BP</th>
                  <th className="px-2.5 py-2 text-right">Sum</th>
                  <th className="px-2.5 py-2 text-right">Obs. S</th>
                  <th className="px-2.5 py-2 text-right">Chao1</th>
                  <th className="px-2.5 py-2 text-right">E(T{rareTarget})</th>
                  <th className="px-2.5 py-2 text-right">H&apos;</th>
                  <th className="px-2.5 py-2 text-right">Hill N1</th>
                  <th className="px-2.5 py-2 text-right">Hill N2</th>
                  <th className="px-2.5 py-2 text-right">1-D</th>
                  <th className="px-2.5 py-2 text-right">B-P d</th>
                  <th className="px-2.5 py-2 text-right">RoC (/100yr)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {diversityRows.map((r) => (
                  <tr key={r.sampleId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-2.5 py-1.5 text-right font-semibold text-slate-900 dark:text-slate-100">{r.depth}</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600 dark:text-slate-400">{r.age ?? '—'}</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 dark:text-slate-300">{r.totalCount}</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-900 dark:text-slate-100">{r.richness}</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 dark:text-slate-300">{r.chao1.toFixed(1)}</td>
                    <td className="px-2.5 py-1.5 text-right font-semibold text-sky-700 dark:text-sky-400">{r.rarefactionET.toFixed(2)}</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 dark:text-slate-300">{r.shannonH.toFixed(3)}</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 dark:text-slate-300">{r.hillN1.toFixed(2)}</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 dark:text-slate-300">{r.hillN2.toFixed(2)}</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 dark:text-slate-300">{r.simpson1D.toFixed(3)}</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600 dark:text-slate-400">{r.bergerParker.toFixed(3)}</td>
                    <td className="px-2.5 py-1.5 text-right text-amber-700 dark:text-amber-400">
                      {r.rateOfChange !== null ? r.rateOfChange.toFixed(4) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Panel 4b: Temporal Beta-Diversity Partitioning (Baselga Replacement vs Nestedness) */}
      {panel === 'beta' && (
        <div className="space-y-4">
          {betaRows.length < 2 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              At least 2 samples and 2 biological taxa are required for Temporal Beta-Diversity partitioning.
            </div>
          ) : (() => {
            const meanSeqRepl = betaRows.slice(1).reduce((a, b) => a + b.seqReplacement, 0) / Math.max(1, betaRows.length - 1);
            const meanSeqNest = betaRows.slice(1).reduce((a, b) => a + b.seqNestedness, 0) / Math.max(1, betaRows.length - 1);
            const finalCum = betaRows[betaRows.length - 1];
            const BW2 = 840;
            const BH2 = 220;
            const BP2 = { top: 20, right: 20, bottom: 38, left: 52 };
            const barW = Math.max(4, ((BW2 - BP2.left - BP2.right) / betaRows.length) * 0.72);
            return (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <span>Mean Sequential Replacement (β_repl)</span>
                      <InfoTip text="Jaccard species replacement component between consecutive core levels (true taxonomic turnover)." />
                    </div>
                    <div className="text-xl font-mono font-semibold tabular-nums text-sky-700 dark:text-sky-400 mt-0.5">
                      {meanSeqRepl.toFixed(3)}
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <span>Mean Sequential Nestedness (β_nest)</span>
                      <InfoTip text="Richness difference / nested loss-gain component between consecutive core levels." />
                    </div>
                    <div className="text-xl font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400 mt-0.5">
                      {meanSeqNest.toFixed(3)}
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Net Cumulative Turnover (Base → Top)</div>
                    <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                      {finalCum.cumTotal.toFixed(3)}
                    </div>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <span>
                        Baselga Temporal Beta-Diversity Partitioning ({betaMode === 'sequential' ? 'Sequential Level-to-Level' : 'Cumulative vs Core Base'})
                      </span>
                      <InfoTip
                        title="Replacement vs. Nestedness (adespatial / betapart)"
                        text="Decomposes total Jaccard dissimilarity (0–1) from oldest (left) to youngest (right) into True Species Replacement (blue) and Richness-Difference Nestedness (amber)."
                      />
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Blue = Replacement · Amber = Nestedness · Left = Oldest Base → Right = Youngest Top
                    </span>
                  </div>
                  <svg viewBox={`0 0 ${BW2} ${BH2}`} className="w-full h-auto max-h-[215px]">
                    <rect
                      x={BP2.left}
                      y={BP2.top}
                      width={BW2 - BP2.left - BP2.right}
                      height={BH2 - BP2.top - BP2.bottom}
                      className="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                    />
                    {betaRows.map((row, idx) => {
                      const repl = betaMode === 'sequential' ? row.seqReplacement : row.cumReplacement;
                      const nest = betaMode === 'sequential' ? row.seqNestedness : row.cumNestedness;
                      const plotH = BH2 - BP2.top - BP2.bottom;
                      const xPos =
                        BP2.left + ((idx + 0.5) / betaRows.length) * (BW2 - BP2.left - BP2.right) - barW / 2;
                      const hRepl = repl * plotH;
                      const hNest = nest * plotH;
                      const yRepl = BP2.top + plotH - hRepl;
                      const yNest = yRepl - hNest;
                      return (
                        <g key={row.depth}>
                          <rect x={xPos} y={yRepl} width={barW} height={hRepl} fill="#0284c7" rx="1">
                            <title>{row.depth} cm: Replacement = {repl.toFixed(3)}, Nestedness = {nest.toFixed(3)}</title>
                          </rect>
                          <rect x={xPos} y={yNest} width={barW} height={hNest} fill="#d97706" rx="1">
                            <title>{row.depth} cm: Replacement = {repl.toFixed(3)}, Nestedness = {nest.toFixed(3)}</title>
                          </rect>
                        </g>
                      );
                    })}
                    {[0, 0.5, 1].map((v) => {
                      const y = BP2.top + (1 - v) * (BH2 - BP2.top - BP2.bottom);
                      return (
                        <text key={v} x={BP2.left - 8} y={y + 3} textAnchor="end" fontFamily="JetBrains Mono" fontSize="9.5" className="fill-slate-600 dark:fill-slate-400">
                          {v.toFixed(1)}
                        </text>
                      );
                    })}
                    <text x={BP2.left + 8} y={BH2 - 12} textAnchor="start" fontFamily="JetBrains Mono" fontSize="9.5" className="fill-slate-600 dark:fill-slate-400">
                      Base: {betaRows[0].depth} cm
                    </text>
                    <text x={BW2 - BP2.right - 8} y={BH2 - 12} textAnchor="end" fontFamily="JetBrains Mono" fontSize="9.5" className="fill-slate-600 dark:fill-slate-400">
                      Top: {betaRows[betaRows.length - 1].depth} cm
                    </text>
                  </svg>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-xs font-mono tabular-nums border-collapse">
                    <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-700 dark:text-slate-300 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-right">Depth (cm)</th>
                        <th className="px-3 py-2 text-right">Age BP</th>
                        <th className="px-3 py-2 text-right">Seq. Total (β)</th>
                        <th className="px-3 py-2 text-right">Seq. Repl.</th>
                        <th className="px-3 py-2 text-right">Seq. Nest.</th>
                        <th className="px-3 py-2 text-right">Cum. Total</th>
                        <th className="px-3 py-2 text-right">Cum. Repl.</th>
                        <th className="px-3 py-2 text-right">Cum. Nest.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {betaRows.map((b) => (
                        <tr key={b.depth} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-3 py-1.5 text-right font-semibold text-slate-900 dark:text-slate-100">{b.depth}</td>
                          <td className="px-3 py-1.5 text-right text-slate-500 dark:text-slate-400">{b.age ?? '—'}</td>
                          <td className="px-3 py-1.5 text-right font-semibold text-slate-900 dark:text-slate-100">{b.seqTotal.toFixed(3)}</td>
                          <td className="px-3 py-1.5 text-right text-sky-700 dark:text-sky-400">{b.seqReplacement.toFixed(3)}</td>
                          <td className="px-3 py-1.5 text-right text-amber-700 dark:text-amber-400">{b.seqNestedness.toFixed(3)}</td>
                          <td className="px-3 py-1.5 text-right font-semibold text-slate-900 dark:text-slate-100">{b.cumTotal.toFixed(3)}</td>
                          <td className="px-3 py-1.5 text-right text-sky-700 dark:text-sky-400">{b.cumReplacement.toFixed(3)}</td>
                          <td className="px-3 py-1.5 text-right text-amber-700 dark:text-amber-400">{b.cumNestedness.toFixed(3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* Panel 5: Mann-Kendall Trend, Theil-Sen Slope & Pettitt Change-Point */}
      {panel === 'trends' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 overflow-x-auto space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span>Stratigraphic Trend &amp; Change-Point Detection (Mann–Kendall, Theil–Sen, Pettitt)</span>
                <InfoTip
                  title="Non-Parametric Time-Series Tests"
                  text="Mann-Kendall tests monotonic expansion/decline; Theil-Sen estimates median slope resistant to outliers; Pettitt detects a single significant step-shift horizon."
                />
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                Tests ordered from core base to top (oldest → youngest): positive Z / Sen slope indicates upward expansion; Pettitt detects single significant step shifts.
              </p>
            </div>
          </div>
          <table className="w-full text-xs font-mono tabular-nums border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 font-sans text-slate-700 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2 text-left">Taxon / Variable</th>
                <th className="px-3 py-2 text-left">Group</th>
                <th className="px-3 py-2 text-right">n</th>
                <th className="px-3 py-2 text-right">MK S</th>
                <th className="px-3 py-2 text-right">MK Z</th>
                <th className="px-3 py-2 text-right">MK p-value</th>
                <th className="px-3 py-2 text-right">Sen Slope (/100cm)</th>
                <th className="px-3 py-2 text-left">Trend</th>
                <th className="px-3 py-2 text-right">Pettitt Shift Depth</th>
                <th className="px-3 py-2 text-right">Pettitt p</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {trendRows.map((row) => (
                <tr key={row.taxonId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="px-3 py-1.5 font-sans italic font-medium text-slate-900 dark:text-slate-100">{row.name}</td>
                  <td className="px-3 py-1.5 font-sans text-slate-500 dark:text-slate-400">{row.group}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700 dark:text-slate-300">{row.n}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700 dark:text-slate-300">{row.mannKendallS}</td>
                  <td className="px-3 py-1.5 text-right text-slate-700 dark:text-slate-300">{row.mannKendallZ.toFixed(2)}</td>
                  <td className={`px-3 py-1.5 text-right ${row.mannKendallP < 0.05 ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-500 dark:text-slate-400'}`}>
                    {row.mannKendallP.toFixed(4)}
                  </td>
                  <td className="px-3 py-1.5 text-right text-slate-700 dark:text-slate-300">
                    {row.sensSlope >= 0 ? '+' : ''}
                    {row.sensSlope.toFixed(2)}
                  </td>
                  <td
                    className={`px-3 py-1.5 font-sans font-medium ${
                      row.direction === 'Increasing'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : row.direction === 'Decreasing'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {row.direction}
                  </td>
                  <td className="px-3 py-1.5 text-right text-sky-700 dark:text-sky-400 font-semibold">
                    {row.pettittDepth !== null ? `${row.pettittDepth} cm` : '—'}
                  </td>
                  <td className={`px-3 py-1.5 text-right ${row.pettittP < 0.05 ? 'font-semibold text-sky-700 dark:text-sky-400' : 'text-slate-500 dark:text-slate-400'}`}>
                    {row.pettittP.toFixed(4)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Panel 6: Pairwise Correlation Matrix */}
      {panel === 'correlation' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 overflow-x-auto">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1 flex items-center gap-1.5">
            <span>{corrMethod === 'pearson' ? 'Pearson (r)' : 'Spearman Rank (ρ)'} Correlation Matrix</span>
            <InfoTip
              title="Pairwise Co-Variation"
              text="Uses pairwise complete observations so NA cells never distort correlations. Use Spearman ρ for non-normal count or geochemical distributions."
            />
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Pairwise complete observations across first {correlation.labels.length} taxa; blue = positive, amber/rose = negative co-variation.
          </p>
          <table className="text-[11px] font-mono tabular-nums border-collapse">
            <thead>
              <tr>
                <th className="p-1.5 text-left font-sans text-slate-700 dark:text-slate-300">Taxon</th>
                {correlation.labels.map((lbl, i) => (
                  <th key={i} className="p-1.5 text-right font-sans italic text-slate-700 dark:text-slate-300 max-w-[72px] truncate" title={lbl}>
                    {lbl.slice(0, 8)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {correlation.labels.map((rowLbl, i) => (
                <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="p-1.5 font-sans italic font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {rowLbl}
                  </td>
                  {correlation.matrix[i].map((val, j) => {
                    const bg =
                      i === j
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                        : val > 0.5
                        ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-900 dark:text-sky-200 font-semibold'
                        : val < -0.5
                        ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-900 dark:text-rose-200 font-semibold'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300';
                    return (
                      <td
                        key={j}
                        title={`${rowLbl} vs ${correlation.labels[j]}: ${val.toFixed(3)} (n=${correlation.sampleCounts[i][j]})`}
                        className={`p-1.5 text-right border border-slate-100 dark:border-slate-800 ${bg}`}
                      >
                        {val.toFixed(2)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <RScriptModal
        open={rModalOpen}
        onClose={() => setRModalOpen(false)}
        title="Reproducible Multivariate & Zonation R Script"
        subtitle="Optional CRAN workflow (vegan, rioja, betapart) matching your active ordination, transform, and zonation parameters."
        filename={`${core.coreCode || 'core'}_ordination_zonation.R`}
        code={ordRScript}
      />
    </div>
  );
};
