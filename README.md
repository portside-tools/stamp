<p align="center">
  <img src="assets/stamp-pixel.svg" alt="stamp" width="112" height="112" />
</p>

# stamp — Modular, Non-Destructive Stack & Convention Stamper

[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat&logo=node.js&logoColor=white)](https://nodejs.org/)
[![MCP SDK](https://img.shields.io/badge/MCP-SDK_1.32-111111?style=flat&logo=modelcontextprotocol&logoColor=white)](https://modelcontextprotocol.io/)
[![Zod](https://img.shields.io/badge/Zod-4.6-3E67B1?style=flat&logo=zod&logoColor=white)](https://zod.dev/)
[![Vitest](https://img.shields.io/badge/Vitest-5.1-6E9F18?style=flat&logo=vitest&logoColor=white)](https://vitest.dev/)
[![GitHub Actions](https://img.shields.io/badge/CI-GitHub_Actions-2088FF?style=flat&logo=githubactions&logoColor=white)](https://github.com/portside-tools/stamp/actions)
[![Agent-Agnostic](https://img.shields.io/badge/Agents-Antigravity_%7C_Claude_%7C_Cursor-6C47FF?style=flat)](https://modelcontextprotocol.io/)

An agent-agnostic **CLI, MCP server, and Skill bundle** that inspects a repository's **Stack Profile** and stamps composable, non-destructive **Stamp Modules** into new or existing repositories.

---

## Why It Exists

Framework CLIs (`create-next-app`, `create-expo-app`, `nest new`) only generate the bare framework—leaving every project to hand-copy Anchor governance, PGlite RLS tests, Zod env validation, GitHub Actions CI, and `@supabase/ssr` helpers. Heavy generators (Yeoman, Plop, Nx) are overkill for solo/small-team polyrepos.

`stamp` keeps conventions **loose per project type**: run `stamp doctor` to see what fits a repo, preview with `--dry-run`, and stamp only the exact modules you want without clobbering existing files.

---

## Core Design

### 8 Composable Stamp Modules

| Module | What It Stamps | Adapts To |
|---|---|---|
| `anchor` | `GLOSSARY.md`, `.anchor/invariants.md`, `docs/adr/0001-initial-architecture.md` | Repo name |
| `pglite-rls` | `vitest.config.ts` (30s timeout) + `supabase/__tests__/rls.test.ts` wired to `@saksia/pgcheck` | Supabase repos |
| `env-zod` | `lib/env.ts` (or `src/lib/env.ts`) Zod validator + `.env.example` | `src/` layout + Expo / Next.js / Supabase / Node |
| `ci-node` | `.github/workflows/ci.yml` | Detected `package.json` scripts & package manager (`corepack` for pnpm/yarn) |
| `supabase-ssr` | `lib/supabase/` (or `src/lib/supabase/`) `{client,server,middleware}.ts` (`@supabase/ssr`) | `src/` layout + Next.js + Supabase repos |
| `mcp-tool` | Full `@saksia/*` TypeScript MCP + CLI + `SKILL.md` + Anchor + CI + test scaffold | New `@saksia/*` tool repos |
| `envguard` | Stack-adapted `.env.example` + `.envguard.gitignore.snippet` hygiene | Expo / Next.js / Supabase / Node |
| `relay` | Gitignored `.relay/.gitignore` + starter `.relay/HANDOFF.md` | Any repo |

### Safety Guarantees
- **Non-destructive by default**: skips existing files unless `--force` is passed.
- **Dry-run preview**: `--dry-run` / `dryRun: true` shows every `would-create`, `would-overwrite`, and `skipped` file before writing.
- **Opt-in Package Merge**: `package.json` is never mutated silently; suggested missing `scripts`/`dependencies`/`devDependencies` are reported and merged only when `--apply-pkg` / `applyPkg: true` is passed (never overwriting existing keys).

---

## MCP Tools (Agent-First Loop)

| Tool | When to Call | What It Returns |
|---|---|---|
| `list_modules` | To browse available **Stamp Modules** | Module IDs, titles, descriptions, and Markdown table |
| `inspect_repo_health` | Before retrofitting a repo | Detected **Stack Profile**, installed modules, and tailored missing recommendations |
| `inspect_workspace_health` | To audit a multi-repo or monorepo workspace | **Repo Health** matrix across direct child repos and monorepo `apps/*` / `packages/*` |
| `apply_modules` | To preview (`dryRun: true`) or stamp modules | Per-file status (`created`/`skipped`/`overwritten`), **Package Merge** summary, and next-step notes |

---

## CLI Usage

```bash
# List all available Stamp Modules
stamp list [--json]

# Diagnose a repo's Stack Profile and missing modules
stamp doctor [--dir <path>] [--json]

# Scan all child repositories in a workspace and print a Repo Health Matrix
stamp doctor --workspace [--dir <path>] [--json]

# Preview or stamp one or more modules
stamp add anchor pglite-rls env-zod [--dir <path>] [--dry-run] [--force] [--apply-pkg] [--json]

# Scaffold a brand-new @saksia/* MCP tool
stamp add mcp-tool --dir ./my-tool --name my-tool

# Start the MCP server over stdio
stamp mcp
```

---

## Setup

### 1. Build Locally

```bash
npm install
npm run build
npm link
stamp doctor
```

### 2. Optional: Register MCP Server

> **CLI-first by default:** Because repo bootstrapping and retrofits are infrequent, `stamp` is designed to run **CLI-first** (via `node .../stamp/dist/index.js` or `npx @saksia/stamp`) with its `SKILL.md` so it adds zero idle MCP processes or schema tokens. If you prefer calling `stamp` over MCP (or installed via `portside-tools` `--profile full`), add `"stamp"` to your MCP client config:

```json
{
  "mcpServers": {
    "stamp": {
      "command": "node",
      "args": ["/absolute/path/to/stamp/dist/index.js"]
    }
  }
}
```

---

## Architecture

1. **Stack Profile Detector** (`src/detect.ts`): Inspects `package.json` and repo files to detect `next`, `expo`, `supabase`, `prisma`, `typescript`, `mcp`, `node`, and `src/` layout (`usesSrcDir`).
2. **Module Catalog** (`src/modules.ts`): 8 self-contained **Stamp Modules** with stack-aware templates and install detectors.
3. **Engine & Package Merge** (`src/engine.ts`): `listModules`, `inspectRepoHealth`, `inspectWorkspaceHealth`, non-destructive `applyModules`, opt-in `package.json` merge, and Markdown formatters.
4. **CLI & MCP Server** (`src/cli.ts`, `src/server.ts`, `src/index.ts`, `skills/stamp/SKILL.md`): Exposes `list_modules`, `inspect_repo_health`, `inspect_workspace_health`, and `apply_modules` over stdio MCP and CLI.
