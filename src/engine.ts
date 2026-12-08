import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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

function isWorkspaceRepoDir(dirPath: string): boolean {
  return (
    existsSync(path.join(dirPath, 'package.json')) ||
    existsSync(path.join(dirPath, '.git')) ||
    existsSync(path.join(dirPath, 'supabase'))
  );
}

/**
 * Scans direct child directories of a workspace and returns Repo Health
 * for each detected repository, sorted by repository name.
 */
export function inspectWorkspaceHealth(workspaceDir = process.cwd()): WorkspaceHealthReport {
  const resolvedDir = path.resolve(workspaceDir);
  const entries = readdirSync(resolvedDir, { withFileTypes: true });
  const repos: RepoHealthReport[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.') || IGNORED_WORKSPACE_DIRS.has(entry.name)) continue;

    const childDir = path.join(resolvedDir, entry.name);
    if (!isWorkspaceRepoDir(childDir)) continue;

    repos.push(inspectRepoHealth(childDir));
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

  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
  } catch {
    return empty;
  }

  const existingScripts = (pkg.scripts as Record<string, string> | undefined) ?? {};
  const existingDeps = (pkg.dependencies as Record<string, string> | undefined) ?? {};
  const existingDevDeps = (pkg.devDependencies as Record<string, string> | undefined) ?? {};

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
    if (!(k in existingDeps)) {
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
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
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

      const absPath = path.join(rootDir, file.relativePath);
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
      writeFileSync(absPath, file.content, 'utf8');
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
