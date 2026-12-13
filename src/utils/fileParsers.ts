import * as XLSX from 'xlsx';
import {
  CoreDataset,
  CoreSample,
  ModernSite,
  ResearchProject,
  TaxonGroup,
  TaxonMeta,
} from '../types/paleo';
import { GROUP_COLORS } from '../data/benchmarks';

export interface ParseOptions {
  delimiter?: 'auto' | ',' | '\t' | ';' | ' ';
  decimalSeparator?: '.' | ',';
  missingTokens?: string[];
  structure?: 'auto' | 'wide' | 'long';
}

export type CoreColRole = 'depth' | 'age' | 'volume' | 'spike' | 'loi' | 'taxon' | 'ignore';
export type ModernColRole = 'site' | 'env' | 'taxon' | 'ignore';

export interface CoreColumnMappingItem {
  colIndex: number;
  header: string;
  role: CoreColRole;
  group: TaxonGroup;
}

export interface ModernColumnMappingItem {
  colIndex: number;
  header: string;
  role: ModernColRole;
}

export function parseDelimitedText(text: string, opts: ParseOptions = {}): string[][] {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0 && !l.trim().startsWith('#'));
  if (lines.length === 0) return [];

  let delim: string = opts.delimiter && opts.delimiter !== 'auto' ? opts.delimiter : ',';
  if (!opts.delimiter || opts.delimiter === 'auto') {
    const first = lines[0];
    const tabCount = (first.match(/\t/g) || []).length;
    const commaCount = (first.match(/,/g) || []).length;
    const semiCount = (first.match(/;/g) || []).length;
    const spaceCount = (first.trim().match(/\s{2,}/g) || []).length;
    if (tabCount >= commaCount && tabCount >= semiCount && tabCount > 0) delim = '\t';
    else if (semiCount > commaCount) delim = ';';
    else if (commaCount === 0 && semiCount === 0 && tabCount === 0 && spaceCount > 0) delim = ' ';
    else delim = ',';
  }

  if (delim === ' ') {
    return lines.map((line) => line.trim().split(/\s+/));
  }

  return lines.map((line) => {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  });
}

export function readWorkbookFile(buffer: ArrayBuffer): {
  sheetNames: string[];
  getSheetGrid: (name: string) => string[][];
} {
  const wb = XLSX.read(buffer, { type: 'array' });
  return {
    sheetNames: wb.SheetNames,
    getSheetGrid: (name: string) => {
      const ws = wb.Sheets[name];
      if (!ws) return [];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      return rows
        .map((r) => r.map((cell) => String(cell ?? '').trim()))
        .filter((r) => r.some((c) => c.length > 0));
    },
  };
}

function parseNumericCell(
  raw: string | undefined,
  decimalSeparator: '.' | ',',
  missingSet: Set<string>
): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (trimmed === '' || missingSet.has(trimmed.toLowerCase())) return null;
  const normalized = decimalSeparator === ',' ? trimmed.replace(',', '.') : trimmed;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function guessTaxonGroup(name: string, proxyType?: CoreDataset['proxyType']): TaxonGroup {
  const lower = name.toLowerCase();
  if (/d18o|d13c|δ18|δ13|ti\/ca|rb\/sr|k\/ti|ca\/ti|bsi|toc|tic|loi|ms_|magnetic|xrf|c\/n|cn_ratio/.test(lower)) {
    return 'Geochemistry';
  }
  if (/charcoal|char_|macrochar|microchar/.test(lower)) return 'Charcoal';
  if (/chironom|tanytars|micropsectra|orthoclad|cricotopus|procladius|sergentia|heterotrissocladius|pseudodiamesa|corynocera|dicrotendipes/.test(lower)) {
    return 'Chironomids';
  }
  if (/globigerin|elphidium|ammonia|cibicidoides|uvigerina|bolivina|foram|cassidulina|miliolid|trochammina|jadammina|miliammina|tiphotrocha|arenoparrella|haplophragmoides/.test(lower)) {
    return 'Foraminifera';
  }
  if (/candona|cytherissa|limnocythere|ostracod|ilyocypris|darwinula/.test(lower)) {
    return 'Ostracods';
  }
  if (/difflugia|nebel|hyalosphenia|centropyxis|assulina|archerella|arcell|amoeb/.test(lower)) {
    return 'Testate Amoebae';
  }
  if (/bosmina|daphnia|chydorus|alon|cladocer/.test(lower)) {
    return 'Cladocera';
  }
  if (/macro|seed|needle|budscale|fruit|nutlet/.test(lower)) {
    return 'Macrofossils';
  }
  if (/betula|pinus|quercus|ulmus|alnus|fagus|picea|abies|fraxinus|tilia|carpinus/.test(lower)) return 'Trees';
  if (/corylus|salix|calluna|empetrum|ericaceae|juniperus|myrica/.test(lower)) return 'Shrubs';
  if (/sphagnum|pteridium|polypodium|filicales|equisetum|lycopodium/.test(lower)) return 'Spores';
  if (/potamogeton|nymphaea|myriophyllum|typha|sparganium/.test(lower)) return 'Aquatics';
  if (/tabellaria|frustulia|eunotia|cyclotella|navicula|aulacoseira|fragilaria|staurosira|asterionella|stephanodiscus|achnanthidium|pinnularia|brachysira/.test(lower)) {
    return 'Diatoms';
  }

  if (proxyType === 'diatoms') return 'Diatoms';
  if (proxyType === 'chironomids') return 'Chironomids';
  if (proxyType === 'foraminifera') return 'Foraminifera';
  if (proxyType === 'ostracods') return 'Ostracods';
  if (proxyType === 'isotopes' || proxyType === 'geochemistry') return 'Geochemistry';
  if (proxyType === 'charcoal') return 'Charcoal';
  return 'Herbs';
}

function defaultUnitForGroup(group: TaxonGroup, name: string): string {
  const lower = name.toLowerCase();
  if (group === 'Geochemistry') {
    if (/d18o|d13c|δ18|δ13/.test(lower)) return '‰ VPDB';
    if (/loi|bsi|toc|tic|%/.test(lower)) return '%';
    if (/ms|magnetic/.test(lower)) return 'SI×10⁻⁵';
    return 'ratio/val';
  }
  if (group === 'Charcoal') return 'frag/cm³';
  if (group === 'Diatoms' || group === 'Ostracods') return 'valves';
  if (group === 'Chironomids') return 'head capsules';
  if (group === 'Foraminifera') return 'tests';
  if (group === 'Testate Amoebae') return 'tests';
  if (group === 'Cladocera') return 'remains';
  if (group === 'Macrofossils') return 'specimens';
  return 'grains';
}

export function detectGridStructure(grid: string[][]): 'wide' | 'long' {
  if (grid.length < 2) return 'wide';
  const headers = grid[0].map((h) => h.toLowerCase());
  const hasLongCols =
    headers.length <= 5 &&
    headers.some((h) => /taxon|species|variable|proxy/.test(h)) &&
    headers.some((h) => /val|count|abund|pct/.test(h));
  return hasLongCols ? 'long' : 'wide';
}

/**
 * DAT-001 / DAT-002 / DAT-004 / DAT-006: Import parsed grid (wide matrix OR long/normalized records) preserving NA vs 0.
 */
export function importCoreFromGrid(
  grid: string[][],
  proxyType: CoreDataset['proxyType'],
  opts: ParseOptions = {}
): {
  taxa: TaxonMeta[];
  samples: CoreSample[];
  detectedStructure: 'wide' | 'long';
  issues: string[];
} | null {
  if (grid.length < 2) return null;
  const dec = opts.decimalSeparator ?? '.';
  const missingTokens = (opts.missingTokens ?? ['na', 'n/a', 'null', '-999', '-9999', 'nan']).map((t) =>
    t.toLowerCase()
  );
  const missingSet = new Set(missingTokens);
  const structure =
    opts.structure && opts.structure !== 'auto' ? opts.structure : detectGridStructure(grid);
  const issues: string[] = [];

  if (structure === 'long') {
    const headers = grid[0];
    let depthIdx = headers.findIndex((h) => /depth|sample/i.test(h));
    if (depthIdx === -1) depthIdx = 0;
    let taxonIdx = headers.findIndex((h) => /taxon|species|variable|proxy/i.test(h));
    if (taxonIdx === -1) taxonIdx = 1;
    let valIdx = headers.findIndex((h) => /val|count|abund|pct/i.test(h));
    if (valIdx === -1) valIdx = 2;
    const ageIdx = headers.findIndex((h) => /age|cal/i.test(h));

    const taxonMap = new Map<string, TaxonMeta>();
    const sampleMap = new Map<number, CoreSample>();

    for (let r = 1; r < grid.length; r++) {
      const row = grid[r];
      const depth = parseNumericCell(row[depthIdx], dec, missingSet);
      const tName = row[taxonIdx]?.trim();
      if (depth === null || !tName) {
        issues.push(`Skipped row ${r + 1}: missing depth or taxon name.`);
        continue;
      }

      if (!taxonMap.has(tName)) {
        const group = guessTaxonGroup(tName, proxyType);
        const isMeas = group === 'Geochemistry';
        taxonMap.set(tName, {
          id: `tx_${taxonMap.size}_${tName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`,
          code: tName.slice(0, 4).toUpperCase(),
          name: tName,
          group,
          unit: defaultUnitForGroup(group, tName),
          color: GROUP_COLORS[group],
          includeInSum: !isMeas && group !== 'Spores' && group !== 'Aquatics' && group !== 'Charcoal' && group !== 'Macrofossils',
          showInDiagram: true,
          exaggeration: 1,
          plotStyle: isMeas ? 'line' : group === 'Charcoal' ? 'bar' : 'silhouette',
          lineWidth: isMeas ? 1.5 : 1.2,
        });
      }

      if (!sampleMap.has(depth)) {
        const ageVal = ageIdx >= 0 ? parseNumericCell(row[ageIdx], dec, missingSet) : null;
        sampleMap.set(depth, {
          id: `imp_l_${sampleMap.size}`,
          depth,
          age: ageVal,
          volume: 1.0,
          exoticSpike: 50,
          exoticAdded: 18583,
          loi: null,
          counts: {},
        });
      }
      const s = sampleMap.get(depth)!;
      const t = taxonMap.get(tName)!;
      s.counts[t.id] = parseNumericCell(row[valIdx], dec, missingSet);
    }

    const taxa = Array.from(taxonMap.values());
    const samples = Array.from(sampleMap.values()).sort((a, b) => a.depth - b.depth);
    if (samples.length === 0 || taxa.length === 0) return null;
    // Mark unrecorded taxon-sample cells as missing (null) rather than silently 0
    for (const s of samples) {
      for (const t of taxa) {
        if (!(t.id in s.counts)) s.counts[t.id] = null;
      }
    }
    return { taxa, samples, detectedStructure: 'long', issues };
  }

  // Wide Matrix
  const headers = grid[0];
  let depthIdx = headers.findIndex((h) => /^depth/i.test(h));
  if (depthIdx === -1) depthIdx = 0;
  const ageIdx = headers.findIndex((h) => /^(age|cal.*age|yr.*bp)/i.test(h));
  const volIdx = headers.findIndex((h) => /^vol/i.test(h));
  const spikeIdx = headers.findIndex((h) => /^(spike|exotic|lycopodium)/i.test(h));
  const loiIdx = headers.findIndex((h) => /^loi/i.test(h));

  const reserved = new Set([depthIdx, ageIdx, volIdx, spikeIdx, loiIdx].filter((i) => i >= 0));
  const taxaIndices: number[] = [];
  for (let c = 0; c < headers.length; c++) {
    if (!reserved.has(c) && headers[c].length > 0) taxaIndices.push(c);
  }

  const taxa: TaxonMeta[] = taxaIndices.map((cIdx, idx) => {
    const name = headers[cIdx];
    const group = guessTaxonGroup(name, proxyType);
    const isMeas = group === 'Geochemistry';
    return {
      id: `tx_${idx}_${name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`,
      code: name.slice(0, 4).toUpperCase(),
      name,
      group,
      unit: defaultUnitForGroup(group, name),
      color: GROUP_COLORS[group],
      includeInSum: !isMeas && group !== 'Spores' && group !== 'Aquatics' && group !== 'Charcoal' && group !== 'Macrofossils',
      showInDiagram: true,
      exaggeration: 1,
      plotStyle: isMeas ? 'line' : group === 'Charcoal' ? 'bar' : 'silhouette',
      lineWidth: isMeas ? 1.5 : 1.2,
    };
  });

  const samples: CoreSample[] = [];
  for (let r = 1; r < grid.length; r++) {
    const row = grid[r];
    const depth = parseNumericCell(row[depthIdx], dec, missingSet);
    if (depth === null) {
      issues.push(`Row ${r + 1} skipped: non-numeric depth "${row[depthIdx] ?? ''}".`);
      continue;
    }

    const age = ageIdx >= 0 ? parseNumericCell(row[ageIdx], dec, missingSet) : null;
    const volume = (volIdx >= 0 ? parseNumericCell(row[volIdx], dec, missingSet) : null) ?? 1.0;
    const exoticSpike = (spikeIdx >= 0 ? parseNumericCell(row[spikeIdx], dec, missingSet) : null) ?? 50;
    const loi = loiIdx >= 0 ? parseNumericCell(row[loiIdx], dec, missingSet) : null;

    const counts: Record<string, number | null> = {};
    taxaIndices.forEach((cIdx, idx) => {
      counts[taxa[idx].id] = parseNumericCell(row[cIdx], dec, missingSet);
    });

    samples.push({
      id: `imp_s_${r}`,
      depth,
      age,
      volume,
      exoticSpike,
      exoticAdded: 18583,
      loi,
      counts,
    });
  }

  if (samples.length === 0 || taxa.length === 0) return null;
  samples.sort((a, b) => a.depth - b.depth);
  return { taxa, samples, detectedStructure: 'wide', issues };
}

export function inferCoreColumnMappings(
  headers: string[],
  proxyType: CoreDataset['proxyType']
): CoreColumnMappingItem[] {
  let depthAssigned = false;
  return headers.map((rawHeader, colIndex) => {
    const header = rawHeader.trim() || `Col_${colIndex + 1}`;
    const lower = header.toLowerCase();
    let role: CoreColRole = 'taxon';
    if (!depthAssigned && (/^depth/i.test(lower) || lower === 'cm' || /^z\b/i.test(lower))) {
      role = 'depth';
      depthAssigned = true;
    } else if (/^(age|cal.*age|yr.*bp|cal_bp)/i.test(lower)) {
      role = 'age';
    } else if (/^vol/i.test(lower)) {
      role = 'volume';
    } else if (/^(spike|exotic|lycopodium)/i.test(lower)) {
      role = 'spike';
    } else if (/^loi/i.test(lower)) {
      role = 'loi';
    } else if (/^(sample|id|core|notes?|comments?|lab)/i.test(lower)) {
      role = 'ignore';
    }
    return {
      colIndex,
      header,
      role,
      group: guessTaxonGroup(header, proxyType),
    };
  });
}

export function importCoreWithMapping(
  grid: string[][],
  headerRowIdx: number,
  mappings: CoreColumnMappingItem[],
  opts: ParseOptions = {}
): {
  taxa: TaxonMeta[];
  samples: CoreSample[];
  issues: string[];
} | null {
  if (grid.length <= headerRowIdx + 1) return null;
  const dec = opts.decimalSeparator ?? '.';
  const missingTokens = (opts.missingTokens ?? ['na', 'n/a', 'null', '-999', '-9999', 'nan']).map((t) =>
    t.toLowerCase()
  );
  const missingSet = new Set(missingTokens);
  const issues: string[] = [];

  const depthCol = mappings.find((m) => m.role === 'depth')?.colIndex ?? -1;
  if (depthCol < 0) return null;

  const ageCol = mappings.find((m) => m.role === 'age')?.colIndex ?? -1;
  const volCol = mappings.find((m) => m.role === 'volume')?.colIndex ?? -1;
  const spikeCol = mappings.find((m) => m.role === 'spike')?.colIndex ?? -1;
  const loiCol = mappings.find((m) => m.role === 'loi')?.colIndex ?? -1;
  const taxonCols = mappings.filter((m) => m.role === 'taxon');
  if (taxonCols.length === 0) return null;

  const taxa: TaxonMeta[] = taxonCols.map((m, idx) => {
    const isMeas = m.group === 'Geochemistry';
    return {
      id: `tx_${idx}_${m.header.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`,
      code: m.header.slice(0, 4).toUpperCase(),
      name: m.header,
      group: m.group,
      unit: defaultUnitForGroup(m.group, m.header),
      color: GROUP_COLORS[m.group],
      includeInSum:
        !isMeas &&
        m.group !== 'Spores' &&
        m.group !== 'Aquatics' &&
        m.group !== 'Charcoal' &&
        m.group !== 'Macrofossils',
      showInDiagram: true,
      exaggeration: 1,
      plotStyle: isMeas ? 'line' : m.group === 'Charcoal' ? 'bar' : 'silhouette',
      lineWidth: isMeas ? 1.5 : 1.2,
    };
  });

  const samples: CoreSample[] = [];
  for (let r = headerRowIdx + 1; r < grid.length; r++) {
    const row = grid[r];
    const depth = parseNumericCell(row[depthCol], dec, missingSet);
    if (depth === null) {
      issues.push(`Row ${r + 1} skipped: non-numeric depth "${row[depthCol] ?? ''}".`);
      continue;
    }
    const age = ageCol >= 0 ? parseNumericCell(row[ageCol], dec, missingSet) : null;
    const volume = (volCol >= 0 ? parseNumericCell(row[volCol], dec, missingSet) : null) ?? 1.0;
    const exoticSpike = (spikeCol >= 0 ? parseNumericCell(row[spikeCol], dec, missingSet) : null) ?? 50;
    const loi = loiCol >= 0 ? parseNumericCell(row[loiCol], dec, missingSet) : null;

    const counts: Record<string, number | null> = {};
    taxonCols.forEach((m, idx) => {
      counts[taxa[idx].id] = parseNumericCell(row[m.colIndex], dec, missingSet);
    });

    samples.push({
      id: `imp_s_${r}`,
      depth,
      age,
      volume,
      exoticSpike,
      exoticAdded: 18583,
      loi,
      counts,
    });
  }

  if (samples.length === 0) return null;
  samples.sort((a, b) => a.depth - b.depth);
  return { taxa, samples, issues };
}

export function inferModernColumnMappings(
  headers: string[],
  defaultEnvCount: number = 1
): ModernColumnMappingItem[] {
  let siteAssigned = false;
  let envAssigned = 0;
  return headers.map((rawHeader, colIndex) => {
    const header = rawHeader.trim() || `Col_${colIndex + 1}`;
    const lower = header.toLowerCase();
    let role: ModernColRole = 'taxon';
    if (!siteAssigned && (colIndex === 0 || /site|lake|station|sample|id/i.test(lower))) {
      role = 'site';
      siteAssigned = true;
    } else if (/^(lat|lon|long|elev|notes?|region)/i.test(lower)) {
      role = 'ignore';
    } else if (
      envAssigned < defaultEnvCount ||
      /^(ph|tjul|temp|salin|water|wtd|tp|tn|cond|sst)/i.test(lower)
    ) {
      role = 'env';
      envAssigned++;
    }
    return { colIndex, header, role };
  });
}

export function importModernSetWithMapping(
  grid: string[][],
  headerRowIdx: number,
  mappings: ModernColumnMappingItem[],
  opts: ParseOptions = {}
): { modernEnvVars: { key: string; label: string; unit: string }[]; modernSites: ModernSite[] } | null {
  if (grid.length <= headerRowIdx + 2) return null;
  const dec = opts.decimalSeparator ?? '.';
  const missingSet = new Set(['na', 'n/a', 'null', '-999', '-9999', 'nan']);

  const siteCol = mappings.find((m) => m.role === 'site')?.colIndex ?? -1;
  const envCols = mappings.filter((m) => m.role === 'env');
  const taxonCols = mappings.filter((m) => m.role === 'taxon');
  if (siteCol < 0 || envCols.length === 0 || taxonCols.length === 0) return null;

  const modernEnvVars = envCols.map((m) => ({
    key: m.header,
    label: m.header,
    unit: '',
  }));

  const modernSites: ModernSite[] = [];
  for (let r = headerRowIdx + 1; r < grid.length; r++) {
    const row = grid[r];
    const siteName = row[siteCol]?.trim();
    if (!siteName) continue;
    const env: Record<string, number> = {};
    for (const m of envCols) {
      const v = parseNumericCell(row[m.colIndex], dec, missingSet);
      if (v !== null) env[m.header] = v;
    }
    if (Object.keys(env).length === 0) continue;
    const abundances: Record<string, number | null> = {};
    for (const m of taxonCols) {
      abundances[m.header] = parseNumericCell(row[m.colIndex], dec, missingSet);
    }
    modernSites.push({
      id: `imp_mod_${r}`,
      siteName,
      env,
      abundances,
    });
  }

  return modernSites.length >= 3 ? { modernEnvVars, modernSites } : null;
}

export function importModernSetFromGrid(
  grid: string[][],
  envVarCount: number = 1,
  opts: ParseOptions = {}
): { modernEnvVars: { key: string; label: string; unit: string }[]; modernSites: ModernSite[] } | null {
  if (grid.length < 3 || grid[0].length < 3) return null;
  const headers = grid[0];
  const dec = opts.decimalSeparator ?? '.';
  const missingSet = new Set(['na', 'n/a', 'null', '-999']);

  const safeEnvCount = Math.min(Math.max(1, envVarCount), headers.length - 2);
  const modernEnvVars = [];
  for (let i = 1; i <= safeEnvCount; i++) {
    modernEnvVars.push({ key: headers[i], label: headers[i], unit: '' });
  }

  const modernSites: ModernSite[] = [];
  for (let r = 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row[0]) continue;
    const env: Record<string, number> = {};
    for (let i = 1; i <= safeEnvCount; i++) {
      const v = parseNumericCell(row[i], dec, missingSet);
      if (v !== null) env[headers[i]] = v;
    }
    const abundances: Record<string, number | null> = {};
    for (let c = 1 + safeEnvCount; c < headers.length; c++) {
      abundances[headers[c]] = parseNumericCell(row[c], dec, missingSet);
    }
    modernSites.push({
      id: `imp_mod_${r}`,
      siteName: row[0],
      env,
      abundances,
    });
  }

  return modernSites.length >= 3 ? { modernEnvVars, modernSites } : null;
}

export function exportCoreMatrixCSV(core: CoreDataset, delim: ',' | '\t' = ','): string {
  const sorted = [...core.samples].sort((a, b) => a.depth - b.depth);
  const header = [
    'Depth_cm',
    'Age_calBP',
    'Volume_cm3',
    'ExoticSpike',
    'LOI_pct',
    ...core.taxa.map((t) => (t.name.includes(delim) ? `"${t.name}"` : t.name)),
  ].join(delim);

  const rows = sorted.map((s) =>
    [
      s.depth,
      s.age ?? 'NA',
      s.volume,
      s.exoticSpike,
      s.loi ?? 'NA',
      ...core.taxa.map((t) => {
        const v = s.counts[t.id];
        return v === null || v === undefined ? 'NA' : v;
      }),
    ].join(delim)
  );

  return [header, ...rows].join('\n');
}

/**
 * DAT-012 / REP-003: Export multi-sheet Excel XLSX workbook with Assemblage, Taxa Dictionary, Chronology, Lithology & Metadata.
 */
export function exportCoreWorkbookXLSX(project: ResearchProject, core: CoreDataset) {
  const wb = XLSX.utils.book_new();
  const sorted = [...core.samples].sort((a, b) => a.depth - b.depth);

  const matrixRows = sorted.map((s) => {
    const obj: Record<string, string | number> = {
      Depth_cm: s.depth,
      Age_calBP: s.age ?? 'NA',
      Volume_cm3: s.volume,
      ExoticSpike: s.exoticSpike,
      LOI_pct: s.loi ?? 'NA',
    };
    for (const t of core.taxa) {
      const v = s.counts[t.id];
      obj[t.name] = v === null || v === undefined ? 'NA' : v;
    }
    return obj;
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(matrixRows), 'Core_Assemblage');

  const taxaRows = core.taxa.map((t) => ({
    Code: t.code ?? '',
    Taxon_Name: t.name,
    Group: t.group,
    Unit: t.unit ?? '',
    Synonyms: (t.synonyms ?? []).join('; '),
    Include_In_Sum: t.includeInSum ? 'Yes' : 'No',
    Plot_Style: t.plotStyle,
    Exaggeration: t.exaggeration,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(taxaRows), 'Taxa_Dictionary');

  const dateRows = core.dates.map((d) => ({
    Lab_ID: d.labId,
    Depth_cm: d.depth,
    Method: d.method ?? '14C',
    Age_14C_BP: d.age14C,
    Error_1sigma: d.error14C,
    Reservoir_Offset_yr: d.reservoirOffset ?? 0,
    Cal_Median_BP: d.calAge,
    Cal_95_Min_BP: d.calMin,
    Cal_95_Max_BP: d.calMax,
    Material: d.material,
    Active: d.active ? 'Yes' : 'No',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dateRows), 'Chronology');

  const lithRows = core.lithology.map((l) => ({
    Top_cm: l.topDepth,
    Bottom_cm: l.bottomDepth,
    Lithology: l.lithology,
    Description: l.description,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(lithRows), 'Lithology');

  const metaRows = [
    { Field: 'Project Title', Value: project.name },
    { Field: 'Core Name', Value: core.name },
    { Field: 'Core Code', Value: core.coreCode },
    { Field: 'Site', Value: project.siteName },
    { Field: 'Researchers', Value: project.researchers },
    { Field: 'Institution', Value: project.institution },
    { Field: 'Latitude', Value: project.latitude ?? '' },
    { Field: 'Longitude', Value: project.longitude ?? '' },
    { Field: 'References', Value: project.references },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(metaRows), 'Metadata');

  XLSX.writeFile(wb, `${core.coreCode || 'paleostrat'}_dataset.xlsx`);
}

/**
 * Exports a practice Excel (.xlsx) workbook containing Core Assemblage, Modern Training Set (if present),
 * Chronology, and Lithology sheets for spreadsheet testing & manual column mapping practice.
 */
export function exportPracticeWorkbookXLSX(project: ResearchProject, includeModern = true) {
  const core = project.cores.find((c) => c.id === project.activeCoreId) ?? project.cores[0];
  if (!core) return;
  const wb = XLSX.utils.book_new();
  const sorted = [...core.samples].sort((a, b) => a.depth - b.depth);

  const matrixRows = sorted.map((s) => {
    const obj: Record<string, string | number> = {
      Depth_cm: s.depth,
      Age_calBP: s.age ?? 'NA',
      Volume_cm3: s.volume,
      ExoticSpike: s.exoticSpike,
      LOI_pct: s.loi ?? 'NA',
    };
    for (const t of core.taxa) {
      const v = s.counts[t.id];
      obj[t.name] = v === null || v === undefined ? 'NA' : v;
    }
    return obj;
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(matrixRows), 'Core_Assemblage');

  if (includeModern && project.modernSites.length > 0 && project.modernEnvVars.length > 0) {
    const allTaxaNames = Array.from(
      new Set(project.modernSites.flatMap((ms) => Object.keys(ms.abundances)))
    );
    const modRows = project.modernSites.map((ms) => {
      const row: Record<string, string | number> = {
        Site: ms.siteName,
      };
      for (const ev of project.modernEnvVars) {
        row[ev.key] = ms.env[ev.key] ?? 'NA';
      }
      for (const tx of allTaxaNames) {
        const v = ms.abundances[tx];
        row[tx] = v === null || v === undefined ? 'NA' : v;
      }
      return row;
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(modRows), 'Modern_Training_Set');
  }

  if (core.dates.length > 0) {
    const dateRows = core.dates.map((d) => ({
      Lab_ID: d.labId,
      Depth_cm: d.depth,
      Method: d.method ?? '14C',
      Age_14C_BP: d.age14C,
      Error_1sigma: d.error14C,
      Cal_Median_BP: d.calAge,
      Material: d.material,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dateRows), 'Chronology');
  }

  if (core.lithology.length > 0) {
    const lithRows = core.lithology.map((l) => ({
      Top_cm: l.topDepth,
      Bottom_cm: l.bottomDepth,
      Lithology: l.lithology,
      Description: l.description,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(lithRows), 'Lithology');
  }

  const slug = (project.name || core.coreCode || 'paleostrat').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  XLSX.writeFile(wb, `${slug}_practice.xlsx`);
}

/**
 * DIA-012: Encode HTMLCanvasElement RGBA pixels into an uncompressed baseline TIFF blob.
 */
export function canvasToTiffBlob(canvas: HTMLCanvasElement): Blob {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const rgbSize = w * h * 3;
  const numTags = 12;
  const ifdOffset = 8;
  const ifdSize = 2 + numTags * 12 + 4;
  const extraOffset = ifdOffset + ifdSize;
  const bitsOffset = extraOffset;
  const xResOffset = bitsOffset + 6;
  const yResOffset = xResOffset + 8;
  const dataOffset = yResOffset + 8;

  const buf = new ArrayBuffer(dataOffset + rgbSize);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  // Header: Little-endian TIFF ('II', 42, IFD offset 8)
  view.setUint16(0, 0x4949, false);
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdOffset, true);

  let pos = ifdOffset;
  view.setUint16(pos, numTags, true);
  pos += 2;

  const writeTag = (tag: number, type: number, count: number, value: number) => {
    view.setUint16(pos, tag, true);
    view.setUint16(pos + 2, type, true);
    view.setUint32(pos + 4, count, true);
    view.setUint32(pos + 8, value, true);
    pos += 12;
  };

  writeTag(256, 4, 1, w); // ImageWidth
  writeTag(257, 4, 1, h); // ImageLength
  writeTag(258, 3, 3, bitsOffset); // BitsPerSample (8,8,8)
  writeTag(259, 3, 1, 1); // Compression = None
  writeTag(262, 3, 1, 2); // PhotometricInterpretation = RGB
  writeTag(273, 4, 1, dataOffset); // StripOffsets
  writeTag(277, 3, 1, 3); // SamplesPerPixel = 3
  writeTag(278, 4, 1, h); // RowsPerStrip
  writeTag(279, 4, 1, rgbSize); // StripByteCounts
  writeTag(282, 5, 1, xResOffset); // XResolution
  writeTag(283, 5, 1, yResOffset); // YResolution
  writeTag(296, 3, 1, 2); // ResolutionUnit = Inch
  view.setUint32(pos, 0, true); // Next IFD = 0

  // BitsPerSample [8, 8, 8]
  view.setUint16(bitsOffset, 8, true);
  view.setUint16(bitsOffset + 2, 8, true);
  view.setUint16(bitsOffset + 4, 8, true);

  // 300 DPI rational (300 / 1)
  view.setUint32(xResOffset, 300, true);
  view.setUint32(xResOffset + 4, 1, true);
  view.setUint32(yResOffset, 300, true);
  view.setUint32(yResOffset + 4, 1, true);

  // Copy RGB pixels
  let dst = dataOffset;
  for (let i = 0; i < rgba.length; i += 4) {
    bytes[dst++] = rgba[i];
    bytes[dst++] = rgba[i + 1];
    bytes[dst++] = rgba[i + 2];
  }

  return new Blob([buf], { type: 'image/tiff' });
}

export function generateSampleCSVTemplate(
  kind: 'core' | 'modern',
  proxyType: CoreDataset['proxyType'] = 'pollen'
): string {
  if (kind === 'modern') {
    if (proxyType === 'chironomids') {
      return [
        'Site,TJuly_C,Tanytarsus lugens-type,Micropsectra radialis-type,Corynocera ambigua,Chironomus anthracinus-type',
        'Lake_Alpine_01,8.4,38,24,6,3',
        'Lake_Alpine_02,11.2,18,12,14,19',
        'Lake_Alpine_03,14.1,4,2,10,36',
      ].join('\n');
    }
    return [
      'Site,pH,Tabellaria flocculosa,Eunotia exigua,Achnanthidium minutissimum,Cyclotella ocellata',
      'Ref_Lake_1,5.1,34.5,28.0,4.2,0',
      'Ref_Lake_2,6.4,12.0,6.5,28.4,14.2',
      'Ref_Lake_3,7.3,2.1,0,36.8,31.0',
    ].join('\n');
  }
  if (proxyType === 'isotopes' || proxyType === 'geochemistry') {
    return [
      'Depth_cm,Age_calBP,d18O_Calcite,d13C_Organic,Ti_Ca_XRF,LOI_pct',
      '5,80,-8.15,-27.4,0.34,42.5',
      '10,210,-8.42,-27.9,0.38,39.0',
      '15,360,NA,-28.2,0.45,35.2',
    ].join('\n');
  }
  if (proxyType === 'chironomids') {
    return [
      'Depth_cm,Age_calBP,Tanytarsus lugens-type,Micropsectra radialis-type,Corynocera ambigua,Chironomus anthracinus-type',
      '10,320,8,4,14,32',
      '20,740,12,6,18,28',
      '30,1250,28,16,8,10',
    ].join('\n');
  }
  return [
    'Depth_cm,Age_calBP,Volume_cm3,ExoticSpike,LOI_pct,Betula,Pinus sylvestris,Quercus,Poaceae,Cyperaceae',
    '10,180,1.0,52,68.4,85,42,28,64,22',
    '20,410,1.0,48,64.1,92,48,34,52,19',
    '30,690,1.0,55,NA,110,56,22,40,15',
  ].join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Exports any UI SVG chart as a publication-ready light-paper SVG or 3x PNG,
 * injecting clean inline SVG styles so Tailwind dark-mode classes render sharply offline.
 */
export function exportSvgChart(
  svgEl: SVGSVGElement | null,
  filenameBase: string,
  format: 'svg' | 'png'
) {
  if (!svgEl) return;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  const vb = svgEl.getAttribute('viewBox')?.split(/\s+/).map(Number) ?? [0, 0, 600, 400];
  const vw = vb[2] || 600;
  const vh = vb[3] || 400;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(vw));
  clone.setAttribute('height', String(vh));

  const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.textContent = `
    text { font-family: "DM Sans", Arial, sans-serif; }
    .fill-slate-50 { fill: #f8fafc; }
    .fill-slate-900, .fill-slate-800 { fill: #0f172a; }
    .fill-slate-700 { fill: #334155; }
    .fill-slate-600, .fill-slate-500 { fill: #475569; }
    .fill-sky-700 { fill: #0369a1; }
    .fill-teal-700 { fill: #0f766e; }
    .stroke-slate-300 { stroke: #cbd5e1; }
    .stroke-slate-200 { stroke: #e2e8f0; }
    .stroke-white { stroke: #ffffff; }
  `;
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('width', String(vw));
  bg.setAttribute('height', String(vh));
  bg.setAttribute('fill', '#ffffff');

  clone.insertBefore(bg, clone.firstChild);
  clone.insertBefore(styleEl, clone.firstChild);

  const source = new XMLSerializer().serializeToString(clone);
  if (format === 'svg') {
    downloadTextFile(`${filenameBase}.svg`, source, 'image/svg+xml');
    return;
  }

  const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const scale = 3;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vw * scale);
    canvas.height = Math.round(vh * scale);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((blob) => {
        if (blob) {
          const dlUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = dlUrl;
          a.download = `${filenameBase}.png`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(dlUrl);
        }
      }, 'image/png');
    }
    URL.revokeObjectURL(url);
  };
  img.src = url;
}
