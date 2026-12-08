# AGENTS.md

## Commands (npm; `package.json` is source of truth)
- Install: `npm install`
- Dev (Express + Vite middleware, serves UI+API): `npm run dev` (runs `tsx server.ts`, default `PORT=3000`)
- Build: `npm run build` (Vite build to `dist/`)
- Typecheck/lint: `npm run lint` (`tsc --noEmit`)
- Prod start: `npm run start` (`node server.ts`; dev path is the verified local run path)
- Eval: `npm run eval` (runs `tsx scripts/eval/runEvaluation.ts`); `npm run eval:dataset` (generates eval dataset)
- No test script/framework is configured. After TS changes, run `npm run lint`; use `npm run build` to catch bundling issues.

## Environment & runtime
- Set `GEMINI_API_KEY` in `.env` or `.env.local` (see `.env.example`). Do not commit secrets; `.env` is gitignored (`.env.example` is committed).
- `server.ts` loads env via `dotenv.config()`. Gemini is optional: pipeline falls back to Local AI when unavailable; `/api/health` reports `gemini_available`/`model`; `PATCH /api/config` toggles `use_gemini`.
- `PORT` defaults to `3000`. `DISABLE_HMR=true` disables Vite HMR/watch (AI Studio); do not remove that handling in `vite.config.ts`.

## Architecture (real entrypoints)
- `server.ts`: single Node entrypoint. Initializes `clinicalStore`, exposes `/api/*` (state, patients, readings, replay, simulation, alerts, examinations, prescriptions, config/health), then mounts Vite dev middleware (non-prod/missing `dist`) or serves `dist/` (prod).
- `src/`: React 19 + Vite frontend. `src/main.tsx` mounts `src/App.tsx`; UI in `src/components/`; shared contracts in `src/types/clinical.ts`; formatting in `src/utils/formatters.ts`; styles in `src/index.css` (Tailwind v4 via `@tailwindcss/vite`).
- `server/`: clinical logic. `store.ts` persists state to `data/clinical-state.json` (async init/load/save). `pipeline.ts` runs 3-layer evaluation (L1 rule/threshold+trend, L2 heuristic risk+z-score anomaly, L3 optional Gemini with guardrails). `simulator.ts` auto-generates vitals (started by server on boot). `seedData.ts` provides seed/sample data.
- `data/clinical-state.json`: persisted runtime dataset (large). Do not hand-edit or delete casually; changes here affect app state.
- `esp32_health_monitor/`: separate embedded/firmware subproject; not part of the Node/Vite build.
- Files at repo root named `_tmp_*_orig.*` are temporary backups, not part of the build or runtime; do not edit them as if they were source.

## Vital-sign data contract (canonical metric keys)
- Supported/seeded/simulated vitals: `heart_rate_bpm`, `spo2_percent`, `systolic_bp_mmhg`, `diastolic_bp_mmhg`, `temperature_c`. Keep keys consistent across `server/seedData.ts`, `server/simulator.ts`, `server/pipeline.ts`, `src/types/clinical.ts`, and UI.
- Metrics are `Record<string, number>` on readings/evaluations; per-patient thresholds live in `Patient.nguong_ca_nhan` keyed by metric name. Adding a new vital requires threshold config + simulator/seed/UI updates.
- No offline ML training/evaluation pipeline exists; current "anomaly/risk" is heuristic code in `server/pipeline.ts`, not a trained model.

## Conventions & gotchas
- TypeScript is strict about bundler-style imports (`allowImportingTsExtensions`, `moduleResolution: bundler`); keep existing import style (e.g. `./*.ts(x)` as used).
- Path alias `@/*` maps to the project root (see `tsconfig.json` and `vite.config.ts`). Prefer existing local patterns over new abstractions.
- UI/domain text is primarily Vietnamese; preserve terminology/labels when editing user-facing flows.
- `vite.config.ts` includes a custom `copy-unbundled-src-assets` build plugin that copies `src/assets` into `dist/src/assets` so `/src/assets/...` URLs resolve in prod—keep it.
- README is a minimal AI Studio template; trust `package.json`/code for actual behavior. No Cursor/Copilot instruction files or CI workflows exist in this repo.

## Fonts
- Make sure you use right font (Time new Roman). Don't let font get glitch or error. 