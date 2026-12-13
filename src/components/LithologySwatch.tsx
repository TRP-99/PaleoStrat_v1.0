import React from 'react';
import { LithologyType } from '../types/paleo';

export interface LithologyMeta {
  value: LithologyType;
  label: string;
  troelsSmith: string;
  description: string;
}

export const LITHOLOGY_CATALOG: LithologyMeta[] = [
  {
    value: 'peat',
    label: 'Sphagnum / Fibrous Peat',
    troelsSmith: 'Tb / Th',
    description: 'Fibrous mire peat with bryophyte/herbaceous rootlets',
  },
  {
    value: 'gyttja',
    label: 'Organic Gyttja',
    troelsSmith: 'Ld',
    description: 'Fine lacustrine organic detritus mud',
  },
  {
    value: 'lake_mud',
    label: 'Humified Lake Mud / Fen',
    troelsSmith: 'Ld / Dh',
    description: 'Dark humified fen or coarse detritus mud',
  },
  {
    value: 'clay',
    label: 'Silty Clay / Lacustrine Clay',
    troelsSmith: 'As',
    description: 'Fine minerogenic clay (horizontal laminations)',
  },
  {
    value: 'silt',
    label: 'Silt',
    troelsSmith: 'Ag',
    description: 'Coarse minerogenic silt with fine grains',
  },
  {
    value: 'sand',
    label: 'Sand',
    troelsSmith: 'Ga / Gs',
    description: 'Coarse clastic sand grains',
  },
  {
    value: 'marl',
    label: 'Calcareous Marl',
    troelsSmith: 'Lc',
    description: 'Carbonate-rich lacustrine marl',
  },
  {
    value: 'till',
    label: 'Glacial Till / Basal Gravel',
    troelsSmith: 'Gg / Diamict',
    description: 'Poorly sorted basal gravel, clasts, or till',
  },
  {
    value: 'tephra',
    label: 'Tephra / Volcanic Ash',
    troelsSmith: 'Asg / Glass',
    description: 'Isochronous volcanic ash layer with vesicular glass shards',
  },
  {
    value: 'sapropel',
    label: 'Varved Gyttja / Sapropel',
    troelsSmith: 'Ld / Lam.',
    description: 'Dark anoxic finely laminated sapropel or varved mud',
  },
];

/**
 * Shared SVG pattern definitions matching Troels-Smith stratigraphic conventions.
 * Use a unique prefix when rendering outside the main diagram SVG to avoid duplicate IDs.
 */
export const LithologyPatternDefs: React.FC<{ prefix?: string }> = ({ prefix = 'lith-' }) => (
  <defs>
    <pattern id={`${prefix}peat`} width="12" height="12" patternUnits="userSpaceOnUse">
      <rect width="12" height="12" fill="#f5ebe0" />
      <path d="M2 4 h5 M7 9 h4 M4 2 v3 M9 6 v3" stroke="#5c4033" strokeWidth="1.2" />
    </pattern>
    <pattern id={`${prefix}gyttja`} width="14" height="10" patternUnits="userSpaceOnUse">
      <rect width="14" height="10" fill="#ecead8" />
      <path d="M1 3 c2-1.5 4-1.5 6 0 M7 8 c2-1.5 4-1.5 6 0" stroke="#525244" strokeWidth="1" fill="none" />
    </pattern>
    <pattern id={`${prefix}lake_mud`} width="12" height="12" patternUnits="userSpaceOnUse">
      <rect width="12" height="12" fill="#e6e4d5" />
      <line x1="0" y1="4" x2="12" y2="4" stroke="#6b705c" strokeWidth="0.9" strokeDasharray="4 2" />
      <line x1="0" y1="9" x2="12" y2="9" stroke="#6b705c" strokeWidth="0.9" strokeDasharray="3 3" />
    </pattern>
    <pattern id={`${prefix}clay`} width="12" height="8" patternUnits="userSpaceOnUse">
      <rect width="12" height="8" fill="#dbe4ee" />
      <line x1="0" y1="4" x2="12" y2="4" stroke="#64748b" strokeWidth="0.8" />
    </pattern>
    <pattern id={`${prefix}silt`} width="10" height="10" patternUnits="userSpaceOnUse">
      <rect width="10" height="10" fill="#eef2f6" />
      <circle cx="3" cy="3" r="0.8" fill="#64748b" />
      <circle cx="8" cy="7" r="0.8" fill="#64748b" />
      <line x1="0" y1="9" x2="10" y2="9" stroke="#94a3b8" strokeWidth="0.7" strokeDasharray="2 2" />
    </pattern>
    <pattern id={`${prefix}sand`} width="10" height="10" patternUnits="userSpaceOnUse">
      <rect width="10" height="10" fill="#fef3c7" />
      <circle cx="2.5" cy="2.5" r="0.9" fill="#92400e" />
      <circle cx="7.5" cy="6.5" r="0.9" fill="#92400e" />
      <circle cx="4.5" cy="8.5" r="0.7" fill="#92400e" />
    </pattern>
    <pattern id={`${prefix}marl`} width="16" height="10" patternUnits="userSpaceOnUse">
      <rect width="16" height="10" fill="#f1f5f9" />
      <path d="M0 5 h16 M8 0 v5 M0 5 v5" stroke="#64748b" strokeWidth="0.8" />
    </pattern>
    <pattern id={`${prefix}till`} width="16" height="16" patternUnits="userSpaceOnUse">
      <rect width="16" height="16" fill="#cbd5e1" />
      <polygon points="3,4 6,2 7,6" fill="#475569" />
      <polygon points="10,11 14,9 13,14" fill="#475569" />
      <circle cx="12" cy="4" r="1" fill="#334155" />
    </pattern>
    <pattern id={`${prefix}tephra`} width="14" height="14" patternUnits="userSpaceOnUse">
      <rect width="14" height="14" fill="#f8fafc" />
      <path d="M2 5 L4 2 L6 5 M8 11 L10 8 L12 11" fill="none" stroke="#334155" strokeWidth="1" />
      <circle cx="11" cy="4" r="0.8" fill="#475569" />
      <circle cx="4" cy="11" r="0.8" fill="#475569" />
    </pattern>
    <pattern id={`${prefix}sapropel`} width="14" height="10" patternUnits="userSpaceOnUse">
      <rect width="14" height="10" fill="#cbd5e1" />
      <line x1="0" y1="2" x2="14" y2="2" stroke="#1e293b" strokeWidth="1.2" />
      <line x1="0" y1="5" x2="14" y2="5" stroke="#475569" strokeWidth="0.9" />
      <line x1="0" y1="8" x2="14" y2="8" stroke="#1e293b" strokeWidth="1.2" />
    </pattern>
  </defs>
);

export const LithologySwatch: React.FC<{
  type: LithologyType;
  width?: number;
  height?: number;
  className?: string;
}> = ({ type, width = 36, height = 24, className = '' }) => {
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const prefix = `sw_${uid}_`;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={`shrink-0 rounded-xs border border-slate-400 dark:border-slate-600 ${className}`}
      aria-label={`${type} lithology symbol preview`}
    >
      <LithologyPatternDefs prefix={prefix} />
      <rect width={width} height={height} fill={`url(#${prefix}${type})`} />
    </svg>
  );
};

export const LithologyLegendPalette: React.FC<{
  selected?: LithologyType;
  onSelect?: (type: LithologyType) => void;
}> = ({ selected, onSelect }) => {
  return (
    <div className="bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-md p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Lithology Symbol Reference &amp; Core Logging Instructions
          </h4>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
            Enter contiguous <strong>Top</strong> and <strong>Bottom</strong> depths (cm from sediment surface) without gaps or overlaps. Choose the matching Troels-Smith sediment symbol below—previews render identically in the Stratigraphic Plot Lithology column.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {LITHOLOGY_CATALOG.map((item) => {
          const isSelected = selected === item.value;
          return (
            <div
              key={item.value}
              onClick={onSelect ? () => onSelect(item.value) : undefined}
              className={`flex items-center gap-2.5 p-2 rounded border bg-white dark:bg-slate-950 ${
                onSelect ? 'cursor-pointer hover:border-sky-400 dark:hover:border-sky-500' : ''
              } ${
                isSelected
                  ? 'border-sky-600 ring-1 ring-sky-500'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
              title={item.description}
            >
              <LithologySwatch type={item.value} width={34} height={24} />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                  {item.label}
                </div>
                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  TS: {item.troelsSmith}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
