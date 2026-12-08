---
name: stamp
description: Inspect Repo Health and stamp composable, non-destructive convention modules (anchor, pglite-rls, env-zod, ci-node, supabase-ssr, mcp-tool, envguard, relay) into new or existing repos.
---

# stamp Workflow

Use `stamp`'s MCP tools when bootstrapping a new repository or retrofitting missing conventions into an existing one.

## 1. Diagnose First (`inspect_repo_health` or `inspect_workspace_health`)

- Call `inspect_repo_health` to detect a single repository's **Stack Profile** (`next`, `expo`, `supabase`, `prisma`, `typescript`, `mcp`) and see which **Stamp Modules** are already installed vs. recommended.
- Call `inspect_workspace_health` (or run `stamp doctor --workspace`) to scan all direct child repositories (including monorepo `apps/*` and `packages/*`) and get a single **Repo Health** matrix.

## 2. Preview Before Writing (`apply_modules` with `dryRun: true`)

- Call `apply_modules` with `dryRun: true` first to preview which files will be created or skipped and which `package.json` keys are suggested.

## 3. Apply Non-Destructively

- Call `apply_modules` with the approved module IDs (and `applyPkg: true` only when the developer wants missing `scripts`/`dependencies`/`devDependencies` merged into `package.json`).
- Existing files are skipped by default unless `force: true` is explicitly requested.
