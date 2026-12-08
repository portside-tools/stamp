import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseAddArgs, parseDoctorArgs } from '../src/cli.js';
import {
  applyModules,
  detectStackProfile,
  inspectRepoHealth,
  listModules,
} from '../src/engine.js';

const tempDirs: string[] = [];

function makeTempRepo(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'stamp-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('Stack Profile & Repo Health', () => {
  it('detects Next.js + Supabase traits and recommends fitting modules only', () => {
    const dir = makeTempRepo();
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'my-next-app',
        dependencies: { next: '16.0.0', '@supabase/ssr': '0.6.0' },
        scripts: { lint: 'eslint', build: 'next build' },
      }),
    );
    mkdirSync(path.join(dir, 'supabase'), { recursive: true });

    const profile = detectStackProfile(dir);
    expect(profile.traits).toEqual(expect.arrayContaining(['node', 'next', 'supabase']));
    expect(profile.traits).not.toContain('expo');

    const health = inspectRepoHealth(dir);
    const recIds = health.recommended.map((r) => r.id);
    expect(recIds).toEqual(
      expect.arrayContaining(['anchor', 'pglite-rls', 'env-zod', 'ci-node', 'supabase-ssr']),
    );
    expect(recIds).not.toContain('mcp-tool');
  });

  it('adapts env-zod to Expo and skips supabase-ssr for Expo apps', () => {
    const dir = makeTempRepo();
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'my-expo-app',
        dependencies: { expo: '58.0.0', '@supabase/supabase-js': '2.0.0' },
      }),
    );

    const health = inspectRepoHealth(dir);
    expect(health.recommended.map((r) => r.id)).not.toContain('supabase-ssr');

    const res = applyModules({ rootDir: dir, modules: ['env-zod'] });
    expect(res.ok).toBe(true);
    const envTs = readFileSync(path.join(dir, 'lib', 'env.ts'), 'utf8');
    expect(envTs).toContain('EXPO_PUBLIC_SUPABASE_URL');
    expect(envTs).not.toContain('NEXT_PUBLIC_SUPABASE_URL');
  });
});

describe('Non-destructive applyModules & Package Merge', () => {
  it('supports dryRun without writing files, skips existing files, and respects force', () => {
    const dir = makeTempRepo();
    writeFileSync(path.join(dir, 'GLOSSARY.md'), '# Custom Glossary\n');

    const preview = applyModules({ rootDir: dir, modules: ['anchor'], dryRun: true });
    expect(preview.files).toEqual([
      { relativePath: 'GLOSSARY.md', status: 'skipped' },
      { relativePath: '.anchor/invariants.md', status: 'would-create' },
      { relativePath: 'docs/adr/0001-initial-architecture.md', status: 'would-create' },
    ]);
    expect(existsSync(path.join(dir, '.anchor', 'invariants.md'))).toBe(false);

    const applied = applyModules({ rootDir: dir, modules: ['anchor'] });
    expect(applied.files).toEqual([
      { relativePath: 'GLOSSARY.md', status: 'skipped' },
      { relativePath: '.anchor/invariants.md', status: 'created' },
      { relativePath: 'docs/adr/0001-initial-architecture.md', status: 'created' },
    ]);
    expect(readFileSync(path.join(dir, 'GLOSSARY.md'), 'utf8')).toBe('# Custom Glossary\n');

    const forced = applyModules({ rootDir: dir, modules: ['anchor'], force: true });
    expect(forced.files[0]).toEqual({ relativePath: 'GLOSSARY.md', status: 'overwritten' });
  });

  it('keeps package.json untouched unless applyPkg is true and never overwrites existing keys', () => {
    const dir = makeTempRepo();
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'demo',
        scripts: { test: 'custom-test-cmd' },
        dependencies: {},
        devDependencies: {},
      }),
    );

    const noMerge = applyModules({ rootDir: dir, modules: ['pglite-rls'] });
    expect(noMerge.packageMerge.applied).toBe(false);
    expect(noMerge.packageMerge.addedScripts).toEqual([]);
    expect(noMerge.packageMerge.addedDevDependencies).toEqual(['@saksia/pgcheck', 'vitest']);

    const withMerge = applyModules({
      rootDir: dir,
      modules: ['pglite-rls', 'env-zod'],
      applyPkg: true,
    });
    expect(withMerge.packageMerge.applied).toBe(true);
    const updatedPkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(updatedPkg.scripts.test).toBe('custom-test-cmd');
    expect(updatedPkg.dependencies.zod).toBeDefined();
    expect(updatedPkg.devDependencies['@saksia/pgcheck']).toBeDefined();
  });

  it('scaffolds a complete @saksia/* mcp-tool package', () => {
    const dir = makeTempRepo();
    const res = applyModules({ rootDir: dir, modules: ['mcp-tool'], name: 'sample-tool' });
    expect(res.ok).toBe(true);
    const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      name: string;
      bin: Record<string, string>;
    };
    expect(pkg.name).toBe('@saksia/sample-tool');
    expect(pkg.bin['sample-tool']).toBe('./dist/index.js');
    expect(existsSync(path.join(dir, 'skills', 'sample-tool', 'SKILL.md'))).toBe(true);
  });
});

describe('Module catalog & CLI arg parsing', () => {
  it('lists all 6 Stamp Modules and parses CLI flags', () => {
    expect(listModules().map((m) => m.id)).toEqual([
      'anchor',
      'pglite-rls',
      'env-zod',
      'ci-node',
      'supabase-ssr',
      'mcp-tool',
    ]);
    expect(parseDoctorArgs(['--dir', './app', '--json'])).toEqual({
      rootDir: './app',
      json: true,
    });
    expect(
      parseAddArgs(['anchor', 'ci-node', '--dir', './app', '--dry-run', '--apply-pkg']),
    ).toEqual({
      rootDir: './app',
      modules: ['anchor', 'ci-node'],
      dryRun: true,
      force: false,
      applyPkg: true,
      json: false,
    });
  });
});
