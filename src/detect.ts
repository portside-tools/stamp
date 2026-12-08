import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { StackProfile, StackTrait } from './types.js';

interface PartialPkg {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

function readPackageJson(rootDir: string): PartialPkg | null {
  const pkgPath = path.join(rootDir, 'package.json');
  if (!existsSync(pkgPath)) return null;
  try {
    return JSON.parse(readFileSync(pkgPath, 'utf8')) as PartialPkg;
  } catch {
    return null;
  }
}

function detectPackageManager(rootDir: string): 'npm' | 'pnpm' | 'yarn' {
  if (existsSync(path.join(rootDir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(path.join(rootDir, 'yarn.lock'))) return 'yarn';
  return 'npm';
}

function hasExpoAppJson(rootDir: string): boolean {
  const appJsonPath = path.join(rootDir, 'app.json');
  if (!existsSync(appJsonPath)) return false;
  try {
    const parsed = JSON.parse(readFileSync(appJsonPath, 'utf8')) as unknown;
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      'expo' in parsed
    );
  } catch {
    return false;
  }
}

/**
 * Inspects a repository and builds its Stack Profile (traits, package manager, scripts).
 */
export function detectStackProfile(rootDir = process.cwd()): StackProfile {
  const absRoot = path.resolve(rootDir);
  const pkg = readPackageJson(absRoot);
  const allDeps = {
    ...(pkg?.dependencies ?? {}),
    ...(pkg?.devDependencies ?? {}),
  };

  const traits = new Set<StackTrait>();
  if (pkg) traits.add('node');

  if (
    'next' in allDeps ||
    existsSync(path.join(absRoot, 'next.config.ts')) ||
    existsSync(path.join(absRoot, 'next.config.mjs')) ||
    existsSync(path.join(absRoot, 'next.config.js')) ||
    existsSync(path.join(absRoot, 'next.config.cjs'))
  ) {
    traits.add('next');
  }

  if ('expo' in allDeps || (hasExpoAppJson(absRoot) && !traits.has('next'))) {
    traits.add('expo');
  }

  if (
    '@supabase/supabase-js' in allDeps ||
    '@supabase/ssr' in allDeps ||
    existsSync(path.join(absRoot, 'supabase'))
  ) {
    traits.add('supabase');
  }

  if ('prisma' in allDeps || '@prisma/client' in allDeps || existsSync(path.join(absRoot, 'prisma'))) {
    traits.add('prisma');
  }

  if ('typescript' in allDeps || existsSync(path.join(absRoot, 'tsconfig.json'))) {
    traits.add('typescript');
  }

  if ('@modelcontextprotocol/sdk' in allDeps) {
    traits.add('mcp');
  }

  const rawName = pkg?.name?.replace(/^@[^/]+\//, '') || path.basename(absRoot);

  return {
    rootDir: absRoot,
    repoName: rawName,
    traits: Array.from(traits),
    packageManager: detectPackageManager(absRoot),
    scripts: Object.keys(pkg?.scripts ?? {}),
    hasPackageJson: pkg !== null,
    usesSrcDir: existsSync(path.join(absRoot, 'src')),
  };
}
