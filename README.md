# PITCHQUANT – Football Analytics & Prediction Platform

Manual-input football analysis: team stats, H2H, Asian handicap / Over-Under / 1X2 markets → Poisson (Dixon-Coles) goal model → two independent predictions, saved history, settlement engine, performance dashboard and model validation.

> Predictions are statistical estimates, not guaranteed outcomes. Nothing is simulated: no live feed is connected, all data is entered by you.

## Quick start
```bash
npm install
npm run dev        # build in watch mode + serve on :4173
npm run build      # production bundle -> dist/
npm run preview    # serve dist/
npm test           # unit + integration tests (node:test)
npm run typecheck
```
Without configuration the app runs in **local demo mode** (browser storage only). *Add demo data* (profile menu) loads clearly labelled synthetic matches.

## Architecture
- `src/engine/` – pure TypeScript maths, no UI: odds conversion & margin removal, Poisson/Dixon-Coles, AH & O/U settlement (quarter lines), stats/H2H, market fit, model, settlement aggregates, backtesting.
- `src/storage/` – `Repo` interface; `localRepo` (localStorage) and `supabaseRepo` (REST, RLS). New data sources (live scores, odds feeds, fixtures) plug in as additional inputs to `MatchInput`; none are simulated.
- `src/features/`, `src/ui/`, `src/store.tsx` – React UI, hand-written SVG charts, state.
- Bundled with esbuild (`scripts/build.mjs`); stylesheet in `public/styles.css`.

## Model (all assumptions in `src/engine/config.ts`, stored with each analysis)
1. Goal expectations from three sources, blended geometrically with renormalised weights: team stats (shrunk attack/defence, home advantage, form, venue, optional xG), recency-weighted H2H (small weight), and **one** (λh, λa) pair jointly fitted to margin-free AH, O/U and 1X2 prices (so correlated markets are not double-counted).
2. One score matrix → every probability (AH full/half win, push, half/full loss; O/U; 1X2; BTTS).
3. *Estimated probability* (push-adjusted) and *Model confidence* (data quality 45%, stats/market agreement 30%, precision of the probability range 25%) are separate numbers.
4. Value tier from expected value + confidence + robustness; `NO BET` whenever edge is insufficient. Opening→current movement is explained and can lower confidence, but is not added to probabilities (current prices already contain it).
5. Backtesting needs ≥ 30 settled results before any verdict; compares Brier score with the margin-free market.

## Supabase (optional)
1. Create a project, run `supabase/schema.sql` (table + Row Level Security).
2. Copy `.env.example` → `.env` or set `FAP_SUPABASE_URL` and `FAP_SUPABASE_ANON_KEY` in Vercel/GitHub. Only the public anon key is used; never use a service-role key.
3. Rebuild. Users sign up / sign in; rows are private per user.
Backups: Supabase daily backups / PITR, `pg_dump`, and *Export backup (JSON)* in the profile menu (restore with *Import backup*).
The Supabase adapter was written against the documented REST/Auth APIs but **has not been tested against a live project** – test sign-up, save and delete once before relying on it.

## Deploy
- **Vercel**: import the repo; `vercel.json` sets build/output. Add the env vars for cloud mode.
- **GitHub Pages** (frontend-only demo): `.github/workflows/pages.yml` runs tests, builds without Supabase variables and deploys on push to `main`. Enable Pages → Source: GitHub Actions. Asset paths are relative, so no base-path setting is needed. Run `npm install` once locally and commit `package-lock.json` (the workflow uses `npm ci` when it exists). See `README.th.md` for the Thai guide, PWA/iPhone install and storage notes.
- **PWA**: `public/manifest.webmanifest`, `public/icons/`, `public/sw.js` (network-first; user records live in localStorage and are never cached).

## Notes
- PDF export uses the browser print dialog (print stylesheet); CSV/JSON via the export dialog.
- Dropdown lines follow the specification; O/U also offers quarter lines.

## Hybrid Engine 2.0
See `docs/AUDIT.md`. Analyses made from the app use the hybrid model (`hybrid-2.0`); the original engine (`pitchquant-1.0`) is retained as the baseline and for old records. Accuracy improvement is NOT claimed until the Validation tab shows >= 30 real settled matches.

## PITCHQUANT 3.0
Team database (last-10 summaries, backup/restore), market movement signals, first-half totals and a separate Baccarat analytics page. See `docs/AUDIT3.md`.
