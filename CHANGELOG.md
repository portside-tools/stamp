# Changelog

All notable changes to this project will be documented in this file.

## [0.3.1] - 2026-12-12

### Features

- implement v0.3.1 milestone issues (#4-#7) (#9)
- compact MCP responses and sync anchor, pgcheck, and release workflow templates (#3)
- add CI Node 20/22 matrix, test typechecking, and ci-node release workflow (#2)

### Bug Fixes

- apply 0.3.x fixes, backfill changelog, and use CHANGELOG.md in release workflow

## [0.3.0] - 2026-12-08

### Features

- **`src/` Directory Layout Detection (`src/detect.ts`)**:
  - Added `usesSrcDir` detection to the **Stack Profile** detector so `env-zod` and `supabase-ssr` automatically place files under `src/lib/` when a repository uses a `src/` layout, or `lib/` otherwise.
- **`envguard` & `relay` Stamp Modules (`src/modules.ts`)**:
  - Added the `envguard` module to stamp stack-adapted `.env.example` templates (tailored to Expo, Next.js, Supabase, and Node) alongside `.envguard.gitignore.snippet` hygiene rules.
  - Added the `relay` module to stamp a gitignored `.relay/.gitignore` and starter `.relay/HANDOFF.md` for lightweight agent session handoffs.
- **Monorepo Workspace Scanning (`src/engine.ts`)**:
  - Extended `inspectWorkspaceHealth` (`stamp doctor --workspace` and `inspect_workspace_health`) to scan monorepo `apps/*` and `packages/*` subdirectories in addition to direct child repositories.

### Bug Fixes & Polish

- **CLI & Windows Atomic Write Hardening**:
  - Added `stamp --version` / `-v` and `stamp list --help` / `-h` support in `src/index.ts`.
  - Added retry-on-`EPERM`/`EACCES` for atomic temp-file renames on Windows and preserved original `package.json` indentation and CRLF/LF line endings in `handlePackageMerge`.
  - Updated `mcp-tool` scaffolding to include `.github/workflows/release.yml` (extracting release notes from `CHANGELOG.md` via `--notes-file`) and tightened `isInstalled` detection to verify `@modelcontextprotocol/sdk` in `package.json`.

## [0.2.0] - 2026-12-08

### Features

- **Workspace Doctor & `inspect_workspace_health` MCP Tool**:
  - Added `inspectWorkspaceHealth` in `src/engine.ts`, `--workspace` flag support on `stamp doctor`, and the `inspect_workspace_health` MCP tool in `src/server.ts` to audit multiple repositories at once and render a **Repo Health** matrix.
- **Release Workflow**:
  - Added `.github/workflows/release.yml` for tag-triggered (`v*`) npm publishing with provenance and automated GitHub Release creation.

### Bug Fixes

- **Hardening Modules, Detection & Atomic Package Merges**:
  - Improved `detectStackProfile` (`src/detect.ts`) to inspect `app.json` for an `expo` key before tagging a repo as Expo and to recognize `next.config.cjs`.
  - Hardened `applyModules` and `handlePackageMerge` (`src/engine.ts`) with path-traversal guards (refusing writes outside the repo root), atomic temp-file writes (`writeFileAtomic`), plain-object validation, and cross-checking `devDependencies` before suggesting duplicate dependencies.
  - Synced MCP server version dynamically from `package.json` and derived `ModuleIdSchema` directly from `ALL_MODULE_IDS`.
  - Restored clean UTF-8 encoding in `README.md` and `package.json`, and added `assets/stamp-pixel.svg`.

## [0.1.0] - 2026-12-08

### Features

- **Stack Profile Detector & 6 Composable Stamp Modules (`src/detect.ts`, `src/modules.ts`, `src/types.ts`)**:
  - Implemented `detectStackProfile` to inspect `package.json` and repository files for `next`, `expo`, `supabase`, `prisma`, `typescript`, `mcp`, `node`, and package manager (`npm`, `pnpm`, `yarn`).
  - Added 6 initial composable modules: `anchor` (`GLOSSARY.md`, `.anchor/invariants.md`, `docs/adr/0001-initial-architecture.md`), `pglite-rls` (`vitest.config.ts` + `supabase/__tests__/rls.test.ts` wired to `@saksia/pgcheck`), `env-zod` (`lib/env.ts` + `.env.example`), `ci-node` (`.github/workflows/ci.yml` with `corepack` support for pnpm/yarn), `supabase-ssr` (`lib/supabase/{client,server,middleware}.ts`), and `mcp-tool` (full `@saksia/*` TypeScript MCP + CLI + `SKILL.md` + Anchor + CI + test scaffold).
- **Repo Health Doctor, Non-Destructive Applier & Package Merge (`src/engine.ts`)**:
  - Added `listModules`, `inspectRepoHealth`, and non-destructive `applyModules` (skipping existing files unless `--force`, supporting `--dry-run` previews, and opt-in `package.json` script/dependency merging via `--apply-pkg` / `applyPkg: true` without overwriting existing keys).
- **CLI, Stdio MCP Server & Agent Skill (`src/cli.ts`, `src/server.ts`, `src/index.ts`, `skills/stamp/SKILL.md`)**:
  - Added `stamp list`, `stamp doctor`, `stamp add <module...>` (with `--dir`, `--name`, `--dry-run`, `--force`, `--apply-pkg`, `--json`), and `stamp mcp`.
  - Exposed `list_modules`, `inspect_repo_health`, and `apply_modules` over stdio MCP, backed by the `test/stamp.test.ts` Vitest suite and Anchor governance (`GLOSSARY.md`, `.anchor/invariants.md`, `docs/adr/0001-additive-non-destructive-modules.md`).

[0.3.1]: https://github.com/portside-tools/stamp/compare/v0.3.0...v0.3.1
