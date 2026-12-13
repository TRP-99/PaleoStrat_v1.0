import {
  AgeModelMethod,
  CoreDataset,
  OrdinationMethod,
  OrdinationTransform,
  ResearchProject,
  ScaleMode,
  SeaLevelDatumConfig,
  TransferMethod,
} from '../types/paleo';
import { GeochemModelId } from './paleoReconstruction';
import { RadiocarbonCurve } from './paleoMath';

export type RScriptMode =
  | 'transfer'
  | 'sealevel'
  | 'geochem'
  | 'biomization'
  | 'agedepth'
  | 'ordination'
  | 'diagram';

export function generateReproducibleRScript(params: {
  project?: ResearchProject;
  core: CoreDataset;
  mode: RScriptMode;
  envKey?: string;
  method?: TransferMethod;
  components?: number;
  kAnalogues?: number;
  seaLevelDatum?: SeaLevelDatumConfig;
  geochemModel?: GeochemModelId;
  geochemTaxonName?: string;
  ageMethod?: AgeModelMethod;
  calCurve?: RadiocarbonCurve;
  ordMethod?: OrdinationMethod;
  ordTransform?: OrdinationTransform;
  zonationMethod?: 'CONISS' | 'CONIIC';
  numZones?: number;
  yAxisMode?: 'depth' | 'age';
  scaleMode?: ScaleMode;
}): string {
  const {
    project,
    core,
    mode,
    envKey = project?.modernEnvVars[0]?.key ?? 'Env',
    method = 'WAPLS',
    components = 2,
    kAnalogues = 5,
    seaLevelDatum,
    geochemModel = 'd18o_epstein',
    geochemTaxonName = 'd18O',
    ageMethod = 'bacon_piecewise',
    calCurve = 'intcal20',
    ordMethod = 'PCA',
    ordTransform = 'hellinger',
    zonationMethod = 'CONISS',
    numZones = Math.max(2, core.zones.length + 1),
    yAxisMode = 'depth',
    scaleMode = 'percentage',
  } = params;

  const coreCode = core.coreCode || 'core';
  const coreCsv = `${coreCode}_matrix.csv`;
  const modCsv = `${coreCode}_training_set.csv`;
  const datesCsv = `${coreCode}_dates.csv`;

  const header = `# =====================================================================
# PaleoStrat by T.R Pillay — Reproducible R Script (MIT License)
# Cite    : Pillay, T.R (2026). https://doi.org/10.5281/zenodo.25155495
# Project : ${project?.name ?? core.name}
# Site    : ${project?.siteName ?? 'Core Workspace'}
# Core    : ${core.name} (${coreCode})
# Export  : Save your table CSV from PaleoStrat to match filenames below
# =====================================================================

`;

  if (mode === 'agedepth') {
    const hiatusVec = (core.hiatuses ?? []).map((h) => h.depth).join(', ');
    const ccNum = calCurve === 'marine20' ? 2 : calCurve === 'shcal20' ? 3 : 1;
    const isBchron = ageMethod === 'bchron_compound';
    return `${header}# Age-Depth Modeling & Radiocarbon Calibration (${ageMethod})
# Calibration curve: ${calCurve} (cc = ${ccNum})
# install.packages(c("rbacon", "Bchron", "clam", "rintcal", "readr"))
library(readr)
library(rintcal)

dates_df <- read_csv("${datesCsv}")
core_df  <- read_csv("${coreCsv}")

${
  isBchron
    ? `# Bchron Compound Poisson-Gamma Chronology
library(Bchron)
ages_fit <- Bchronology(
  ages = dates_df$Age_14C_BP,
  ageSds = dates_df$Error_1sigma,
  positions = dates_df$Depth_cm,
  calCurves = rep("${calCurve}", nrow(dates_df)),
  predictPositions = core_df$Depth_cm
)
plot(ages_fit)`
    : `# Bacon Bayesian Piecewise Age-Depth Modeling (with optional Hiatuses)
library(rbacon)
# Place a 6-column Bacon csv (labID, age, error, depth, cc, dR) in Bacon_runs/${coreCode}/
Bacon(
  core = "${coreCode}",
  cc = ${ccNum},
  ${hiatusVec ? `hiatus.depths = c(${hiatusVec}),` : '# hiatus.depths = NA,'}
  d.min = ${Math.min(...core.samples.map((s) => s.depth), 0)},
  d.max = ${Math.max(...core.samples.map((s) => s.depth), 100)},
  ask = FALSE
)`
}

# Quick Clam / Monotonic PCHIP Spline Alternative for Rapid Checks:
# library(stats)
# med_ages <- approx(dates_df$Depth_cm, dates_df$Cal_Median_BP, xout = core_df$Depth_cm)$y
`;
  }

  if (mode === 'ordination') {
    const tfCode =
      ordTransform === 'hellinger'
        ? 'decostand(spp, method = "hellinger")'
        : ordTransform === 'log1p'
        ? 'log1p(spp)'
        : 'decostand(spp, method = "total")';
    const ordLine =
      ordMethod === 'DCA'
        ? 'ord <- decorana(spp_rel)'
        : ordMethod === 'CA'
        ? 'ord <- cca(spp_rel)'
        : ordMethod === 'NMDS'
        ? 'ord <- metaMDS(spp_rel, distance = "bray", k = 2, trymax = 50)'
        : 'ord <- rda(spp_tx)';

    return `${header}# Ordination (${ordMethod}), ${zonationMethod} Zonation, Diversity & Beta Turnover in R
# install.packages(c("vegan", "rioja", "betapart", "dplyr", "readr"))
library(vegan)
library(rioja)
library(betapart)
library(dplyr)
library(readr)

core_df <- read_csv("${coreCsv}")
spp     <- core_df %>% select(-any_of(c("Depth_cm", "Age_calBP", "Volume_cm3", "ExoticSpike", "LOI_pct")))
spp_rel <- decostand(spp, method = "total")
spp_tx  <- ${tfCode}

# 1. Multivariate Ordination (${ordMethod} with ${ordTransform} transform)
${ordLine}
summary(ord)
plot(ord, display = c("sites", "species"), main = "${coreCode} — ${ordMethod}")

# 2. Stratigraphically Constrained Zonation (${zonationMethod}) & Broken-Stick Test
diss  <- vegdist(spp_rel, method = "euclidean")
clust <- chclust(diss, method = "${zonationMethod === 'CONISS' ? 'coniss' : 'conslink'}")
bstick(clust, ng = 6)
plot(clust, hang = -1, main = "${coreCode} ${zonationMethod}")
rect.hclust(clust, k = ${numZones}, border = "steelblue")

# 3. Alpha Diversity & Hill Numbers
H  <- diversity(spp, index = "shannon")
N1 <- exp(H)
N2 <- diversity(spp, index = "invsimpson")
S  <- specnumber(spp)

# 4. Baselga Jaccard Temporal Beta-Diversity Partitioning (Turnover vs. Nestedness)
pa   <- (spp > 0) * 1
beta <- beta.pair(pa, index.family = "jaccard")
# Sequential adjacent turnover: diag(as.matrix(beta$beta.jtu)[-1, -nrow(pa)])
`;
  }

  if (mode === 'diagram') {
    const majorTaxa = core.taxa
      .filter((t) => t.showInDiagram && t.group !== 'Geochemistry')
      .slice(0, 12)
      .map((t) => `"${t.name}"`)
      .join(', ');

    return `${header}# Publication Stratigraphic Diagram in R (rioja + tidypaleo / ggplot2)
# install.packages(c("rioja", "dplyr", "readr"))
library(rioja)
library(dplyr)
library(readr)

core_df <- read_csv("${coreCsv}")
y_var   <- ${yAxisMode === 'age' ? 'core_df$Age_calBP' : 'core_df$Depth_cm'}

taxa_cols <- c(${majorTaxa || 'colnames(core_df)[-(1:5)]'})
mat <- core_df %>% select(any_of(taxa_cols))
${
  scaleMode === 'percentage'
    ? 'mat_plot <- (mat / rowSums(mat, na.rm = TRUE)) * 100'
    : 'mat_plot <- mat'
}

# Stratigraphically constrained cluster dendrogram (${core.zones.length + 1} zones)
diss  <- dist(sqrt(mat_plot / 100))
clust <- chclust(diss, method = "coniss")

# Plot classic stratigraphic silhouettes with CONISS dendrogram & zones
plt <- strat.plot(
  mat_plot,
  yvar = y_var,
  y.rev = TRUE,
  plot.line = FALSE,
  plot.poly = TRUE,
  plot.bar = FALSE,
  exag = TRUE,
  col.poly = "darkgreen",
  col.poly.line = "black",
  ylabel = "${yAxisMode === 'age' ? 'Calibrated Age (cal yr BP)' : 'Depth (cm)'}",
  title = "${project?.name ?? core.name} (${coreCode})",
  clust = clust
)
addClustZone(plt, clust, nZone = ${Math.max(2, core.zones.length + 1)}, col = "firebrick", lty = 2)
`;
  }

  if (mode === 'geochem') {
    return `${header}# Required CRAN packages:
# install.packages(c("ggplot2", "dplyr", "readr"))
library(ggplot2)
library(dplyr)
library(readr)

core_df <- read_csv("${coreCsv}")
proxy_col <- "${geochemTaxonName}"

# Apply geochemical / biomarker paleocalibration (${geochemModel})
recon_df <- core_df %>%
  mutate(
    x_val = .data[[proxy_col]],
    reconstructed = case_when(
      "${geochemModel}" == "d18o_epstein"  ~ 16.9 - 4.38 * (x_val - 0.0) + 0.10 * (x_val - 0.0)^2,
      "${geochemModel}" == "d18o_bemis"    ~ 16.5 - 4.80 * (x_val - 0.0),
      "${geochemModel}" == "mgca_anand"    ~ log(pmax(0.05, x_val) / 0.38) / 0.090,
      "${geochemModel}" == "uk37_muller"   ~ (x_val - 0.044) / 0.033,
      "${geochemModel}" == "tex86_kim"     ~ 68.4 * log10(pmax(0.05, x_val)) + 38.6,
      TRUE                                 ~ x_val
    )
  )

print(head(recon_df[, c("Depth_cm", proxy_col, "reconstructed")]))

ggplot(recon_df, aes(x = Depth_cm, y = reconstructed)) +
  geom_line(color = "#0284c7", linewidth = 0.9) +
  geom_point(color = "#0369a1", size = 2) +
  labs(title = "${project?.name ?? core.name} — ${geochemTaxonName} Reconstruction",
       x = "Depth (cm)", y = "Reconstructed Value") +
  theme_bw()
`;
  }

  if (mode === 'biomization') {
    return `${header}# Pollen Biomization & CONISS Workflow in R (Prentice et al. 1996 / rioja)
# install.packages(c("rioja", "vegan", "dplyr", "readr"))
library(rioja)
library(vegan)
library(dplyr)
library(readr)

core_df <- read_csv("${coreCsv}")
taxa_mat <- core_df %>% select(-any_of(c("Depth_cm", "Age_calBP", "Volume_cm3", "ExoticSpike", "LOI_pct")))
rel_pct  <- decostand(taxa_mat, method = "total") * 100

# Square-root weighting above 0.5% threshold (Prentice et al. 1996)
sqrt_weights <- sqrt(pmax(0, rel_pct - 0.5))

# Constrained Incremental Sum of Squares (CONISS) + Broken-Stick Zonation
diss <- vegdist(rel_pct / 100, method = "euclidean")
clust <- chclust(diss, method = "coniss")
bstick(clust, ng = 6)
`;
  }

  if (mode === 'sealevel') {
    const d = seaLevelDatum ?? {
      coreSurfaceElevM: 2.35,
      mtlM: 0,
      mhhwM: 2.4,
      mllwM: -2.4,
      surveyErrM: 0.05,
      compactionFactor: 1.0,
    };
    return `${header}# Coastal Relative Sea Level (SWLI -> PME -> RSL) Pipeline in R
# References: Horton & Edwards (2006); Shennan & Horton (2002); Kemp et al. (2009)
# install.packages(c("rioja", "analogue", "dplyr", "readr", "ggplot2"))
library(rioja)
library(analogue)
library(dplyr)
library(readr)
library(ggplot2)

core_df <- read_csv("${coreCsv}")
mod_df  <- read_csv("${modCsv}")

mod_spp <- mod_df %>% select(-Site, -SWLI)
mod_env <- mod_df$SWLI
fos_spp <- core_df %>% select(any_of(colnames(mod_spp)))

# Harmonize taxa columns and convert to proportions
common <- intersect(colnames(mod_spp), colnames(fos_spp))
mod_p  <- mod_spp[, common] / rowSums(mod_spp[, common])
fos_p  <- fos_spp[, common] / rowSums(fos_spp[, common])

# Fit WA-PLS Transfer Function & Leave-One-Out Cross-Validation
fit <- WAPLS(mod_p, mod_env, npls = 3)
cv  <- crossval(fit, cv.method = "loo")
pred <- predict(fit, fos_p, sse = TRUE, nboot = 100)

# Convert SWLI -> Paleo-Marsh Elevation (PME) -> Relative Sea Level (RSL)
mtl_m <- ${d.mtlM}
mhhw_m <- ${d.mhhwM}
core_surface_m <- ${d.coreSurfaceElevM}
survey_err_m <- ${d.surveyErrM}
compaction <- ${d.compactionFactor}

slips <- tibble(
  Depth_cm = core_df$Depth_cm,
  SWLI = pred$fit[, ${components}],
  SWLI_err = pred$SEP.boot[, ${components}],
  PME_m = ((SWLI - 100) / 100) * (mhhw_m - mtl_m) + mtl_m,
  PME_err = (SWLI_err / 100) * (mhhw_m - mtl_m),
  Sample_Alt_m = core_surface_m - (Depth_cm / 100) * compaction,
  RSL_m = Sample_Alt_m - PME_m,
  RSL_err_1sigma = sqrt(PME_err^2 + survey_err_m^2)
)

# Analogue Quality (MinDC Squared Chord Distance)
min_dc <- minDC(distance(mod_p, fos_p, method = "chord"))
print(head(slips))
`;
  }

  const rModelLine =
    method === 'MAT'
      ? `fit <- MAT(mod_p, mod_env, dist.method = "sqchord", k = ${kAnalogues})`
      : method === 'PLS'
      ? `fit <- WAPLS(mod_p, mod_env, npls = ${components}, iswapls = FALSE)`
      : method === 'WA_INV' || method === 'WA_CLA' || method === 'WATOL_INV' || method === 'WATOL_CLA'
      ? `fit <- WA(mod_p, mod_env, tolDW = ${method.startsWith('WATOL') ? 'TRUE' : 'FALSE'})`
      : `fit <- WAPLS(mod_p, mod_env, npls = ${Math.max(2, components)})`;

  return `${header}# Quantitative Transfer Function & Analogue Diagnostics in R
# install.packages(c("rioja", "analogue", "vegan", "dplyr", "readr"))
library(rioja)
library(analogue)
library(vegan)
library(dplyr)
library(readr)

core_df <- read_csv("${coreCsv}")
mod_df  <- read_csv("${modCsv}")

mod_env <- mod_df[["${envKey}"]]
mod_spp <- mod_df %>% select(-Site, -any_of(c("${envKey}")))
common  <- intersect(colnames(mod_spp), colnames(core_df))

mod_p <- mod_spp[, common] / rowSums(mod_spp[, common])
fos_p <- core_df[, common] / rowSums(core_df[, common])

# Check DCA Axis 1 gradient length (SD >= 3 -> WA-PLS/WA; SD < 3 -> PLS)
dca <- decorana(fos_p)
print(dca)

# Fit ${method} model and run Leave-One-Out Cross-Validation
${rModelLine}
cv <- crossval(fit, cv.method = "loo")
summary(cv)

# Fossil Predictions + Bootstrap Errors + MinDC Analogue Diagnostics
pred <- predict(fit, fos_p, sse = TRUE, nboot = 100)
dc_mat <- distance(mod_p, fos_p, method = "chord")
min_dc <- apply(dc_mat, 2, min)
`;
}
