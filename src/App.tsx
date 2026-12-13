import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FolderKanban, FolderOpen, HelpCircle, Moon, Plus, RotateCcw, Save, Sun } from 'lucide-react';
import {
  AnalysisRecord,
  CoreDataset,
  PaleoProject,
  ResearchProject,
} from './types/paleo';
import {
  createAlpineMultiProxyBenchmark,
  createBlankProject,
  createLochMareeBenchmark,
  createMarinePaleoBenchmark,
  createNordicDiatomBenchmark,
  createSeaLevelForamBenchmark,
  PRACTICE_DATASETS_META,
} from './data/benchmarks';
import { DataMatrixView } from './components/DataMatrixView';
import { StratigraphicDiagramView } from './components/StratigraphicDiagramView';
import { AgeDepthView } from './components/AgeDepthView';
import { TransferFunctionView } from './components/TransferFunctionView';
import { OrdinationZonationView } from './components/OrdinationZonationView';
import { ProjectWorkspaceModal } from './components/ProjectWorkspaceModal';
import { HelpGuideModal } from './components/HelpGuideModal';
import { PaleoStratManualModal } from './components/PaleoStratManualModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ForamLogo } from './components/ForamLogo';
import { downloadTextFile } from './utils/fileParsers';

type WorkspaceView = 'diagram' | 'matrix' | 'agedepth' | 'transfer' | 'ordination';

const STORAGE_KEY = 'paleostrat_research_v1';

function upgradeToResearchProject(raw: unknown): ResearchProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const now = new Date().toISOString();

  // Native V2 ResearchProject
  if (Array.isArray(candidate.cores) && candidate.cores.length > 0) {
    const proj = candidate as unknown as ResearchProject;
    return {
      ...proj,
      activeCoreId: proj.activeCoreId || proj.cores[0].id,
      diagramPages: Array.isArray(proj.diagramPages) && proj.diagramPages.length > 0
        ? proj.diagramPages
        : [
            {
              id: `dp_${Date.now()}`,
              name: 'Primary Diagram',
              yAxisMode: 'depth',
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
              pageSize: 'auto',
              overlayCoreIds: [],
            },
          ],
      activeDiagramPageId: proj.activeDiagramPageId || proj.diagramPages?.[0]?.id || '',
      templates: Array.isArray(proj.templates) ? proj.templates : [],
      analysisLog: Array.isArray(proj.analysisLog) ? proj.analysisLog : [],
      checkpoints: Array.isArray(proj.checkpoints) ? proj.checkpoints : [],
    };
  }

  // Legacy V1 PaleoProject bundle
  if (Array.isArray(candidate.samples) && Array.isArray(candidate.taxa)) {
    const legacy = candidate as unknown as PaleoProject;
    const coreId = `core_${Date.now()}`;
    const dpId = `dp_${Date.now()}`;
    const core: CoreDataset = {
      id: coreId,
      name: legacy.name || 'Imported Core',
      coreCode: legacy.coreCode || 'CORE-01',
      proxyType: legacy.dataType === 'diatoms' ? 'diatoms' : legacy.dataType === 'multi-proxy' ? 'multi-proxy' : 'pollen',
      taxa: legacy.taxa,
      samples: legacy.samples,
      dates: legacy.dates || [],
      lithology: legacy.lithology || [],
      zones: legacy.zones || [],
      originalSnapshot: {
        capturedAt: now,
        sourceLabel: `${legacy.name} Imported Snapshot`,
        taxa: JSON.parse(JSON.stringify(legacy.taxa)),
        samples: JSON.parse(JSON.stringify(legacy.samples)),
      },
      transformations: [],
    };
    return {
      id: legacy.id || `proj_${Date.now()}`,
      name: legacy.name || 'Imported Research Project',
      description: '',
      researchers: '',
      institution: '',
      siteName: legacy.siteName || 'Imported Site',
      latitude: legacy.latitude ?? null,
      longitude: legacy.longitude ?? null,
      elevation: legacy.elevation ?? null,
      keywords: '',
      references: '',
      notes: '',
      archived: false,
      createdAt: now,
      updatedAt: now,
      cores: [core],
      activeCoreId: coreId,
      modernEnvVars: legacy.modernEnvVars || [],
      modernSites: legacy.modernSites || [],
      reconstructions: legacy.reconstructions || [],
      activeReconstructionId: legacy.activeReconstructionId ?? null,
      diagramPages: [
        {
          id: dpId,
          name: 'Primary Diagram',
          yAxisMode: 'depth',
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
          pageSize: 'auto',
          overlayCoreIds: [],
        },
      ],
      activeDiagramPageId: dpId,
      templates: [],
      analysisLog: [],
      checkpoints: [],
    };
  }

  return null;
}

function loadInitialProjects(): { projects: ResearchProject[]; activeId: string } {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem('stratac2_research_v2') ||
      localStorage.getItem('stratac2_workspace_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.projects) && parsed.projects.length > 0) {
        const upgraded = parsed.projects
          .map(upgradeToResearchProject)
          .filter((p: ResearchProject | null): p is ResearchProject => p !== null);
        if (upgraded.length > 0) {
          const alreadySeeded = localStorage.getItem('paleostrat_rsl_seeded_v1') === '1';
          if (!alreadySeeded && !upgraded.some((p: ResearchProject) => p.id === 'sea-level-foram-benchmark')) {
            upgraded.push(createSeaLevelForamBenchmark());
            localStorage.setItem('paleostrat_rsl_seeded_v1', '1');
          }
          const marineSeeded = localStorage.getItem('paleostrat_marine_seeded_v1') === '1';
          if (!marineSeeded && !upgraded.some((p: ResearchProject) => p.id === 'marine-paleo-benchmark')) {
            upgraded.push(createMarinePaleoBenchmark());
            localStorage.setItem('paleostrat_marine_seeded_v1', '1');
          }
          return {
            projects: upgraded,
            activeId: parsed.activeId || upgraded[0].id,
          };
        }
      }
    }
  } catch {
    // Fallback to clean benchmarks
  }
  try {
    localStorage.setItem('paleostrat_rsl_seeded_v1', '1');
    localStorage.setItem('paleostrat_marine_seeded_v1', '1');
  } catch {
    // Ignore storage error
  }
  const lm = createLochMareeBenchmark();
  const nd = createNordicDiatomBenchmark();
  const sch = createAlpineMultiProxyBenchmark();
  const ns = createSeaLevelForamBenchmark();
  const mar = createMarinePaleoBenchmark();
  return { projects: [lm, nd, sch, ns, mar], activeId: lm.id };
}

export default function App() {
  const initial = useMemo(() => loadInitialProjects(), []);
  const [projects, setProjects] = useState<ResearchProject[]>(initial.projects);
  const [activeProjectId, setActiveProjectId] = useState<string>(initial.activeId);
  const [activeView, setActiveView] = useState<WorkspaceView>('diagram');
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light'
  );
  const projectFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('paleostrat_theme', theme);
    } catch {
      // Ignore storage quota errors
    }
  }, [theme]);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) ??
    projects.find((p) => !p.archived) ??
    projects[0];

  const activeCore =
    activeProject.cores.find((c) => c.id === activeProject.activeCoreId) ??
    activeProject.cores[0];

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ projects, activeId: activeProject.id })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [projects, activeProject.id]);

  const updateActiveProject = (updated: ResearchProject) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const updateActiveCore = (updatedCore: CoreDataset) => {
    updateActiveProject({
      ...activeProject,
      updatedAt: new Date().toISOString(),
      cores: activeProject.cores.map((c) => (c.id === updatedCore.id ? updatedCore : c)),
    });
  };

  const handleLogAnalysis = (
    entry: Omit<AnalysisRecord, 'id' | 'timestamp' | 'coreId' | 'coreName'>
  ) => {
    const record: AnalysisRecord = {
      ...entry,
      id: `ana_${Date.now()}`,
      timestamp: new Date().toISOString(),
      coreId: activeCore.id,
      coreName: `${activeCore.name} (${activeCore.coreCode})`,
    };
    updateActiveProject({
      ...activeProject,
      updatedAt: record.timestamp,
      analysisLog: [record, ...activeProject.analysisLog].slice(0, 100),
    });
  };

  const handleExportBundle = (proj: ResearchProject = activeProject) => {
    const slug = (proj.name || 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadTextFile(
      `${slug}.paleostrat.json`,
      JSON.stringify(proj, null, 2),
      'application/json'
    );
  };

  const handleLoadProjectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const upgraded = upgradeToResearchProject(parsed);
        if (upgraded) {
          const imported: ResearchProject = {
            ...upgraded,
            id: `imported_${Date.now()}`,
            archived: false,
          };
          setProjects((prev) => [...prev, imported]);
          setActiveProjectId(imported.id);
        }
      } catch {
        // Ignore malformed JSON
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCreateProject = (name?: string) => {
    const blank = createBlankProject(name);
    setProjects((prev) => [...prev, blank]);
    setActiveProjectId(blank.id);
    setActiveView('matrix');
  };

  const handleDuplicateProject = (source: ResearchProject) => {
    const now = new Date().toISOString();
    const copy: ResearchProject = {
      ...JSON.parse(JSON.stringify(source)),
      id: `proj_${Date.now()}`,
      name: `${source.name} (Copy)`,
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    setProjects((prev) => [...prev, copy]);
    setActiveProjectId(copy.id);
  };

  const handleDeleteProject = (id: string) => {
    setProjects((prev) => {
      const remaining = prev.filter((p) => p.id !== id);
      if (remaining.length === 0) {
        const fallback = createBlankProject();
        setActiveProjectId(fallback.id);
        return [fallback];
      }
      if (activeProjectId === id) {
        setActiveProjectId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleResetDefaults = () => {
    const lm = createLochMareeBenchmark();
    const nd = createNordicDiatomBenchmark();
    const sch = createAlpineMultiProxyBenchmark();
    const ns = createSeaLevelForamBenchmark();
    const mar = createMarinePaleoBenchmark();
    setProjects([lm, nd, sch, ns, mar]);
    setActiveProjectId(lm.id);
  };

  const handleLoadPracticeProject = (
    projectId: string,
    targetView: WorkspaceView = 'diagram'
  ) => {
    const existing = projects.find((p) => p.id === projectId);
    if (existing) {
      if (existing.archived) {
        setProjects((prev) =>
          prev.map((p) => (p.id === projectId ? { ...p, archived: false } : p))
        );
      }
      setActiveProjectId(existing.id);
      setActiveView(targetView);
      return;
    }
    const meta = PRACTICE_DATASETS_META.find((m) => m.projectId === projectId);
    if (meta) {
      const fresh = meta.create();
      setProjects((prev) => [...prev, fresh]);
      setActiveProjectId(fresh.id);
      setActiveView(targetView);
    }
  };

  const navItems: { id: WorkspaceView; label: string }[] = [
    { id: 'matrix', label: 'Data Matrix' },
    { id: 'diagram', label: 'Stratigraphic Plot' },
    { id: 'agedepth', label: 'Age-Depth' },
    { id: 'transfer', label: 'Reconstructions' },
    { id: 'ordination', label: 'Ordination & Zones' },
  ];

  const nonArchivedProjects = projects.filter((p) => !p.archived || p.id === activeProject.id);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* 3-Zone Top Bar Contract */}
      <header className="no-print sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 h-14 flex items-center justify-between gap-8">
        {/* Zone 1: Foraminifera doodle logo + wordmark */}
        <button
          type="button"
          onClick={() => setActiveView('diagram')}
          className="inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ForamLogo className="w-8 h-8 shrink-0" />
          <span className="flex flex-col">
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-tight">
              PaleoStrat
            </span>
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 leading-none tracking-normal">
              by T.R Pillay
            </span>
          </span>
        </button>

        {/* Zone 2: 5 concise single-line text links */}
        <nav className="flex items-center gap-6 overflow-x-auto h-full">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-sky-600 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => handleExportBundle(activeProject)}
            title="Export complete portable .paleostrat.json project bundle"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded-md hover:bg-slate-800 dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save Bundle
          </button>
        </div>
      </header>

      {/* Workspace Dataset & Cross-Platform Toolbar (below header) */}
      <div className="no-print bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="project-select" className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Project
            </label>
            <select
              id="project-select"
              value={activeProject.id}
              onChange={(e) => setActiveProjectId(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              {nonArchivedProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="core-select" className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Core
            </label>
            <select
              id="core-select"
              value={activeCore.id}
              onChange={(e) =>
                updateActiveProject({
                  ...activeProject,
                  activeCoreId: e.target.value,
                })
              }
              className="px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              {activeProject.cores.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.coreCode})
                </option>
              ))}
            </select>
          </div>

          <div className="hidden xl:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{activeProject.siteName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{activeCore.samples.length} levels</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{activeCore.taxa.length} taxa</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {activeProject.modernSites.length} modern sites
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setExplorerOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 rounded-md hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderKanban className="w-3.5 h-3.5" />
            Projects &amp; Reports
          </button>

          <input
            ref={projectFileRef}
            type="file"
            accept=".json,.paleostrat.json,.stratac2.json"
            onChange={handleLoadProjectFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => projectFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Open Bundle
          </button>
          <button
            type="button"
            onClick={() => handleCreateProject()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Project
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            title="Restore default benchmark datasets"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 bg-white dark:bg-slate-800 border border-sky-200 dark:border-sky-800 rounded-md hover:bg-sky-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Quick Guide
          </button>
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-teal-700 dark:text-teal-300 bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded-md hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Manual &amp; Datasets
          </button>
          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-amber-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
          <PWAInstallButton />
        </div>
      </div>

      {/* Main Workbench Stage */}
      <main className="flex-1 p-4 lg:p-6 max-w-[1680px] w-full mx-auto flex flex-col min-h-0">
        {activeView === 'matrix' && (
          <DataMatrixView
            project={activeProject}
            core={activeCore}
            onUpdateCore={updateActiveCore}
            onUpdateProject={updateActiveProject}
          />
        )}
        {activeView === 'diagram' && (
          <StratigraphicDiagramView
            project={activeProject}
            core={activeCore}
            onUpdateCore={updateActiveCore}
            onUpdateProject={updateActiveProject}
          />
        )}
        {activeView === 'agedepth' && (
          <AgeDepthView
            project={activeProject}
            core={activeCore}
            onUpdateCore={updateActiveCore}
            onLogAnalysis={handleLogAnalysis}
          />
        )}
        {activeView === 'transfer' && (
          <TransferFunctionView
            project={activeProject}
            core={activeCore}
            onUpdateProject={updateActiveProject}
            onLogAnalysis={handleLogAnalysis}
          />
        )}
        {activeView === 'ordination' && (
          <OrdinationZonationView
            core={activeCore}
            onUpdateCore={updateActiveCore}
            onLogAnalysis={handleLogAnalysis}
          />
        )}
      </main>

      <ProjectWorkspaceModal
        open={explorerOpen}
        onClose={() => setExplorerOpen(false)}
        projects={projects}
        activeProject={activeProject}
        onSelectProject={(id) => setActiveProjectId(id)}
        onUpdateProject={updateActiveProject}
        onCreateProject={handleCreateProject}
        onDuplicateProject={handleDuplicateProject}
        onDeleteProject={handleDeleteProject}
        onExportBundle={handleExportBundle}
        onJumpToView={(v) => setActiveView(v)}
      />

      <HelpGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onOpenManual={() => setManualOpen(true)}
      />

      <PaleoStratManualModal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        projects={projects}
        onLoadPracticeProject={handleLoadPracticeProject}
      />

      <OfflineIndicator />

      <footer className="no-print border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-2 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span>
            <strong className="font-semibold text-slate-700 dark:text-slate-200">PaleoStrat</strong> by T.R Pillay · MIT License
          </span>
          <span aria-hidden="true">·</span>
          <a
            href="https://doi.org/10.5281/zenodo.25155495"
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-sky-700 dark:text-sky-400 hover:underline"
          >
            DOI: 10.5281/zenodo.25155495
          </a>
        </span>
        <span>
          All statistical, chronological, and stratigraphic computations run locally in your browser.
        </span>
      </footer>
    </div>
  );
}
