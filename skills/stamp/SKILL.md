---
name: stamp
description: Inspect Repo Health and stamp composable, non-destructive convention modules (anchor, pglite-rls, env-zod, ci-node, supabase-ssr, mcp-tool, envguard, relay) into new or existing repos.
---

# stamp Workflow (CLI-First)

Run `stamp` via its CLI to avoid always-on MCP overhead for infrequent bootstrap/retrofit tasks (invoke via `node <workspace>/stamp/dist/index.js` for local clones or `npx -y @saksia/stamp` — on Windows PowerShell 5.1, prefer `node <path>/dist/index.js` or `npx.cmd` to avoid `.ps1` execution-policy errors).

*(If the `stamp` MCP server is explicitly enabled in this session via `--profile full`, you may call `list_modules`, `inspect_repo_health`, `inspect_workspace_health`, or `apply_modules` instead.)*

## 1. Diagnose First

- Single repository:
  ```bash
  stamp doctor --dir <repo>
  ```
- Multi-repo or monorepo workspace (`apps/*`, `packages/*`):
  ```bash
  stamp doctor --workspace --dir <workspace>
  ```

## 2. Preview Before Writing

- Preview created/skipped files and `package.json` suggestions without writing to disk:
  ```bash
  stamp add <module...> --dir <repo> --dry-run
  ```

## 3. Apply Non-Destructively

- Apply approved modules (pass `--apply-pkg` only when the developer wants missing `scripts`/`dependencies`/`devDependencies` merged into `package.json`; existing files are skipped unless `--force` is explicitly requested):
  ```bash
  stamp add <module...> --dir <repo> [--apply-pkg]
  ```
