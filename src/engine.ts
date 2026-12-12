import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { detectStackProfile } from './detect.js';
import { ALL_MODULE_IDS, STAMP_MODULES } from './modules.js';
import type {
  ApplyModulesOptions,
  ApplyModulesResult,
  FileApplyAction,
  ModuleId,
  ModuleRecommendation,
  PackageMergeSummary,
  PackageSuggestion,
  RepoHealthReport,
  WorkspaceHealthReport,
} from './types.js';

export * from './types.js';
export { detectStackProfile } from './detect.js';
export { ALL_MODULE_IDS, STAMP_MODULES } from './modules.js';

export function isValidModuleId(value: string): value is ModuleId {
  return (ALL_MODULE_IDS as string[]).includes(value);
}

/** Lists all available Stamp Modules. */
export function listModules(): Array<{ id: ModuleId; title: string; description: string }> {
  return ALL_MODULE_IDS.map((id) => {
    const mod = STAMP_MODULES[id];
    return { id: mod.id, title: mod.title, description: mod.description };
  });
}

function buildRecommendationReason(id: ModuleId, traits: string[]): string {
  switch (id) {
    case 'anchor':
      return 'Missing GLOSSARY.md / .anchor/invariants.md for AI drift protection.';
    case 'pglite-rls':
      return `Detected ${traits.includes('supabase') ? 'Supabase' : 'Prisma'} without a PGlite RLS test suite.`;
    case 'env-zod':
      return 'Missing Zod runtime env validation (lib/env.ts) and .env.example.';
    case 'ci-node':
      return 'Missing .github/workflows/ci.yml for automated Node verification.';
    case 'supabase-ssr':
      return 'Detected Next.js + Supabase without @supabase/ssr server helpers.';
    case 'mcp-tool':
      return 'Directory has no package.json — can scaffold a new @saksia/* MCP tool.';
    case 'envguard':
      return 'Missing .env.example or .env gitignore hygiene baseline for @saksia/envguard.';
    case 'relay':
      return 'Missing .relay/ starter handoff directory for @saksia/relay session continuity.';
  }
}

/**
 * Inspects a repository's Stack Profile and returns Repo Health:
 * installed modules, stack-appropriate missing recommendations, and optional modules.
 */
export function inspectRepoHealth(rootDir = process.cwd()): RepoHealthReport {
  const profile = detectStackProfile(rootDir);
  const installed: ModuleId[] = [];
  const recommended: ModuleRecommendation[] = [];
  const optional: ModuleId[] = [];

  for (const id of ALL_MODULE_IDS) {
    const mod = STAMP_MODULES[id];
    if (mod.isInstalled(profile.rootDir)) {
      installed.push(id);
      continue;
    }
    if (mod.appliesTo(profile)) {
      recommended.push({
        id,
        title: mod.title,
        reason: buildRecommendationReason(id, profile.traits),
      });
    } else {
      optional.push(id);
    }
  }

  return {
    rootDir: profile.rootDir,
    repoName: profile.repoName,
    traits: profile.traits,
    installed,
    recommended,
    optional,
  };
}

const IGNORED_WORKSPACE_DIRS = new Set(['node_modules', 'dist']);
const MONOREPO_CONTAINER_DIRS = new Set(['apps', 'packages']);

function isWorkspaceRepoDir(dirPath: string): boolean {
  return (
    existsSync(path.join(dirPath, 'package.json')) ||
    existsSync(path.join(dirPath, '.git')) ||
    existsSync(path.join(dirPath, 'supabase'))
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function isRetryableWindowsRenameError(err: unknown): boolean {
  if (process.platform !== 'win32' || typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: string }).code;
  return code === 'EPERM' || code === 'EACCES';
}

function writeFileAtomic(targetPath: string, content: string): void {
  const tmpPath = `${targetPath}.stamp.tmp.${process.pid}.${randomBytes(6).toString('hex')}`;
  try {
    writeFileSync(tmpPath, content, 'utf8');
    const maxAttempts = 4;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        renameSync(tmpPath, targetPath);
        return;
      } catch (err) {
        if (attempt < maxAttempts && isRetryableWindowsRenameError(err)) {
          sleepSync(attempt * 20);
          continue;
        }
        throw err;
      }
    }
  } catch (err) {
    if (existsSync(tmpPath)) {
      try {
        unlinkSync(tmpPath);
      } catch {
        // Best-effort cleanup
      }
    }
    throw err;
  }
}

/**
 * Scans direct child directories of a workspace and returns Repo Health
 * for each detected repository, sorted by repository name.
 */
export function inspectWorkspaceHealth(workspaceDir = process.cwd()): WorkspaceHealthReport {
  const resolvedDir = path.resolve(workspaceDir);
  let entries;
  try {
    entries = readdirSync(resolvedDir, { withFileTypes: true });
  } catch {
    return {
      workspaceDir: resolvedDir,
      totalRepos: 0,
      repos: [],
    };
  }

  const repos: RepoHealthReport[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.') || IGNORED_WORKSPACE_DIRS.has(entry.name)) continue;

    const childDir = path.join(resolvedDir, entry.name);
    try {
      if (
        MONOREPO_CONTAINER_DIRS.has(entry.name) &&
        !existsSync(path.join(childDir, '.git'))
      ) {
        let foundSubPackages = false;
        const subEntries = readdirSync(childDir, { withFileTypes: true });
        for (const sub of subEntries) {
          if (!sub.isDirectory()) continue;
          if (sub.name.startsWith('.') || IGNORED_WORKSPACE_DIRS.has(sub.name)) continue;
          const subDir = path.join(childDir, sub.name);
          try {
            if (!isWorkspaceRepoDir(subDir)) continue;
            repos.push(inspectRepoHealth(subDir));
            foundSubPackages = true;
          } catch {
            // Skip unreadable sub-package without aborting workspace scan
          }
        }
        if (foundSubPackages) continue;
      }

      if (!isWorkspaceRepoDir(childDir)) continue;
      repos.push(inspectRepoHealth(childDir));
    } catch {
      // Skip unreadable or broken child directories without aborting workspace scan
    }
  }

  repos.sort((a, b) => a.repoName.localeCompare(b.repoName));

  return {
    workspaceDir: resolvedDir,
    totalRepos: repos.length,
    repos,
  };
}

function mergePackageSuggestions(suggestions: PackageSuggestion[]): PackageSuggestion {
  const merged: PackageSuggestion = {};
  for (const s of suggestions) {
    if (s.scripts) merged.scripts = { ...(merged.scripts ?? {}), ...s.scripts };
    if (s.dependencies) {
      merged.dependencies = { ...(merged.dependencies ?? {}), ...s.dependencies };
    }
    if (s.devDependencies) {
      merged.devDependencies = { ...(merged.devDependencies ?? {}), ...s.devDependencies };
    }
  }
  return merged;
}

function handlePackageMerge(
  rootDir: string,
  suggested: PackageSuggestion,
  applyPkg: boolean,
  dryRun: boolean,
): PackageMergeSummary {
  const pkgPath = path.join(rootDir, 'package.json');
  const empty: PackageMergeSummary = {
    applied: false,
    addedScripts: [],
    addedDependencies: [],
    addedDevDependencies: [],
    suggested,
  };

  if (!existsSync(pkgPath)) {
    return empty;
  }

  let rawText: string;
  let pkgRaw: unknown;
  try {
    rawText = readFileSync(pkgPath, 'utf8');
    pkgRaw = JSON.parse(rawText);
  } catch {
    return empty;
  }

  const eol = rawText.includes('\r\n') ? '\r\n' : '\n';
  const indentMatch = rawText.match(/^[ \t]+(?=")/m);
  const indent = indentMatch ? indentMatch[0] : 2;

  if (!isPlainObject(pkgRaw)) {
    return empty;
  }
  const pkg = pkgRaw;

  const existingScripts: Record<string, string> = isPlainObject(pkg.scripts)
    ? (pkg.scripts as Record<string, string>)
    : {};
  const existingDeps: Record<string, string> = isPlainObject(pkg.dependencies)
    ? (pkg.dependencies as Record<string, string>)
    : {};
  const existingDevDeps: Record<string, string> = isPlainObject(pkg.devDependencies)
    ? (pkg.devDependencies as Record<string, string>)
    : {};

  const addedScripts: string[] = [];
  const addedDependencies: string[] = [];
  const addedDevDependencies: string[] = [];

  for (const [k, v] of Object.entries(suggested.scripts ?? {})) {
    if (!(k in existingScripts)) {
      addedScripts.push(k);
      if (applyPkg && !dryRun) existingScripts[k] = v;
    }
  }
  for (const [k, v] of Object.entries(suggested.dependencies ?? {})) {
    if (!(k in existingDeps) && !(k in existingDevDeps)) {
      addedDependencies.push(k);
      if (applyPkg && !dryRun) existingDeps[k] = v;
    }
  }
  for (const [k, v] of Object.entries(suggested.devDependencies ?? {})) {
    if (!(k in existingDevDeps) && !(k in existingDeps)) {
      addedDevDependencies.push(k);
      if (applyPkg && !dryRun) existingDevDeps[k] = v;
    }
  }

  const hasChanges =
    addedScripts.length > 0 || addedDependencies.length > 0 || addedDevDependencies.length > 0;

  if (applyPkg && !dryRun && hasChanges) {
    if (addedScripts.length > 0) pkg.scripts = existingScripts;
    if (addedDependencies.length > 0) pkg.dependencies = existingDeps;
    if (addedDevDependencies.length > 0) pkg.devDependencies = existingDevDeps;
    let serialized = `${JSON.stringify(pkg, null, indent)}\n`;
    if (eol === '\r\n') {
      serialized = serialized.replace(/\n/g, '\r\n');
    }
    writeFileAtomic(pkgPath, serialized);
  }

  return {
    applied: applyPkg && !dryRun && hasChanges,
    addedScripts,
    addedDependencies,
    addedDevDependencies,
    suggested,
  };
}

/**
 * Stamps one or more Stamp Modules into a repository non-destructively.
 */
export function applyModules(options: ApplyModulesOptions): ApplyModulesResult {
  const rootDir = path.resolve(options.rootDir ?? process.cwd());
  const dryRun = options.dryRun === true;
  const force = options.force === true;
  const applyPkg = options.applyPkg === true;

  if (!options.modules || options.modules.length === 0) {
    throw new Error(`At least one module is required. Available: ${ALL_MODULE_IDS.join(', ')}`);
  }

  for (const id of options.modules) {
    if (!isValidModuleId(id)) {
      throw new Error(`Unknown module "${id}". Available: ${ALL_MODULE_IDS.join(', ')}`);
    }
  }

  const profile = detectStackProfile(rootDir);
  const actions: FileApplyAction[] = [];
  const pkgSuggestions: PackageSuggestion[] = [];
  const notes: string[] = [];
  const seenPaths = new Set<string>();

  for (const id of options.modules) {
    const rendered = STAMP_MODULES[id].render(profile, { name: options.name });
    if (rendered.pkg) pkgSuggestions.push(rendered.pkg);
    if (rendered.notes) notes.push(...rendered.notes);

    for (const file of rendered.files) {
      if (seenPaths.has(file.relativePath)) continue;
      seenPaths.add(file.relativePath);

      const absPath = path.resolve(rootDir, file.relativePath);
      const relCheck = path.relative(rootDir, absPath);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
        throw new Error(`Refusing to write outside repository root: ${file.relativePath}`);
      }

      const exists = existsSync(absPath);

      if (exists && !force) {
        actions.push({ relativePath: file.relativePath, status: 'skipped' });
        continue;
      }

      if (dryRun) {
        actions.push({
          relativePath: file.relativePath,
          status: exists ? 'would-overwrite' : 'would-create',
        });
        continue;
      }

      mkdirSync(path.dirname(absPath), { recursive: true });
      writeFileAtomic(absPath, file.content);
      actions.push({
        relativePath: file.relativePath,
        status: exists ? 'overwritten' : 'created',
      });
    }
  }

  const mergedPkg = mergePackageSuggestions(pkgSuggestions);
  const packageMerge = handlePackageMerge(rootDir, mergedPkg, applyPkg, dryRun);

  return {
    ok: true,
    rootDir,
    dryRun,
    modules: options.modules,
    files: actions,
    packageMerge,
    notes: Array.from(new Set(notes)),
  };
}

export function formatModulesMarkdown(): string {
  const lines = ['## Available Stamp Modules', '', '| Module | Title | Description |', '| --- | --- | --- |'];
  for (const mod of listModules()) {
    lines.push(`| \`${mod.id}\` | ${mod.title} | ${mod.description} |`);
  }
  return lines.join('\n');
}

export function formatHealthMarkdown(report: RepoHealthReport): string {
  const lines: string[] = [];
  lines.push(`## Repo Health — \`${report.repoName}\``);
  lines.push('');
  lines.push(`- **Stack Profile:** ${report.traits.length > 0 ? report.traits.map((t) => `\`${t}\``).join(', ') : '_empty / unknown_'}`);
  lines.push(`- **Installed:** ${report.installed.length > 0 ? report.installed.map((m) => `\`${m}\``).join(', ') : '_none_'}`);

  if (report.recommended.length > 0) {
    lines.push('');
    lines.push('### Recommended Missing Modules');
    for (const rec of report.recommended) {
      lines.push(`- **\`${rec.id}\`** (${rec.title}) — ${rec.reason}`);
    }
    lines.push('');
    lines.push(`Quick apply: \`stamp add ${report.recommended.map((r) => r.id).join(' ')} --dry-run\``);
  } else {
    lines.push('');
    lines.push('All applicable Stamp Modules are already installed.');
  }

  return lines.join('\n');
}

export function formatWorkspaceHealthMarkdown(report: WorkspaceHealthReport): string {
  const label = path.basename(report.workspaceDir) || report.workspaceDir;
  const repoCountLabel = `${report.totalRepos} ${report.totalRepos === 1 ? 'repo' : 'repos'}`;
  const lines: string[] = [
    `## Workspace Repo Health — \`${label}\` (${repoCountLabel})`,
    '',
  ];

  if (report.repos.length === 0) {
    lines.push('_No repositories detected in workspace._');
    return lines.join('\n');
  }

  lines.push('| Repo | Stack Profile | Installed | Recommended Missing |');
  lines.push('| --- | --- | --- | --- |');

  for (const repo of report.repos) {
    const traits =
      repo.traits.length > 0 ? repo.traits.map((t) => `\`${t}\``).join(', ') : '_none_';
    const installed =
      repo.installed.length > 0 ? repo.installed.map((m) => `\`${m}\``).join(', ') : '_none_';
    const recommended =
      repo.recommended.length > 0
        ? repo.recommended.map((r) => `\`${r.id}\``).join(', ')
        : '_none_';
    lines.push(`| \`${repo.repoName}\` | ${traits} | ${installed} | ${recommended} |`);
  }

  return lines.join('\n');
}

export function formatApplyMarkdown(result: ApplyModulesResult): string {
  const lines: string[] = [];
  lines.push(`## Stamp Apply${result.dryRun ? ' [DRY RUN]' : ''} — ${result.modules.map((m) => `\`${m}\``).join(', ')}`);
  lines.push('');
  for (const f of result.files) {
    lines.push(`- \`[${f.status}]\` \`${f.relativePath}\``);
  }

  const pm = result.packageMerge;
  const totalPkg =
    pm.addedScripts.length + pm.addedDependencies.length + pm.addedDevDependencies.length;
  if (totalPkg > 0) {
    lines.push('');
    lines.push(
      pm.applied
        ? '### Package Merge (Applied to `package.json`)'
        : '### Package Merge Suggestions (pass `--apply-pkg` to write)',
    );
    if (pm.addedScripts.length > 0) lines.push(`- **scripts:** ${pm.addedScripts.join(', ')}`);
    if (pm.addedDependencies.length > 0) {
      lines.push(`- **dependencies:** ${pm.addedDependencies.join(', ')}`);
    }
    if (pm.addedDevDependencies.length > 0) {
      lines.push(`- **devDependencies:** ${pm.addedDevDependencies.join(', ')}`);
    }
  }

  if (result.notes.length > 0) {
    lines.push('');
    lines.push('### Notes');
    for (const n of result.notes) lines.push(`- ${n}`);
  }

  return lines.join('\n');
}
