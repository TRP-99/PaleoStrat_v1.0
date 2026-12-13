import React, { useMemo, useState } from 'react';
import {
  Archive,
  Bookmark,
  Check,
  Copy,
  Database,
  Download,
  FileText,
  FolderKanban,
  History,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  CoreDataset,
  CoreProxyType,
  ProjectCheckpoint,
  ResearchProject,
  TaxonGroup,
} from '../types/paleo';
import { computeDescriptiveStats } from '../engines/paleoMath';
import { GROUP_COLORS } from '../data/benchmarks';
import { downloadTextFile } from '../utils/fileParsers';
import { InfoTip } from './InfoTip';

interface ProjectWorkspaceModalProps {
  open: boolean;
  onClose: () => void;
  projects: ResearchProject[];
  activeProject: ResearchProject;
  onSelectProject: (id: string) => void;
  onUpdateProject: (updated: ResearchProject) => void;
  onCreateProject: (name: string) => void;
  onDuplicateProject: (project: ResearchProject) => void;
  onDeleteProject: (id: string) => void;
  onExportBundle: (project: ResearchProject) => void;
  onJumpToView: (view: 'matrix' | 'diagram' | 'agedepth' | 'transfer' | 'ordination') => void;
}

type ModalTab = 'browser' | 'metadata' | 'checkpoints' | 'reports';

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export const ProjectWorkspaceModal: React.FC<ProjectWorkspaceModalProps> = ({
  open,
  onClose,
  projects,
  activeProject,
  onSelectProject,
  onUpdateProject,
  onCreateProject,
  onDuplicateProject,
  onDeleteProject,
  onExportBundle,
  onJumpToView,
}) => {
  const [tab, setTab] = useState<ModalTab>('browser');
  const [showArchived, setShowArchived] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newCoreName, setNewCoreName] = useState('');
  const [newCoreCode, setNewCoreCode] = useState('');
  const [newCoreProxy, setNewCoreProxy] = useState<CoreDataset['proxyType']>('pollen');
  const [checkpointLabel, setCheckpointLabel] = useState('');
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const activeCore = useMemo(
    () =>
      activeProject.cores.find((c) => c.id === activeProject.activeCoreId) ??
      activeProject.cores[0],
    [activeProject]
  );

  const visibleProjects = useMemo(
    () => projects.filter((p) => (showArchived ? true : !p.archived)),
    [projects, showArchived]
  );

  if (!open) return null;

  const flashNote = (msg: string) => {
    setStatusNote(msg);
    setTimeout(() => setStatusNote(null), 2600);
  };

  const handleAddCore = () => {
    const trimmedName = newCoreName.trim() || `Core ${activeProject.cores.length + 1}`;
    const trimmedCode =
      newCoreCode.trim() || `CORE-${String(activeProject.cores.length + 1).padStart(2, '0')}`;
    const now = new Date().toISOString();
    const proxyDefaults: Record<
      CoreProxyType,
      { group: TaxonGroup; name: string; code: string; unit: string; includeInSum: boolean; plotStyle: 'line' | 'silhouette' | 'bar'; sampleVal: number }
    > = {
      pollen: { group: 'Trees', name: 'Betula', code: 'BET', unit: 'grains', includeInSum: true, plotStyle: 'silhouette', sampleVal: 100 },
      diatoms: { group: 'Diatoms', name: 'Aulacoseira subarctica', code: 'AULSUB', unit: 'valves', includeInSum: true, plotStyle: 'bar', sampleVal: 100 },
      chironomids: { group: 'Chironomids', name: 'Tanytarsus lugens-type', code: 'TANLUG', unit: 'head capsules', includeInSum: true, plotStyle: 'silhouette', sampleVal: 45 },
      foraminifera: { group: 'Foraminifera', name: 'Ammonia beccarii', code: 'AMMBEC', unit: 'tests', includeInSum: true, plotStyle: 'silhouette', sampleVal: 80 },
      ostracods: { group: 'Ostracods', name: 'Cytherissa lacustris', code: 'CYTLAC', unit: 'valves', includeInSum: true, plotStyle: 'bar', sampleVal: 30 },
      isotopes: { group: 'Geochemistry', name: 'δ18O Calcite', code: 'd18O', unit: '‰ VPDB', includeInSum: false, plotStyle: 'line', sampleVal: -8.5 },
      geochemistry: { group: 'Geochemistry', name: 'Ti/Ca (XRF)', code: 'TiCa', unit: 'ratio', includeInSum: false, plotStyle: 'line', sampleVal: 0.42 },
      charcoal: { group: 'Charcoal', name: 'Macrocharcoal (>150 µm)', code: 'CHAR', unit: 'particles/cm³', includeInSum: false, plotStyle: 'bar', sampleVal: 18 },
      'multi-proxy': { group: 'Other', name: 'Primary Variable', code: 'VAR1', unit: 'units', includeInSum: true, plotStyle: 'silhouette', sampleVal: 50 },
    };
    const cfg = proxyDefaults[newCoreProxy];

    const taxa = [
      {
        id: `tx_${Date.now()}_1`,
        code: cfg.code,
        name: cfg.name,
        group: cfg.group,
        unit: cfg.unit,
        color: GROUP_COLORS[cfg.group],
        includeInSum: cfg.includeInSum,
        showInDiagram: true,
        exaggeration: 1,
        plotStyle: cfg.plotStyle,
        lineWidth: 1.2,
      },
    ];
    const samples = [
      {
        id: `smp_${Date.now()}_0`,
        depth: 0,
        age: 0,
        volume: 1,
        exoticSpike: 50,
        exoticAdded: 18583,
        loi: null,
        counts: { [taxa[0].id]: cfg.sampleVal },
      },
      {
        id: `smp_${Date.now()}_1`,
        depth: 20,
        age: 400,
        volume: 1,
        exoticSpike: 50,
        exoticAdded: 18583,
        loi: null,
        counts: { [taxa[0].id]: Number((cfg.sampleVal * 0.85).toFixed(2)) },
      },
    ];

    const newCore: CoreDataset = {
      id: `core_${Date.now()}`,
      name: trimmedName,
      coreCode: trimmedCode,
      proxyType: newCoreProxy,
      taxa,
      samples,
      dates: activeCore ? [...activeCore.dates] : [],
      lithology: activeCore ? [...activeCore.lithology] : [],
      zones: [],
      originalSnapshot: {
        capturedAt: now,
        sourceLabel: `${trimmedName} Initial Snapshot`,
        taxa: JSON.parse(JSON.stringify(taxa)),
        samples: JSON.parse(JSON.stringify(samples)),
      },
      transformations: [],
    };

    onUpdateProject({
      ...activeProject,
      updatedAt: now,
      cores: [...activeProject.cores, newCore],
      activeCoreId: newCore.id,
    });
    setNewCoreName('');
    setNewCoreCode('');
    flashNote(`Added core "${trimmedName}"`);
  };

  const createCheckpoint = () => {
    const label =
      checkpointLabel.trim() ||
      `Checkpoint ${activeProject.checkpoints.length + 1} (${activeCore?.coreCode || 'project'})`;
    const now = new Date().toISOString();
    const { checkpoints: _omit, ...snapshotBody } = activeProject;
    const cp: ProjectCheckpoint = {
      id: `cp_${Date.now()}`,
      label,
      createdAt: now,
      projectSnapshot: JSON.stringify(snapshotBody),
    };
    onUpdateProject({
      ...activeProject,
      updatedAt: now,
      checkpoints: [cp, ...activeProject.checkpoints].slice(0, 25),
    });
    setCheckpointLabel('');
    flashNote(`Saved checkpoint "${label}"`);
  };

  const restoreCheckpoint = (cp: ProjectCheckpoint) => {
    try {
      const parsed = JSON.parse(cp.projectSnapshot) as Omit<ResearchProject, 'checkpoints'>;
      const now = new Date().toISOString();
      const { checkpoints: _omit, ...currentBody } = activeProject;
      const autoBackup: ProjectCheckpoint = {
        id: `cp_auto_${Date.now()}`,
        label: `Pre-restore backup (${new Date().toLocaleTimeString()})`,
        createdAt: now,
        projectSnapshot: JSON.stringify(currentBody),
      };
      onUpdateProject({
        ...parsed,
        checkpoints: [autoBackup, ...activeProject.checkpoints].slice(0, 25),
        updatedAt: now,
      });
      flashNote(`Restored "${cp.label}"`);
    } catch {
      flashNote('Failed to parse checkpoint snapshot');
    }
  };

  const exportHTMLReport = () => {
    const now = new Date().toISOString();
    const coreSections = activeProject.cores
      .map((core) => {
        const stats = computeDescriptiveStats(core.samples, core.taxa);
        const rows = stats
          .map(
            (s) => `
          <tr>
            <td>${escapeHtml(s.name)}</td>
            <td>${escapeHtml(s.group)}</td>
            <td class="num">${s.nValid}</td>
            <td class="num">${s.nMissing}</td>
            <td class="num">${s.min.toFixed(1)}</td>
            <td class="num">${s.median.toFixed(1)}</td>
            <td class="num">${s.mean.toFixed(1)}</td>
            <td class="num">${s.max.toFixed(1)}</td>
            <td class="num">${s.sd.toFixed(2)}</td>
          </tr>`
          )
          .join('');
        const transforms =
          core.transformations.length === 0
            ? '<p class="muted">Original raw matrix intact (0 derived transformations).</p>'
            : `<ul>${core.transformations
                .map(
                  (t) =>
                    `<li><strong>${escapeHtml(t.type)}</strong> · <code>${escapeHtml(
                      t.formula
                    )}</code> (${escapeHtml(t.missingPolicy)}, ${new Date(
                      t.timestamp
                    ).toLocaleString()})</li>`
                )
                .join('')}</ul>`;
        return `
          <section class="card">
            <h3>Core: ${escapeHtml(core.name)} (${escapeHtml(core.coreCode)}) · ${escapeHtml(
          core.proxyType
        )}</h3>
            <p class="meta">${core.samples.length} stratigraphic levels · ${
          core.taxa.length
        } variables · ${core.dates.filter((d) => d.active).length} active chronology anchors</p>
            <h4>Data Lineage</h4>
            ${transforms}
            <h4>Descriptive Statistics (Raw/Stored Matrix)</h4>
            <table>
              <thead>
                <tr><th>Taxon / Variable</th><th>Group</th><th class="num">N Valid</th><th class="num">NA</th><th class="num">Min</th><th class="num">Median</th><th class="num">Mean</th><th class="num">Max</th><th class="num">SD</th></tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </section>`;
      })
      .join('\n');

    const logRows =
      activeProject.analysisLog.length === 0
        ? '<p class="muted">No analytical runs recorded in this project session yet.</p>'
        : `<table>
            <thead><tr><th>Timestamp</th><th>Module</th><th>Core</th><th>Method</th><th>Metrics</th><th>Warnings</th></tr></thead>
            <tbody>
              ${activeProject.analysisLog
                .map(
                  (rec) => `
                <tr>
                  <td>${escapeHtml(new Date(rec.timestamp).toLocaleString())}</td>
                  <td>${escapeHtml(rec.module)}</td>
                  <td>${escapeHtml(rec.coreName)}</td>
                  <td><code>${escapeHtml(rec.method)}</code></td>
                  <td>${escapeHtml(
                    Object.entries(rec.summaryMetrics)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(', ')
                  )}</td>
                  <td>${escapeHtml(rec.warnings.join('; ') || 'None')}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>`;

    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(activeProject.name)} — PaleoStrat Research Report</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; max-width: 1020px; margin: 32px auto; padding: 0 24px; line-height: 1.5; }
  h1 { font-size: 24px; margin-bottom: 4px; }
  h2 { font-size: 16px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 28px; }
  h3 { font-size: 14px; margin: 0 0 4px; }
  h4 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; margin: 14px 0 6px; }
  .meta { color: #475569; font-size: 13px; margin: 0 0 12px; }
  .muted { color: #64748b; font-size: 12px; }
  .card { border: 1px solid #e2e8f0; border-radius: 6px; padding: 16px; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
  th { background: #f8fafc; font-weight: 600; color: #334155; }
  .num { text-align: right; font-variant-numeric: tabular-nums; font-family: ui-monospace, monospace; }
  code { background: #f1f5f9; padding: 1px 4px; border-radius: 3px; font-size: 11px; }
  @media print { body { margin: 12mm; } }
</style>
</head>
<body>
  <h1>${escapeHtml(activeProject.name)}</h1>
  <p class="meta">Site: ${escapeHtml(activeProject.siteName)} · Researchers: ${escapeHtml(
      activeProject.researchers || 'Unspecified'
    )} · Institution: ${escapeHtml(activeProject.institution || 'Unspecified')} · Generated ${new Date(
      now
    ).toLocaleString()}</p>
  <p>${escapeHtml(activeProject.description || '')}</p>
  <p class="meta">Coordinates: ${
    safeFiniteNumber(activeProject.latitude) != null && safeFiniteNumber(activeProject.longitude) != null
      ? `${safeFiniteNumber(activeProject.latitude)!.toFixed(4)}°, ${safeFiniteNumber(activeProject.longitude)!.toFixed(4)}°`
      : 'N/A'
  } · Elevation: ${safeFiniteNumber(activeProject.elevation) != null ? `${escapeHtml(safeFiniteNumber(activeProject.elevation))} m a.s.l.` : 'N/A'} · Keywords: ${escapeHtml(
      activeProject.keywords || 'None'
    )}</p>

  <h2>Cores & Matrix Summaries</h2>
  ${coreSections}

  <h2>Analysis Provenance Log</h2>
  ${logRows}

  <h2>References & Notes</h2>
  <p><strong>References:</strong> ${escapeHtml(activeProject.references || 'None listed.')}</p>
  <p><strong>Notes:</strong> ${escapeHtml(activeProject.notes || 'None.')}</p>
</body>
</html>`;

    downloadTextFile(
      `${activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-report.html`,
      html,
      'text/html'
    );
    flashNote('Downloaded standalone HTML report (printable to PDF)');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <FolderKanban className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                Project Explorer, Checkpoints & Reproducible Reports
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Active: {activeProject.name} · {activeProject.cores.length} cores ·{' '}
                {activeProject.analysisLog.length} logged analyses
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {statusNote && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Check className="w-3.5 h-3.5" />
                {statusNote}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
              aria-label="Close workspace explorer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="px-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center gap-6 overflow-x-auto">
          {(
            [
              { id: 'browser', label: 'Projects & Object Tree' },
              { id: 'metadata', label: 'Site & Study Metadata' },
              { id: 'checkpoints', label: `Checkpoints (${activeProject.checkpoints.length})` },
              { id: 'reports', label: `Provenance & Reports (${activeProject.analysisLog.length})` },
            ] as { id: ModalTab; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'browser' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Research Projects */}
              <div className="lg:col-span-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Research Projects
                  </h3>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showArchived}
                      onChange={(e) => setShowArchived(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 accent-sky-600"
                    />
                    Show archived
                  </label>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newProjectName}
                    onChange={(e) => setNewProjectName(e.target.value)}
                    placeholder="New research project title..."
                    className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onCreateProject(newProjectName.trim() || 'Untitled Research Project');
                      setNewProjectName('');
                      flashNote('Created new research project');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Create
                  </button>
                </div>

                <div className="space-y-2">
                  {visibleProjects.map((proj) => {
                    const isCurrent = proj.id === activeProject.id;
                    return (
                      <div
                        key={proj.id}
                        className={`p-3 rounded-md border transition-colors ${
                          isCurrent
                            ? 'border-sky-600 bg-sky-50/40 dark:bg-sky-950/40'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectProject(proj.id)}
                            className="text-left flex-1 min-w-0 cursor-pointer"
                          >
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {proj.name}
                              {proj.archived && (
                                <span className="ml-2 text-[11px] font-normal text-amber-700 dark:text-amber-400">
                                  (Archived)
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {proj.siteName} · {proj.cores.length} core
                              {proj.cores.length === 1 ? '' : 's'}
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              title="Duplicate project"
                              onClick={() => {
                                onDuplicateProject(proj);
                                flashNote(`Duplicated "${proj.name}"`);
                              }}
                              className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title={proj.archived ? 'Restore from archive' : 'Archive project'}
                              onClick={() =>
                                onUpdateProject({
                                  ...proj,
                                  archived: !proj.archived,
                                  updatedAt: new Date().toISOString(),
                                })
                              }
                              className="p-1 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-400 rounded cursor-pointer"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                            {projects.length > 1 && (
                              <button
                                type="button"
                                title="Delete project"
                                onClick={() => onDeleteProject(proj.id)}
                                className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right: Object Tree for Active Project */}
              <div className="lg:col-span-7 space-y-4">
                <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Database className="w-3.5 h-3.5" />
                      <span>Cores & Profiles in &quot;{activeProject.name}&quot;</span>
                      <InfoTip
                        title="Multi-Core Proxy Organization"
                        text="Add separate cores or proxy tables (e.g. XRF, isotopes, charcoal, diatoms) to the same site project, then combine them on one Stratigraphic Plot via Multi-Proxy Core Overlays."
                      />
                    </h3>
                  </div>

                  <div className="space-y-2">
                    {activeProject.cores.map((c) => {
                      const isActiveCore = c.id === activeProject.activeCoreId;
                      return (
                        <div
                          key={c.id}
                          className={`p-2.5 rounded-md border flex items-center justify-between gap-3 ${
                            isActiveCore
                              ? 'border-sky-600 bg-sky-50/40 dark:bg-sky-950/40'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateProject({
                                ...activeProject,
                                activeCoreId: c.id,
                              });
                              onJumpToView('matrix');
                              onClose();
                            }}
                            className="text-left flex-1 min-w-0 cursor-pointer"
                          >
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {c.name}{' '}
                              <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                ({c.coreCode})
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                              {c.proxyType} · {c.samples.length} levels · {c.taxa.length} taxa ·{' '}
                              {c.transformations.length} transformations
                            </div>
                          </button>
                          <span className="text-[11px] font-medium text-sky-700 dark:text-sky-400 shrink-0">
                            {isActiveCore ? 'Active Core' : 'Open'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      type="text"
                      value={newCoreName}
                      onChange={(e) => setNewCoreName(e.target.value)}
                      placeholder="New core name"
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={newCoreCode}
                      onChange={(e) => setNewCoreCode(e.target.value)}
                      placeholder="Code (e.g. LM-B)"
                      className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                    />
                    <select
                      value={newCoreProxy}
                      onChange={(e) =>
                        setNewCoreProxy(e.target.value as CoreProxyType)
                      }
                      className="px-2 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      <option value="pollen">Pollen &amp; Spores</option>
                      <option value="diatoms">Diatoms</option>
                      <option value="chironomids">Chironomids</option>
                      <option value="foraminifera">Foraminifera</option>
                      <option value="ostracods">Ostracods</option>
                      <option value="isotopes">Stable Isotopes (δ18O / δ13C)</option>
                      <option value="geochemistry">XRF / Geochemistry</option>
                      <option value="charcoal">Charcoal / Macrofossils</option>
                      <option value="multi-proxy">Multi-proxy</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleAddCore}
                      className="sm:col-span-4 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Core to Project
                    </button>
                  </div>
                </div>

                {/* Diagram Pages & Saved Reconstructions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3.5 space-y-2">
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      Diagram Pages ({activeProject.diagramPages.length})
                    </h4>
                    <div className="space-y-1.5">
                      {activeProject.diagramPages.map((pg) => (
                        <button
                          key={pg.id}
                          type="button"
                          onClick={() => {
                            onUpdateProject({
                              ...activeProject,
                              activeDiagramPageId: pg.id,
                            });
                            onJumpToView('diagram');
                            onClose();
                          }}
                          className="w-full text-left px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between cursor-pointer"
                        >
                          <span className="truncate font-medium text-slate-800 dark:text-slate-200">{pg.name}</span>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0 ml-2">
                            {pg.yAxisMode}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3.5 space-y-2">
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Bookmark className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      Saved Reconstructions ({activeProject.reconstructions.length})
                    </h4>
                    {activeProject.reconstructions.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Run a transfer function model and save a reconstruction to inspect it here.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {activeProject.reconstructions.map((rec) => (
                          <button
                            key={rec.id}
                            type="button"
                            onClick={() => {
                              onUpdateProject({
                                ...activeProject,
                                activeReconstructionId: rec.id,
                              });
                              onJumpToView('transfer');
                              onClose();
                            }}
                            className="w-full text-left px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between cursor-pointer"
                          >
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">{rec.label}</span>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0 ml-2">
                              R² {rec.r2.toFixed(2)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'metadata' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Project Title
                </label>
                <input
                  type="text"
                  value={activeProject.name}
                  onChange={(e) =>
                    onUpdateProject({
                      ...activeProject,
                      name: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Site / Locality Name
                </label>
                <input
                  type="text"
                  value={activeProject.siteName}
                  onChange={(e) =>
                    onUpdateProject({
                      ...activeProject,
                      siteName: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Researchers / Analysts
                </label>
                <input
                  type="text"
                  value={activeProject.researchers}
                  onChange={(e) =>
                    onUpdateProject({
                      ...activeProject,
                      researchers: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Institution (Optional)
                </label>
                <input
                  type="text"
                  value={activeProject.institution}
                  onChange={(e) =>
                    onUpdateProject({
                      ...activeProject,
                      institution: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-3 gap-2 md:col-span-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Latitude (°)
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    value={activeProject.latitude ?? ''}
                    onChange={(e) =>
                      onUpdateProject({
                        ...activeProject,
                        latitude: e.target.value === '' ? null : Number(e.target.value),
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Longitude (°)
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    value={activeProject.longitude ?? ''}
                    onChange={(e) =>
                      onUpdateProject({
                        ...activeProject,
                        longitude: e.target.value === '' ? null : Number(e.target.value),
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Elevation (m a.s.l.)
                  </label>
                  <input
                    type="number"
                    value={activeProject.elevation ?? ''}
                    onChange={(e) =>
                      onUpdateProject({
                        ...activeProject,
                        elevation: e.target.value === '' ? null : Number(e.target.value),
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Keywords
                </label>
                <input
                  type="text"
                  value={activeProject.keywords}
                  onChange={(e) =>
                    onUpdateProject({
                      ...activeProject,
                      keywords: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={activeProject.description}
                  onChange={(e) =>
                    onUpdateProject({
                      ...activeProject,
                      description: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Literature References
                </label>
                <textarea
                  rows={2}
                  value={activeProject.references}
                  onChange={(e) =>
                    onUpdateProject({
                      ...activeProject,
                      references: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Laboratory & Field Notes
                </label>
                <textarea
                  rows={2}
                  value={activeProject.notes}
                  onChange={(e) =>
                    onUpdateProject({
                      ...activeProject,
                      notes: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {tab === 'checkpoints' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md">
                <input
                  type="text"
                  value={checkpointLabel}
                  onChange={(e) => setCheckpointLabel(e.target.value)}
                  placeholder="Checkpoint label (e.g. Before WA-PLS calibration)"
                  className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
                />
                <button
                  type="button"
                  onClick={createCheckpoint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  Create Recovery Checkpoint
                </button>
                <InfoTip
                  title="Version Checkpoints"
                  text="Saves a complete recoverable snapshot of your entire project before major data cleaning, merges, or age-model changes."
                />
              </div>

              {activeProject.checkpoints.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                  No manual checkpoints created yet. Autosave persists every edit to your browser; create named checkpoints here before major transformations.
                </p>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800">
                  {activeProject.checkpoints.map((cp) => (
                    <div key={cp.id} className="p-3 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{cp.label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          {new Date(cp.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => restoreCheckpoint(cp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 rounded hover:bg-sky-100 dark:hover:bg-sky-900/60 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProject({
                              ...activeProject,
                              checkpoints: activeProject.checkpoints.filter((c) => c.id !== cp.id),
                            })
                          }
                          className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'reports' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <span>Portable Project Bundles & Scientific Reports</span>
                    <InfoTip
                      title="Reproducible Research Export"
                      text="Download a standalone HTML report (printable to PDF) with summary statistics, data lineage, and all logged analytical parameters."
                    />
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Export complete reproducible `.paleostrat.json` packages or standalone HTML/PDF reports containing datasets, lineage, and model summaries.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onExportBundle(activeProject);
                      flashNote('Exported .paleostrat.json reproducibility bundle');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Bundle (.json)
                  </button>
                  <button
                    type="button"
                    onClick={exportHTMLReport}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Download Research Report (.html)
                  </button>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                  Methodological Provenance Log
                </h3>
                {activeProject.analysisLog.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center border border-slate-200 dark:border-slate-800 rounded-md">
                    Actions in Age-Depth, Transfer Functions, and Ordination & Zonation automatically record parameters, quality metrics, and warnings here.
                  </p>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="text-left px-3 py-2 font-medium">Time</th>
                          <th className="text-left px-3 py-2 font-medium">Module</th>
                          <th className="text-left px-3 py-2 font-medium">Core</th>
                          <th className="text-left px-3 py-2 font-medium">Method</th>
                          <th className="text-left px-3 py-2 font-medium">Summary Metrics</th>
                          <th className="text-left px-3 py-2 font-medium">Warnings</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {activeProject.analysisLog.map((rec) => (
                          <tr key={rec.id}>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {new Date(rec.timestamp).toLocaleTimeString()}
                            </td>
                            <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">{rec.module}</td>
                            <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{rec.coreName}</td>
                            <td className="px-3 py-2 font-mono text-[11px] text-sky-700 dark:text-sky-400">
                              {rec.method}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300">
                              {Object.entries(rec.summaryMetrics)
                                .map(([k, v]) => `${k}: ${v}`)
                                .join(' · ')}
                            </td>
                            <td className="px-3 py-2 text-[11px] text-amber-700 dark:text-amber-400">
                              {rec.warnings.length > 0 ? rec.warnings.join('; ') : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
