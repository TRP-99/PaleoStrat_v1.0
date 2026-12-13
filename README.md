# PaleoStrat

**Created by T.R Pillay** — *Unified palaeoecological data analysis, transfer-function modelling, age-depth calibration, and publication-grade stratigraphic workbench.*

PaleoStrat runs **100% client-side in any modern browser** with zero backend infrastructure, zero subscriptions, and built-in **offline Progressive Web App (PWA)** support—making it immediately plug-and-play for university labs, teaching workshops, field stations, and independent researchers.

---

## Key Capabilities

- **Stratigraphic Diagram Studio (`StratigraphicDiagramView`)**:
  - Silhouette, line, histogram, and `10×` exaggerated curves; depth or calibrated age vertical axes; percentage, concentration, influx, or raw units.
  - Custom open-source journal typography (`DM Sans`, `Inter`, `IBM Plex Sans`, `Source Serif 4`, `Libre Baskerville`, `Roboto Slab`, `Space Grotesk`, `JetBrains Mono`), editable titles/axis labels/taxon names, custom stratigraphic zones, lithology columns, radiocarbon badges, LOI, Hill diversity, and MinDC analogue quality tracks.
  - High-resolution **SVG**, **PNG**, uncompressed **TIFF**, and print-ready **PDF** export.
- **Chronology & Age-Depth Modelling (`AgeDepthView`)**:
  - Single-date ¹⁴C calibration (`IntCal20`, `Marine20`, `SHCal20` with $\Delta R$ marine reservoir offset).
  - 12 chronological models including Monotone PCHIP Spline, Bacon-style Piecewise Bayesian, Bchron Compound Poisson-Gamma, OxCal P-Sequence, Bayesian MC Ensemble, Penalized Smoothing Spline, Weighted LOESS, Akima, and WLS linear/polynomial fits—with **hiatus/unconformity breaks** and 95% confidence envelopes.
- **Reconstructions & Transfer Functions (`TransferFunctionView`)**:
  - **Quantitative Transfer Functions**: `WA`, `WA-Tol`, `WA-PLS`, `PLS`, and `MAT` (Squared Chord Distance, Bray-Curtis, Euclidean) with LOO/Bootstrap/k-fold cross-validation (`RMSE`, `RMSEP`, $R^2$, max bias), DCA gradient-length advisory, and **MinDC** modern-analogue diagnostics.
  - **Coastal Relative Sea Level (SWLI → PME → RSL)**: Tide-datum conversion (`MTL`, `MHHW`, `MLLW`), compaction correction, propagated $1\sigma$ uncertainties, and HOLSEA-ready SLIP exports.
  - **Geochemistry & Biomarkers**: Paleotemperature & proxy equations ($\delta^{18}\text{O}$ Epstein/Bemis, `Mg/Ca` Anand, `U^K'37` Müller, `TEX86` Kim, and custom linear models).
  - **Pollen Biomization**: PFT scoring & biome affinity assignment (`Prentice et al. 1996`).
- **Ordination, Zonation & Diversity (`OrdinationZonationView`)**:
  - `PCA`, `CA`, `DCA`, and `NMDS` (with Hellinger, `log1p`, and relative transforms), `CONISS`/`CONIIC` constrained cluster dendrograms with broken-stick significance, ANOSIM/PERMANOVA/IndVal zone testing, Hill numbers ($N_0, N_1, N_2$), binned Rate-of-Change, Baselga Jaccard temporal $\beta$-diversity turnover, and Pearson/Spearman taxon correlations.
- **Zero-Template Data Import & Reproducibility**:
  - Flexible `.xlsx`, `.xls`, `.ods`, `.csv`, `.tsv` column mapping (`SpreadsheetImportModal`) plus multi-sheet `.xlsx` export and portable `.paleostrat.json` project bundles.
  - Optional **Reproducible R Script** modals (`rioja`, `analogue`, `vegan`, `rbacon`, `Bchron`, `betapart`, `rintcal`) matched to active workspace parameters.
  - **5 Built-In Peer-Reviewed Practice Benchmarks** (Loch Maree Pollen, Nordic Diatoms, Schwarzsee Alpine Multi-Proxy, North Norfolk Foraminifera RSL, Equatorial Atlantic Marine SST) + built-in **PaleoStrat Scientific Manual**.

---

## Best Free Plug-and-Play Ways to Deploy & Use

### Option A — Published Web App + 1-Click Offline Desktop/Mobile App (Zero Hassle)
1. Publish the live static site once (via **AI Studio Publish** or **GitHub Pages** below).
2. Share that single URL with students or collaborators.
3. Anyone opening the URL in Chrome, Edge, Brave, or Safari can click **Install Offline App** (or Safari **Share → Add to Home Screen** on iOS) to install PaleoStrat as a standalone desktop/tablet app that works **completely offline** with local browser persistence (`localStorage`).

### Option B — Free GitHub Hosting via GitHub Pages (Recommended Open-Source Workflow)
This repository includes `.github/workflows/deploy.yml` preconfigured for automated free builds:
1. Create a new public repository on GitHub (for example `paleostrat`) and push this codebase to the `main` branch.
2. In your GitHub repository, open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. GitHub automatically typechecks (`npm run lint`), builds the web + offline PWA assets (`npm run build`), and publishes the app at `https://<your-username>.github.io/<repo-name>/` with zero manual setup.
4. *(Optional Academic Citation)*: Link the GitHub repo to [Zenodo](https://zenodo.org) to mint a permanent **DOI** for each release; `CITATION.cff` is already included.

### Option C — Local Plug-and-Play Workstation / Air-Gapped Lab Build

#### Prerequisites
- **Node.js** `>= 20.19` or `>= 22` (LTS) — plus **Bun** `>= 1.2` (recommended, matches `bun.lock`) or **npm** `>= 10`

#### Commands
```bash
# 1. Install dependencies (bun install matches bun.lock, or use npm install)
bun install

# 2. Launch local development workbench (http://localhost:3000)
bun run dev

# 3. Verify TypeScript types
bun run lint

# 4. Build standalone static web & offline PWA bundle into dist/
bun run build

# 5. Serve the production offline bundle locally (plug-and-play preview)
bun run preview
```

> **Note on Subpath Deployments**: By default (`VITE_BASE_PATH=/`), PaleoStrat builds for domain roots (`localhost`, AI Studio, Netlify, Cloudflare Pages, or `<user>.github.io`). When deploying under a repository subpath such as `/paleostrat/`, set `VITE_BASE_PATH=/paleostrat/` before `npm run build` (handled automatically by `.github/workflows/deploy.yml`).

---

## Project Architecture

```text
├── .github/workflows/deploy.yml   # Automated GitHub Pages CI/CD build & deploy
├── public/                        # Branded SVG favicon & 180/192/512px PWA icons
├── src/
│   ├── components/                # Interactive workbench modules & modals
│   │   ├── StratigraphicDiagramView.tsx
│   │   ├── DataMatrixView.tsx
│   │   ├── AgeDepthView.tsx
│   │   ├── TransferFunctionView.tsx
│   │   ├── OrdinationZonationView.tsx
│   │   ├── SpreadsheetImportModal.tsx
│   │   ├── PaleoStratManualModal.tsx
│   │   ├── RScriptModal.tsx
│   │   ├── PWAInstallButton.tsx
│   │   └── OfflineIndicator.tsx
│   ├── data/benchmarks.ts         # 5 packaged reference paleodatasets
│   ├── engines/                   # Pure TypeScript numerical & statistical engines
│   │   ├── paleoMath.ts           # Chronology, ¹⁴C calibration, diversity, trends
│   │   ├── transferFunctions.ts   # WA, WA-PLS, PLS, MAT, MinDC, CV diagnostics
│   │   ├── paleoReconstruction.ts # SWLI→PME→RSL, geochemistry, biomization
│   │   ├── ordinationZonation.ts  # PCA, CA, DCA, NMDS, CONISS, IndVal, beta
│   │   └── rScriptGenerator.ts    # Reproducible CRAN R script generator
│   ├── hooks/usePWAInstall.ts     # Install prompt & online/offline status hooks
│   ├── types/paleo.ts             # Core domain schema & types
│   └── utils/fileParsers.ts       # .xlsx/.ods/.csv parsing & figure exports
├── CITATION.cff                   # GitHub / Zenodo citation metadata
├── CONTRIBUTING.md                # Contributor & scientific validation guide
├── LICENSE                        # MIT License
└── vite.config.ts                 # Vite + Tailwind v4 + Workbox PWA config
```

---

## Citation & License

If you use PaleoStrat in published research or teaching, please cite:

> Pillay, T.R (2026). *PaleoStrat: Unified Palaeoecological Data Analysis & Stratigraphic Workbench* (v1.0.0). MIT License. (See [`CITATION.cff`](./CITATION.cff).)

Released under the **MIT License** — see [`LICENSE`](./LICENSE).
