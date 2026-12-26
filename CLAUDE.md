# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

(`AGENTS.md` is auto-managed by `next dev` — don't hand-edit it. It says this is Next.js 16 with breaking changes; docs are in `node_modules/next/dist/docs/`.)

## Commands

```bash
npm run dev                 # dev server on :3000
npm run build               # production build
npm run lint                # eslint
npm run typecheck           # tsc --noEmit
npm test                    # vitest run (all unit tests)
npm run test:watch          # vitest watch
npm run test:e2e            # playwright (starts `npm run dev` itself, reuses a running one)
PORT=3001 npm run test:e2e  # when :3000 is taken by another app — Playwright would otherwise reuse THAT server

npx vitest run src/lib/validation/cpf.test.ts          # one test file
npx vitest run src/lib/transformations/clean.test.ts -t "trim"   # by test name
npx playwright test -g "imports a CSV"                 # one e2e test
```

- **`npm run typecheck` fails on a fresh checkout** with `Cannot find name 'LayoutProps'`: `app/layout.tsx` uses Next 16's generated global route types. Run `npx next typegen` (or `next dev`/`next build`) once to generate them.
- Vitest runs in `jsdom`, only picks up `src/**/*.test.{ts,tsx}`, and uses the `@/` → `src/` alias. Tests are colocated with the module they cover; `src/tests/fixtures.ts` has `makeDataset()` for building datasets.
- AI planning needs `GROQ_API_KEY` (optional `GROQ_MODEL`, default `openai/gpt-oss-120b`) in `.env.local`, server-side only — never `NEXT_PUBLIC_`. `.env.example` is the only tracked env file (`.env*` is otherwise gitignored). Node 25+ ships an experimental `localStorage` global that shadows jsdom's; `vitest.config.ts` turns the native one off in test processes (`--no-experimental-webstorage`, only where the flag exists) and `src/tests/setup.ts` installs an in-memory Storage if it is still unusable. Without a key `/api/ai/plan` returns 503 and everything else keeps working. E2E tests never need a key.

## Architecture

SheetOps AI is a Portuguese-language (pt-BR UI, `lang="pt-BR"`) tool for cleaning, validating, merging, comparing and reconciling XLSX/CSV files. Code, comments and identifiers are in English; user-facing strings are pt-BR (e2e tests assert on those strings). `prompt.txt` is the original product spec the project was built from; `README.md` (pt-BR) is the product overview.

**All file processing happens in the browser.** The only server code is `POST /api/ai/plan`. Parsers (`exceljs`, `papaparse`) and exporters are dynamically imported in client code so they stay out of the server bundle — keep it that way.

### Data flow

```
File → use-file-parser (limits check) → parse-csv / parse-xlsx → normalize-dataset → Dataset
Dataset → profiler (infer-type, detect-issues) → quality/calculate-data-health
Dataset + OperationPlan → transformations/engine → ProcessingResult → WorkspaceContext → export
```

- **`Dataset` (`src/types/dataset.ts`) is the only internal representation.** Business logic never touches ExcelJS/PapaParse types. Rows are keyed by **column id** (`col_<slug>_<index>`, built in `normalize-dataset.ts`), never by header name — operations and cell changes reference `columnId`.
- **`src/config/limits.ts`** holds every size/count limit (file size, rows, columns, undo depth, AI caps). Add limits there rather than inlining numbers.
- **State** lives in `components/workspace/workspace-context.tsx`: a pure `useReducer` holding an immutable snapshot plus a bounded undo history (`LIMITS.MAX_UNDO_HISTORY`). Keep it pure — side effects inside state updaters double-fire under StrictMode (that used to duplicate undo steps). `addDataset`/`removeDataset`/`applyResult` push history; `setActiveDataset`/`setPlan` do not. A plan belongs to one dataset, so it is cleared when the active dataset changes, a file is added, or the plan is applied. Only the `/workspace` page (`app/workspace/page.tsx`, a single client component with module tabs) mounts the provider. Undo has a matching bounded redo stack (`future`), cleared by any new edit.
- **Workspace UX layer** (all in `components/workspace/`, mounted by `app/workspace/page.tsx`):
  - `ImportProvider` (`import-context.tsx`) is the **only** place files enter the app: one hidden `<input type="file">`, one parsing path, the toasts, and a page-wide drop target. `FileUpload` is just the empty-state card; the header button, Ctrl+O, the palette, "Adicionar arquivo" and the sample all call `useImport()`. Do not add another file input (the e2e tests assume exactly one).
  - `FilesBar` switches the active file and removes files (removal is undoable). `use-export.ts` is the shared export code (toolbar + palette).
  - `CommandPalette` (Ctrl/Cmd+K) gets its commands from the shell, so a new feature becomes reachable by adding one entry in `WorkspaceShell`'s `commands`. Shortcuts are the pure `lib/shortcuts.ts` (`resolveShortcut`): Ctrl+Z/Y are never taken while focus is in a text field, and Alt+digit uses `event.code`.
  - `DataPreview` search/sort is a **view only** (`lib/table/view-rows.ts`, returns row indices): it never changes the dataset, undo history or exports. Keep it that way.
  - **Changed-cell highlight** (`lib/table/changed-cells.ts`, fed by `lastResult`): `DataPreview` paints the cells the last plan changed and puts the previous value in the cell's `title` (a description, so the cell's accessible name stays its value; e2e matches cells by exact name). It is conservative on purpose: it only applies while `result.dataset === dataset` (undo/another edit/another file hide it), the "before" is the FIRST recorded value of a cell and the "after" is read from the dataset, and `ProcessingResult.cellsAligned` must be true. `executePlan` sets that to false when an operation outside `CELL_ONLY_OPERATIONS` (dedupe, filter, sort, drop empty rows, anything new) runs after some cell already changed, because every `CellChange.rowIndex` points into the dataset *that operation received*. A new operation that only rewrites cells should be added to `CELL_ONLY_OPERATIONS`; forgetting only costs the highlight.
  - **Cell editing** (`lib/table/edit-cell.ts`, `use-cell-editing.ts`, wired in `OverviewDashboard`): the table is editable by double click or Enter/F2 (arrows/Home/End move, Esc cancels, clicking away saves; one roving tab stop so Tab still leaves the table). `editCell` is pure and returns a `ProcessingResult` with `origin: "manual"`, which goes through `applyResult` like a plan: it is one undo step and the cell is marked with its old value for free. Manual results skip the "Operações aplicadas" card (it would shove the table down on every edit). Text is stored exactly as typed (empty text = empty cell; a number typed into a numeric cell stays a number), capped by `LIMITS.MAX_EDITED_CELL_LENGTH`. Keep the table's native `table`/`cell` roles (e2e finds cells with `getByRole("cell")`; do not switch to `grid`). Each edit copies the rows array (cheap: row objects are shared) and each undo step keeps one, bounded by `MAX_UNDO_HISTORY`.
  - `lib/samples/sample-csv.ts` is the built-in messy customer list ("Usar planilha de exemplo"); a test requires it to keep offering real fixes.
  - **Landing page** (`app/page.tsx`, server component): the hero's "Antes e depois" panel comes from `lib/marketing/before-after.ts`, and `before-after.test.ts` runs the real engine on each example (and checks the values exist in the sample), so the page cannot promise a fix the product does not make. Update the data and the test's operation map together. "Testar com exemplo" links to `/workspace?exemplo=1`; `WorkspaceShell` reads that in an effect (never at render), strips it from the URL and calls `loadSample()`.
  - **Site metadata**: `config/site.ts` (`SITE_URL`, server-side, origin only) feeds `metadataBase`, `robots.ts` and `sitemap.ts`; `app/opengraph-image.tsx` renders the share preview, `app/icon.svg` + `icon.png` + `apple-icon.png` are the icons (there is no `favicon.ico`). Set `SITE_URL` in production or those links point at localhost.
  - The global `:focus-visible` rule in `globals.css` is unlayered, so Tailwind `outline-*` utilities do not override it (use an inline style when a ring must go).
- **Hydration**: initial render must be identical on server and client. Never derive initial state from `window`/`IntersectionObserver`/`localStorage` (see `ui/reveal.tsx`; `theme-provider.tsx` reads `window` in its initializer, so its consumers must be gated like `themeReady` in `workspace/page.tsx`); do it in an effect. The e2e "Console health" tests fail on any console error, in light and dark.
- **Import keeps text exactly as written** (`coerceCellValue` only turns whitespace-only cells into empty). Trimming on import would make `TRIM_WHITESPACE` a no-op and blind the AI to the most common problem, so comparisons that must ignore stray spaces (reconcile keys, `FILTER_ROWS`, dedupe) trim on their own.
- **Header row**: the first row is the header unless the user unticks "Primeira linha é cabeçalho" (`header-option.tsx`, state in `ImportProvider`; `ParseRequest.hasHeader` → `parseCsv`/`parseXlsx`, columns become `Coluna N`). `lib/spreadsheet/header-detection.ts` flags a "header" that is really a record (e-mail, valid CPF/CNPJ, phone; or mostly dates/decimals) and `ImportProvider` asks via `HeaderChoiceDialog` before importing. Column names are what the AI is sent, so this is also a privacy control.
- **Import errors** are typed (`lib/spreadsheet/errors.ts`, `SpreadsheetError` with a `code`); the UI maps on `code`, not on message text. `parse-xlsx.ts` walks `row.values` with `forEach` (it is sparse; never index `0..length`, a cell in column XFD would allocate 16k entries per row) and enforces `MAX_COLUMNS` per cell before allocating. It unwraps formula/rich-text/hyperlink cells and turns dates into `YYYY-MM-DD` (`YYYY-MM-DD HH:mm:ss` when there is a time of day); CSV bytes are decoded as UTF-8 with a Windows-1252 fallback.
- **Parsing runs in a Web Worker** (`parse-in-worker.ts` → `parse-worker.ts` → `parse-core.ts`, which holds the real logic). The buffer is transferred; errors cross `postMessage` as `{code, message}` data because `SpreadsheetError` loses its class there. The worker posts `{ started: true }` before parsing (`WorkerMessage` in `parse-core.ts`): a worker that fails BEFORE that (or never starts within `WORKER_START_TIMEOUT_MS`) is retried on the main thread from a backup copy of the buffer; one that dies AFTER it is reported as `FILE_TOO_COMPLEX` and is never retried (it would freeze the page). If `Worker` is missing or fails to load, the same `handleParseRequest` runs on the main thread, so a silent fallback can hide a broken worker bundle: the e2e "Web Worker" tests spy on `window.Worker` for that reason. jsdom has no `Worker`, so unit tests cover `parse-core` and the fallback only. CSP already allows `worker-src 'self' blob:`.
- **Date-times**: `splitTime`/`reformatDate` (`lib/validation/dates.ts`) let `NORMALIZE_DATE`, the profiler and `SORT_ROWS` accept `"2024-12-31 14:30:00"`: the date is reformatted, the time is kept (and used as a tiebreaker when sorting).
- **Column renames must stay unique**: `RENAME_COLUMN` and `MAP_COLUMNS` go through `assertRenamedColumnsAreUnique` (`transformations/unique-names.ts`) and throw on blank or duplicate names (case-insensitive), because name-based resolution would otherwise become ambiguous.

### The operation whitelist (the central contract)

The AI may only emit operations from a fixed whitelist, and its output is never executed unvalidated. Adding or changing an operation means touching several places that must stay in sync:

1. `src/types/operations.ts` — `OPERATION_TYPES` const, the per-operation interface, and the `Operation` union.
2. `src/schemas/operations.ts` — the matching Zod schema, registered in the `operationSchema` discriminated union. This is what validates AI output; types and schemas are mirrored by hand, not derived from each other.
3. `src/lib/transformations/engine.ts` — dispatch in `applyOperation` (column-scoped "clean" ops are listed in the `CLEAN_OPERATIONS` set and routed to `clean.ts`; others have their own module).
4. `src/lib/transformations/resolve-columns.ts` — if the operation references columns, add its case to `resolve()` (the switch is exhaustive, so TypeScript will force this).
5. A colocated `*.test.ts`.

`lib/ai/system-prompt.ts` injects `PLANNABLE_OPERATION_TYPES` automatically, so the prompt needs no manual update — but add an example there if the model keeps getting a new operation's shape wrong (the prompt already has explicit field-name corrections for `columns`/`FILTER_ROWS`/date formats). Plan limits (≤20 operations, prompt ≤2000 chars, ≤10 datasets) are enforced in `schemas/ai-plan.ts`.

**Engine gotchas:**
- Engine functions are pure: they return a new `Dataset` plus `CellChange[]`; nothing mutates inputs.
- **Column references are validated before every operation** (`applyOperation` → `resolveOperationColumns`): exact `columnId`, else a *unique* case-insensitive name match, else the operation throws. Without this, a hallucinated key column made `REMOVE_DUPLICATES` collapse the dataset to one row. Don't bypass it by calling `applyClean`/`applyDeduplicate` from UI code.
- `executePlan` catches per-operation errors and records them as `OPERATION_FAILED` warnings (pt-BR, prefixed with the operation number) instead of throwing. `cellsChanged` is exact; `changes` is capped at `LIMITS.MAX_RECORDED_CHANGES` — never `push(...bigArray)` (stack overflow on large files) and never assume `changes.length === cellsChanged`.
- `mergeDatasets` refuses a result over `LIMITS.MAX_ROWS` rows (and a source column that would exceed `MAX_COLUMNS`) before building anything: imports are capped, so merges must be too.
- **Join by key ("PROCV")** (`lib/merge/join-datasets.ts`, `join-tool.tsx`): the Consolidar module switches between stacking files (`MergeTool`) and joining two files by key (`JoinTool`). Like compare, keys are passed by column id or name, paired by position (composite keys supported), and normalized with `normalizeKeyText` (exported from `compare-datasets.ts`; reuse it, do not fork key matching). Empty keys never match. `onMultiple: "first"` is the Excel behavior, `"all"` repeats the left row per match. The row limit (`MAX_ROWS`) and column limit are checked BEFORE building, and added columns get unique names (`Nome (arquivo)`, then `... 2`). The result is a NEW dataset (`addDataset`); the originals never change. Shared form pieces (`SelectField`, `Metric`, `ErrorMessage`) live in `multi-dataset-ui.tsx`.
- `REMOVE_DUPLICATES` never treats rows with an all-empty key as duplicates. Text operations on phones/documents also accept numeric cells (`toText` in `lib/utils.ts`).
- `MERGE_DATASETS` / `COMPARE_DATASETS` / `RECONCILE_DATASETS` stay in the whitelist type but are **not offered to the AI** (`MULTI_DATASET_OPERATION_TYPES`), and `applyOperation` throws a pt-BR hint for them. The UI runs them directly from `multi-dataset-tools.tsx` (`mergeDatasets`/`compareDatasets`/`reconcileDatasets`); `executeMultiDatasetOperation` is not used by the UI.
- Money: `toCents` infers the decimal separator (`"149.90"`, `"1.234,56"`, `"R$ 10,00"`, `"(10,00)"` all work); `"1.234"` is read as pt-BR thousands. Numeric cells are rounded half-up from their decimal text (`centsFromPlain`), not via `value*100`, so `1.005` → 101 cents.

### Quality, recipes and reports (the "value" features)

- **Quality tab** (`lib/quality/diagnose.ts` + `quality-panel.tsx`): turns the profile into `fixes` (deterministic, one-click, each carrying the exact `Operation`) and `attention` items (need a human). Safe fixes only reformat; destructive ones (remove rows, blank cells) are listed apart and need confirmation. **The count on each fix is obtained by running the operation** (`applyOperation`), so it equals what the click changes — keep that invariant (a test enforces it). Column types come from the inferred type *or* the header name (`effectiveColumnType` in `lib/profiler/column-type.ts`): dirty columns fail the profiler's 80%-valid threshold, which is exactly when cleaning matters. The table header and the Quality tab's column summary use the same function; do NOT read `Dataset.columns[].inferredType` for display, import leaves it as the placeholder `"unknown"`.
- **Shared analysis cache** (`lib/quality/analysis.ts`): `getProfile`/`getHealth`/`getDiagnosis` memoize per Dataset *object* in WeakMaps. Datasets are immutable, so it never goes stale; use these instead of calling the heavy functions in render.
- **Recipes** (`lib/recipes/recipes.ts`, `use-recipes.ts`, `recipes-panel.tsx`): saved operation lists in localStorage, re-validated with `operationSchema` on every read (storage is untrusted) and replayed through the normal engine, so column resolution by name works on re-exported files. The hook is `useSyncExternalStore` with an empty server snapshot (hydration-safe) and guards every storage access.
- **Compare/Reconcile**: keys are passed **by column name**, never by id — two exports of one sheet order columns differently, so ids differ between files. `compareDatasets` supports composite keys, reports which *fields* changed (`differences[].fields`, `changedByColumn`) and reports keys as written in the data (grouping uses the normalized key, display does not). `reconcileDatasets` never guesses on a **repeated key** present in both files: it reports one `ambiguous` row (`countA`/`countB`) instead of pairing arbitrarily or inflating `onlyInA`/`onlyInB`. Status text for the UI and the XLSX report comes from one place, `reconcile/status-label.ts`.
- **Reports** (`lib/spreadsheet/export-report.ts`, client-only, dynamically imported): XLSX for comparison, reconciliation and the cleaning audit trail (`ChangesPreview`). Limits: `MAX_RECORDED_CHANGES` (audit) and `MAX_RECORDED_DIFFERENCES` (compare/reconcile); reports state when a list was truncated. Download goes through `lib/spreadsheet/download.ts`.
- `NORMALIZE_CASE` TITLE keeps Portuguese particles (da/de/do/das/dos/e) lower case; the AI prompt says so.

### AI planning and privacy

`ai-planning-panel.tsx` → `profileDataset` → `sanitizeDatasetProfiles` (**active dataset only**) → `fetch("/api/ai/plan")` → `app/api/ai/plan/route.ts` → `lib/ai/planner.ts` (Groq, `response_format: json_object`) → `operationPlanSchema.safeParse` → `finalizePlan` → plan stored in context → user reviews → `executePlan` on apply.

- `finalizePlan` (`lib/ai/finalize-plan.ts`) is the *semantic* check Zod can't do: it drops multi-dataset ops and ops on columns that don't exist in `datasets[0]` (the plan's target), repairs wrong ids by unique name, and adds a pt-BR warning for everything it drops.
- The route's guards, in order: same-origin check (`Origin` vs `Host`/`X-Forwarded-Host`), per-IP in-memory rate limit (`lib/server/rate-limit.ts`, best-effort per instance), body size cap (`AI_MAX_REQUEST_BYTES`), Zod. Limits live in `config/ai.ts`. Failures return safe pt-BR messages and a proper status (`PlanResult.status`); the raw provider error is only `console.error`'d, never sent to the client.
- `GROQ_MAX_TOKENS` must leave room for reasoning tokens on `gpt-oss` models (`reasoningEffortFor` sets `low` only for those; other models may reject the field).

- **Personal-data column names are refused**: `sanitizeDatasetProfile` throws `AiPrivacyError` (shown by the planning panel, nothing is sent) when a column *name* is an e-mail/CPF/CNPJ/phone, and `aiColumnProfileSchema` rejects the same on the server. Keep both when touching the profile.
- **No cell values ever go to Groq** — only column ids/names, inferred types, counts (`nonEmpty`/`empty`/`unique`) and aggregate tallies computed in `lib/ai/column-stats.ts` (e.g. how many values have extra spaces, how many are valid CPFs, which date formats appear) over a bounded sample (`LIMITS.MAX_AI_STATS_ROWS`). `sanitize-ai-context.ts` and `aiDatasetProfileSchema` enforce this and a test asserts no value appears in the payload. When adding a stat, keep it an integer tally.
- `planner.ts` is the only module that talks to the model (`status.ts` also touches `groq-sdk`, for the connectivity probe); model, timeouts, repair budget and token cap come from `src/config/ai.ts`. `generatePlan` accepts an injected `complete` function, which is how tests run it offline.
- **Repair loop**: Groq's JSON mode answers HTTP 400 `json_validate_failed` (with the text in `failed_generation`) when the model emits invalid JSON; `rejectedGeneration` turns that into the same repair round instead of a generic failure. An unusable reply (bad JSON, schema violation) is fed back to the model once (`GROQ_MAX_REPAIR_ATTEMPTS`) with the exact problems listed. One deadline (`GROQ_TOTAL_DEADLINE_MS`) covers retries and the repair; keep it below the 75s browser timeout in `ai-planning-panel.tsx`.
- **`system-prompt.ts` documents what each operation REALLY does** (e.g. `VALIDATE_EMAIL` empties invalid cells, `SPLIT_BY_VALUE` creates no columns). If you change an operation's behavior in `lib/transformations/`, update the prompt too, or the model will promise things the engine doesn't do.
- **Connectivity**: `GET /api/ai/status[?probe=1]` (`lib/ai/status.ts`) reports whether a key exists and, with `probe`, verifies key + model through a free `models.list` call (cached; `models.retrieve` 404s on ids containing a slash). The planning panel calls it on mount, shows "IA conectada · modelo X" or how to fix it, and disables generation only when no key exists.
- **Offline protocol tests**: `src/lib/ai/groq-wire.test.ts` points the real SDK at a local fake server via `GROQ_BASE_URL`, covering auth header, request body, retries, repair and error mapping without a key.
- Never `eval`/`new Function`/execute model text; the model only selects whitelisted operations.

### Export safety

CSV export (`lib/spreadsheet/export-csv.ts`) runs cell values AND column headers through `lib/export/sanitize-formula.ts`, which prefixes values starting with `=`, `+`, `-`, `@`, tab or CR with `'` (except plain signed numbers like `-149.90` and `+`-prefixed phone numbers, which are data and are left untouched; arithmetic such as `-2+3` is still quoted) and reports each protected cell (headers use `rowIndex -1`); `export-toolbar.tsx` tells the user how many were changed. XLSX writes strings as text cells, which Excel never evaluates. Keep new export paths going through it. Download names go through `safeFileName` (`lib/spreadsheet/download.ts`).

### Security layer (public deployment)

Full threat model and pre-launch checklist: `SECURITY.md`. What to keep intact when changing code:

- **CSP**: `src/proxy.ts` sets a per-request nonce + the `lib/security/csp.ts` policy on HTML pages; `app/layout.tsx` is async and reads `x-nonce` (`headers()`) for the inline theme script, so pages render per request. Never add another inline script without the nonce, never add `unsafe-inline`/`unsafe-eval` to `script-src` (dev-only eval is handled in `buildCsp`). `style-src` keeps `unsafe-inline` on purpose (React `style=` attributes). Other headers live in `next.config.ts`; `/api/*` gets `default-src 'none'`. The e2e "Security headers" tests and "Console health" tests catch regressions (CSP violations are console errors).
- **API routes** (`lib/server/request-guards.ts`, `rate-limit.ts`, `safe-log.ts`): order is origin/`Sec-Fetch-Site` → per-client limit → JSON content type (415) → streamed size cap → schema → global limit (charged only by requests that would reach Groq) → planner. `clientKey` uses platform headers, then the `X-Forwarded-For` entry `TRUSTED_PROXY_HOPS` places from the END (default 1 = the last; the first is client-forged), then `x-real-ip`, then a `User-Agent`+`Accept-Language` fingerprint (never one shared bucket for everybody). `isCrossOrigin` uses the first `X-Forwarded-Host` of a chain. `rate-limit.ts` keeps its Map ordered by last counted request so expiry and eviction are O(1) amortized (do not reintroduce a full-table prune per request). Errors sent to the client are fixed messages; log with `describeError`, never the raw SDK error.
- **Untrusted input**: every schema string is bounded (`LIMITS.MAX_COLUMN_NAME_LENGTH`, cut on import); XLSX goes through `spreadsheet/zip-guard.ts` (zip-bomb check) before ExcelJS; header names `__proto__`/`constructor`/`prototype` get a suffix (`safeHeaderName`); maps keyed by column names from files must not use the plain `{}` prototype. The AI payload never contains cell values or the file name.
- ExcelJS is browser-only and listed in `serverExternalPackages`. `package.json` overrides `uuid`/`unzipper` to patched versions; CI fails on high/critical `npm audit` (remaining moderate advisories are documented in `SECURITY.md`).

### Domain modules worth knowing

- `lib/validation/` — Brazilian-specific validators (CPF, CNPJ, phone, email, dates); `lib/transformations/normalize-phone.ts` / `normalize-date.ts` build on them.
- `lib/reconcile/money.ts` — tolerant BRL/currency parsing; reconciliation works in **integer cents** (`toleranceCents`) to avoid float error.
- Styling: Tailwind v4 (no `tailwind.config`; design tokens are CSS variables in `app/globals.css` with a `.dark` class theme set by an inline init script in `layout.tsx`). UI primitives are in `components/ui/primitives.tsx`; use `cn()` from `lib/cn.ts` for class merging.
