# Contributing to PaleoStrat

PaleoStrat welcomes contributions from palaeoecologists, coastal geologists, palynologists, microfossil specialists, and software engineers.

## Development Workflow

1. Fork the repository and create a feature branch (`git checkout -b feat/my-feature`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the local development workbench (`http://localhost:3000`):
   ```bash
   npm run dev
   ```
4. Verify TypeScript types and the production + offline PWA build before opening a pull request:
   ```bash
   npm run lint
   npm run build
   ```

## Adding Scientific Methods or Datasets

- **Statistical & Chronological Engines** (`src/engines/`): Keep pure TypeScript math routines deterministic and browser-compatible (no native binary addons or external servers).
- **Transfer Functions & Calibrations** (`src/engines/paleoReconstruction.ts`, `src/engines/transferFunctions.ts`): Include peer-reviewed citations in code comments and matching CRAN R script equivalents in `src/engines/rScriptGenerator.ts`.
- **Practice Benchmarks** (`src/data/benchmarks.ts`): Add realistic multi-core or single-core training/fossil datasets with clear geographic coordinates, provenance notes, and references.
- **UI Components** (`src/components/`): Use Tailwind CSS utility classes with full light and dark mode contrast support.

## Reporting Scientific Discrepancies

If you observe a discrepancy between PaleoStrat output and reference CRAN packages (`rioja`, `analogue`, `vegan`, `rbacon`, `Bchron`, `betapart`), please open an issue attaching your `.paleostrat.json` bundle or `.xlsx` workbook and the generated `.R` script output.
