import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { parseAddArgs, parseDoctorArgs } from '../src/cli.js';
import {
  applyModules,
  detectStackProfile,
  formatWorkspaceHealthMarkdown,
  inspectRepoHealth,
  inspectWorkspaceHealth,
  listModules,
} from '../src/engine.js';
import { createStampServer } from '../src/server.js';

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

  it('inspects workspace child repos, ignores non-repos, and formats a Repo Health Matrix', () => {
    const workspaceDir = makeTempRepo();

    // Child 1: Next.js + Supabase app with anchor already installed
    const webDir = path.join(workspaceDir, 'alpha-web');
    mkdirSync(path.join(webDir, 'supabase'), { recursive: true });
    writeFileSync(
      path.join(webDir, 'package.json'),
      JSON.stringify({
        name: 'alpha-web',
        dependencies: { next: '16.0.0', '@supabase/ssr': '0.6.0' },
      }),
    );
    applyModules({ rootDir: webDir, modules: ['anchor'] });

    // Child 2: Expo app
    const mobileDir = path.join(workspaceDir, 'beta-mobile');
    mkdirSync(mobileDir, { recursive: true });
    writeFileSync(
      path.join(mobileDir, 'package.json'),
      JSON.stringify({
        name: 'beta-mobile',
        dependencies: { expo: '58.0.0' },
      }),
    );

    // Ignored: plain non-repo folder (no package.json, .git, or supabase/)
    const notesDir = path.join(workspaceDir, 'scratch-notes');
    mkdirSync(notesDir, { recursive: true });
    writeFileSync(path.join(notesDir, 'todo.txt'), 'hello\n');

    // Ignored: hidden folder & node_modules & dist
    for (const ignored of ['.hidden-repo', 'node_modules', 'dist']) {
      const ignoredDir = path.join(workspaceDir, ignored);
      mkdirSync(ignoredDir, { recursive: true });
      writeFileSync(path.join(ignoredDir, 'package.json'), JSON.stringify({ name: ignored }));
    }

    const report = inspectWorkspaceHealth(workspaceDir);
    expect(report.workspaceDir).toBe(path.resolve(workspaceDir));
    expect(report.totalRepos).toBe(2);
    expect(report.repos.map((r) => r.repoName)).toEqual(['alpha-web', 'beta-mobile']);
    expect(report.repos[0]!.installed).toContain('anchor');
    expect(report.repos[0]!.traits).toEqual(expect.arrayContaining(['next', 'supabase']));
    expect(report.repos[1]!.traits).toEqual(expect.arrayContaining(['expo']));

    const md = formatWorkspaceHealthMarkdown(report);
    expect(md).toContain('| Repo | Stack Profile | Installed | Recommended Missing |');
    expect(md).toContain('| `alpha-web` |');
    expect(md).toContain('| `beta-mobile` |');
    expect(md).not.toContain('scratch-notes');
    expect(md).not.toContain('.hidden-repo');
    expect(md).not.toContain('node_modules');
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
      scripts: Record<string, string>;
    };
    expect(pkg.name).toBe('@saksia/sample-tool');
    expect(pkg.bin['sample-tool']).toBe('./dist/index.js');
    expect(pkg.scripts.typecheck).toBe('tsc -p tsconfig.typecheck.json --noEmit');
    expect(existsSync(path.join(dir, 'tsconfig.typecheck.json'))).toBe(true);
    const tcTypecheck = JSON.parse(
      readFileSync(path.join(dir, 'tsconfig.typecheck.json'), 'utf8'),
    ) as { extends: string; compilerOptions: { noEmit: boolean; rootDir: string }; include: string[] };
    expect(tcTypecheck).toEqual({
      extends: './tsconfig.json',
      compilerOptions: { noEmit: true, rootDir: '.' },
      include: ['src', 'test'],
    });
    expect(existsSync(path.join(dir, 'skills', 'sample-tool', 'SKILL.md'))).toBe(true);
  });

  it('detects mcp-tool as installed for src/mcp.ts and single-file src/index.ts layouts', () => {
    const mcpLayoutDir = makeTempRepo();
    writeFileSync(
      path.join(mcpLayoutDir, 'package.json'),
      JSON.stringify({
        name: 'mcp-alt',
        dependencies: { '@modelcontextprotocol/sdk': '^1.32.2' },
      }),
    );
    mkdirSync(path.join(mcpLayoutDir, 'src'), { recursive: true });
    writeFileSync(path.join(mcpLayoutDir, 'src', 'mcp.ts'), 'export {};\n');
    const mcpHealth = inspectRepoHealth(mcpLayoutDir);
    expect(mcpHealth.modules.find((m) => m.id === 'mcp-tool')?.installed).toBe(true);

    const singleFileDir = makeTempRepo();
    writeFileSync(
      path.join(singleFileDir, 'package.json'),
      JSON.stringify({
        name: 'mcp-single',
        dependencies: { '@modelcontextprotocol/sdk': '^1.32.2' },
      }),
    );
    mkdirSync(path.join(singleFileDir, 'src'), { recursive: true });
    writeFileSync(path.join(singleFileDir, 'src', 'index.ts'), 'export {};\n');
    const singleHealth = inspectRepoHealth(singleFileDir);
    expect(singleHealth.modules.find((m) => m.id === 'mcp-tool')?.installed).toBe(true);
  });
});

describe('Module catalog & CLI arg parsing', () => {
  it('lists all 8 Stamp Modules and parses CLI flags', () => {
    expect(listModules().map((m) => m.id)).toEqual([
      'anchor',
      'pglite-rls',
      'env-zod',
      'ci-node',
      'supabase-ssr',
      'mcp-tool',
      'envguard',
      'relay',
    ]);
    expect(parseDoctorArgs(['--dir', './app', '--json'])).toEqual({
      rootDir: './app',
      workspace: false,
      json: true,
    });
    expect(parseDoctorArgs(['--dir', './ws', '--workspace', '--json'])).toEqual({
      rootDir: './ws',
      workspace: true,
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

describe('Hardening regressions', () => {
  it('adds corepack enable before pnpm install in ci-node workflow', () => {
    const dir = makeTempRepo();
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'pnpm-app', scripts: { build: 'tsc', test: 'vitest run' } }),
    );
    writeFileSync(path.join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');

    applyModules({ rootDir: dir, modules: ['ci-node'] });
    const ci = readFileSync(path.join(dir, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ci).toContain('corepack enable');
    expect(ci).toContain('pnpm install --frozen-lockfile');
    expect(ci.indexOf('corepack enable')).toBeLessThan(ci.indexOf('pnpm install --frozen-lockfile'));
    expect(ci).toContain('node-version: [20, 22]');
    expect(ci).toContain('node-version: ${{ matrix.node-version }}');
    expect(existsSync(path.join(dir, '.github', 'workflows', 'release.yml'))).toBe(true);
  });

  it('scaffolds ci-node release.yml non-destructively when release.yml already exists', () => {
    const dir = makeTempRepo();
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'node-app', scripts: { test: 'vitest run' } }),
    );
    mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
    writeFileSync(path.join(dir, '.github', 'workflows', 'release.yml'), '# custom release\n');

    const res = applyModules({ rootDir: dir, modules: ['ci-node'] });
    expect(res.files).toEqual([
      { relativePath: '.github/workflows/ci.yml', status: 'created' },
      { relativePath: '.github/workflows/release.yml', status: 'skipped' },
    ]);
    expect(readFileSync(path.join(dir, '.github', 'workflows', 'release.yml'), 'utf8')).toBe(
      '# custom release\n',
    );
  });

  it('wraps cookieStore.set in try/catch inside supabase-ssr server helper', () => {
    const dir = makeTempRepo();
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'web', dependencies: { next: '16.0.0', '@supabase/ssr': '0.6.1' } }),
    );

    applyModules({ rootDir: dir, modules: ['supabase-ssr'] });
    const serverTs = readFileSync(path.join(dir, 'lib', 'supabase', 'server.ts'), 'utf8');
    expect(serverTs).toContain('try {');
    expect(serverTs).toContain('cookieStore.set(name, value, options);');
    expect(serverTs).toContain('} catch {');
  });

  it('emits generic Next.js env vars for non-Supabase Next.js apps in env-zod', () => {
    const dir = makeTempRepo();
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'plain-next', dependencies: { next: '16.0.0' } }),
    );

    applyModules({ rootDir: dir, modules: ['env-zod'] });
    const envTs = readFileSync(path.join(dir, 'lib', 'env.ts'), 'utf8');
    const envExample = readFileSync(path.join(dir, '.env.example'), 'utf8');
    expect(envTs).toContain('NEXT_PUBLIC_APP_URL');
    expect(envTs).not.toContain('NEXT_PUBLIC_SUPABASE_URL');
    expect(envExample).toContain('NEXT_PUBLIC_APP_URL=');
    expect(envExample).not.toContain('NEXT_PUBLIC_SUPABASE_URL');
  });

  it('does not misidentify Heroku app.json as Expo while recognizing Expo app.json', () => {
    const herokuDir = makeTempRepo();
    writeFileSync(path.join(herokuDir, 'package.json'), JSON.stringify({ name: 'heroku-api' }));
    writeFileSync(
      path.join(herokuDir, 'app.json'),
      JSON.stringify({ name: 'heroku-api', buildpacks: [{ url: 'heroku/nodejs' }] }),
    );
    expect(detectStackProfile(herokuDir).traits).not.toContain('expo');

    const expoDir = makeTempRepo();
    writeFileSync(path.join(expoDir, 'package.json'), JSON.stringify({ name: 'mobile' }));
    writeFileSync(
      path.join(expoDir, 'app.json'),
      JSON.stringify({ expo: { name: 'mobile', slug: 'mobile' } }),
    );
    expect(detectStackProfile(expoDir).traits).toContain('expo');
  });

  it('dedupes dependencies across dependencies and devDependencies during Package Merge', () => {
    const dir = makeTempRepo();
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'dedupe-demo',
        dependencies: { '@saksia/pgcheck': '^0.1.0' },
        devDependencies: { zod: '^4.6.7' },
      }),
    );

    const res = applyModules({
      rootDir: dir,
      modules: ['env-zod', 'pglite-rls'],
      applyPkg: true,
    });
    expect(res.packageMerge.addedDependencies).not.toContain('zod');
    expect(res.packageMerge.addedDevDependencies).not.toContain('@saksia/pgcheck');

    const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.dependencies.zod).toBeUndefined();
    expect(pkg.devDependencies['@saksia/pgcheck']).toBeUndefined();
  });

  it('generates README.md, GLOSSARY.md, .anchor/invariants.md, and CI in mcp-tool', () => {
    const dir = makeTempRepo();
    applyModules({ rootDir: dir, modules: ['mcp-tool'], name: 'audit-tool' });
    expect(existsSync(path.join(dir, 'README.md'))).toBe(true);
    expect(existsSync(path.join(dir, 'GLOSSARY.md'))).toBe(true);
    expect(existsSync(path.join(dir, '.anchor', 'invariants.md'))).toBe(true);
    expect(existsSync(path.join(dir, '.github', 'workflows', 'ci.yml'))).toBe(true);
    expect(existsSync(path.join(dir, '.github', 'workflows', 'release.yml'))).toBe(true);
    const ci = readFileSync(path.join(dir, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ci).toContain('node-version: [20, 22]');
    expect(ci).toContain('node-version: ${{ matrix.node-version }}');
  });
});

describe('v0.3 features: src/ layout, envguard/relay modules, monorepo scan', () => {
  it('auto-detects src/ layout and stamps env-zod & supabase-ssr under src/lib/', () => {
    const dir = makeTempRepo();
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'src-next-app',
        dependencies: { next: '16.0.0', '@supabase/ssr': '0.6.1' },
      }),
    );

    expect(detectStackProfile(dir).usesSrcDir).toBe(true);
    applyModules({ rootDir: dir, modules: ['env-zod', 'supabase-ssr'] });
    expect(existsSync(path.join(dir, 'src', 'lib', 'env.ts'))).toBe(true);
    expect(existsSync(path.join(dir, 'src', 'lib', 'supabase', 'server.ts'))).toBe(true);
    expect(inspectRepoHealth(dir).installed).toEqual(
      expect.arrayContaining(['env-zod', 'supabase-ssr']),
    );
  });

  it('stamps envguard and relay modules cleanly', () => {
    const dir = makeTempRepo();
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo-app' }));

    applyModules({ rootDir: dir, modules: ['envguard', 'relay'] });
    expect(existsSync(path.join(dir, '.env.example'))).toBe(true);
    expect(existsSync(path.join(dir, '.relay', '.gitignore'))).toBe(true);
    expect(existsSync(path.join(dir, '.relay', 'HANDOFF.md'))).toBe(true);
    expect(inspectRepoHealth(dir).installed).toEqual(expect.arrayContaining(['envguard', 'relay']));
  });

  it('scans monorepo apps/* and packages/* in inspectWorkspaceHealth', () => {
    const ws = makeTempRepo();
    const webApp = path.join(ws, 'apps', 'web');
    const uiPkg = path.join(ws, 'packages', 'ui');
    mkdirSync(webApp, { recursive: true });
    mkdirSync(uiPkg, { recursive: true });
    writeFileSync(
      path.join(webApp, 'package.json'),
      JSON.stringify({ name: 'web', dependencies: { next: '16.0.0' } }),
    );
    writeFileSync(
      path.join(uiPkg, 'package.json'),
      JSON.stringify({ name: 'ui', devDependencies: { typescript: '7.0.0' } }),
    );

    const report = inspectWorkspaceHealth(ws);
    expect(report.repos.map((r) => r.repoName)).toEqual(['ui', 'web']);
  });

  it('emits anchor starter format, pgcheck ^0.4.0, and custom-prefix release workflow', () => {
    const dir = makeTempRepo();
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'starter-sync',
        dependencies: { '@supabase/supabase-js': '^2.49.0' },
      }),
    );

    const res = applyModules({
      rootDir: dir,
      modules: ['anchor', 'pglite-rls', 'ci-node'],
      applyPkg: true,
    });
    expect(res.ok).toBe(true);

    const glossary = readFileSync(path.join(dir, 'GLOSSARY.md'), 'utf8');
    expect(glossary).toContain('**ExampleTerm**:');
    expect(glossary).toContain('_Avoid_: SynonymA, SynonymB');

    const invariants = readFileSync(path.join(dir, '.anchor', 'invariants.md'), 'utf8');
    expect(invariants).toContain('## No console.log in source files');

    const adr = readFileSync(path.join(dir, 'docs', 'adr', '0001-initial-architecture.md'), 'utf8');
    expect(adr).toMatch(/^---\r?\nstatus: accepted\r?\n---/);

    const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      devDependencies: Record<string, string>;
    };
    expect(pkg.devDependencies['@saksia/pgcheck']).toBe('^0.4.0');

    const releaseYml = readFileSync(path.join(dir, '.github', 'workflows', 'release.yml'), 'utf8');
    expect(releaseYml).toContain(".replace(/^[^0-9]*/,'')");
    expect(releaseYml).toContain('git fetch origin main --depth=1 && git merge-base --is-ancestor HEAD origin/main');
    expect(releaseYml).toContain('echo "Missing NPM_TOKEN" >&2');
    expect(releaseYml).toContain('exit 1');
  });

  it('returns minified JSON without markdown across all stamp MCP tools', async () => {
    const dir = makeTempRepo();
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'mcp-compact-stamp' }));

    const server = createStampServer(dir);
    const client = new Client({ name: 'test-client', version: '0.1.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      for (const call of [
        { name: 'list_modules', arguments: {} },
        { name: 'inspect_repo_health', arguments: { rootDir: dir } },
        { name: 'inspect_workspace_health', arguments: { workspaceDir: dir } },
        { name: 'apply_modules', arguments: { rootDir: dir, modules: ['anchor'], dryRun: true } },
      ]) {
        const res = await client.callTool(call);
        const text = (res.content as Array<{ type: string; text: string }>)[0]!.text;
        expect(text).not.toContain('\n');
        const parsed = JSON.parse(text) as Record<string, unknown>;
        expect(parsed.markdown).toBeUndefined();
      }
    } finally {
      await Promise.all([client.close(), server.close()]);
    }
  });
});
