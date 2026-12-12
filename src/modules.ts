import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ModuleId, StackProfile, StampModuleSpec } from './types.js';

function sanitizeSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/^@[^/]+\//, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'my-tool'
  );
}

function renderCiWorkflow(profile: StackProfile): string {
  const runPrefix =
    profile.packageManager === 'pnpm'
      ? 'pnpm run'
      : profile.packageManager === 'yarn'
        ? 'yarn'
        : 'npm run';
  const installCmd =
    profile.packageManager === 'pnpm'
      ? 'pnpm install --frozen-lockfile'
      : profile.packageManager === 'yarn'
        ? 'yarn install --frozen-lockfile'
        : 'npm ci';

  const steps: string[] = [];
  if (profile.scripts.includes('typecheck')) {
    steps.push(`      - run: ${runPrefix} typecheck`);
  }
  if (profile.scripts.includes('lint')) {
    steps.push(`      - run: ${runPrefix} lint`);
  }
  if (
    !profile.scripts.includes('typecheck') &&
    !profile.scripts.includes('lint') &&
    profile.scripts.includes('check')
  ) {
    steps.push(`      - run: ${runPrefix} check`);
  }
  if (profile.scripts.includes('build')) {
    steps.push(`      - run: ${runPrefix} build`);
  }
  if (profile.scripts.includes('test')) {
    steps.push(
      `      - run: ${profile.packageManager === 'npm' ? 'npm test' : `${runPrefix} test`}`,
    );
  }

  if (steps.length === 0) {
    steps.push(
      `      - run: ${runPrefix} typecheck`,
      `      - run: ${runPrefix} build`,
      `      - run: ${profile.packageManager === 'npm' ? 'npm test' : `${runPrefix} test`}`,
    );
  }

  const corepackStep =
    profile.packageManager === 'pnpm' || profile.packageManager === 'yarn'
      ? `      - run: corepack enable\n`
      : '';

  return `name: CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

permissions:
  contents: read

jobs:
  verify:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node-version: [20, 22]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: \${{ matrix.node-version }}
${corepackStep}      - run: ${installCmd}
${steps.join('\n')}
`;
}

function renderReleaseWorkflow(): string {
  return `name: Release

on:
  push:
    tags:
      - 'v*'

permissions:
  contents: write
  id-token: write

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          registry-url: 'https://registry.npmjs.org'
      - run: npm ci
      - run: npm run typecheck
      - run: npm run build
      - run: npm test
      - name: Verify tag is on origin/main
        run: git fetch origin main --depth=1 && git merge-base --is-ancestor HEAD origin/main
      - name: Publish to npm
        env:
          NODE_AUTH_TOKEN: \${{ secrets.NPM_TOKEN }}
        run: |
          if [ -z "\${NODE_AUTH_TOKEN:-}" ]; then
            echo "Missing NPM_TOKEN" >&2
            exit 1
          fi
          npm publish --provenance --access public
      - name: Create GitHub Release
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          node -e "const fs=require('node:fs');const ver=(process.env.GITHUB_REF_NAME||'').replace(/^[^0-9]*/,'');if(ver&&fs.existsSync('CHANGELOG.md')){const lines=fs.readFileSync('CHANGELOG.md','utf8').split(/\\r?\\n/);const s=lines.findIndex(l=>l.startsWith('## ['+ver+']'));if(s!==-1){const e=lines.findIndex((l,i)=>i>s&&l.startsWith('## ['));const body=lines.slice(s+1,e===-1?lines.length:e).join('\\n').trim();if(body)fs.writeFileSync('.release-notes.md',body+'\\n');}}"
          if [ -s .release-notes.md ]; then
            gh release create "\${GITHUB_REF_NAME}" --notes-file .release-notes.md
          else
            gh release create "\${GITHUB_REF_NAME}" --generate-notes
          fi
`;
}

function renderEnvZodModule(profile: StackProfile): {
  envTs: string;
  envExample: string;
} {
  const hasSupabase = profile.traits.includes('supabase');

  if (profile.traits.includes('expo')) {
    if (hasSupabase) {
      return {
        envExample: `# Public client configuration only — never place service_role or secret keys here.
EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
`,
        envTs: `import { z } from 'zod';

const PublicEnvSchema = z.object({
  EXPO_PUBLIC_SUPABASE_URL: z.string().url(),
  EXPO_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

export type PublicEnv = z.infer<typeof PublicEnvSchema>;

export function getPublicEnv(raw: Record<string, string | undefined> = process.env): PublicEnv {
  return PublicEnvSchema.parse({
    EXPO_PUBLIC_SUPABASE_URL: raw.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: raw.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  });
}
`,
      };
    }

    return {
      envExample: `# Public client configuration only — never place secret keys in EXPO_PUBLIC_*.
EXPO_PUBLIC_API_URL=https://api.example.com
`,
      envTs: `import { z } from 'zod';

const PublicEnvSchema = z.object({
  EXPO_PUBLIC_API_URL: z.string().url(),
});

export type PublicEnv = z.infer<typeof PublicEnvSchema>;

export function getPublicEnv(raw: Record<string, string | undefined> = process.env): PublicEnv {
  return PublicEnvSchema.parse({
    EXPO_PUBLIC_API_URL: raw.EXPO_PUBLIC_API_URL,
  });
}
`,
    };
  }

  if (profile.traits.includes('next')) {
    if (hasSupabase) {
      return {
        envExample: `# Public Next.js client configuration (never put secret keys in NEXT_PUBLIC_*).
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
`,
        envTs: `import { z } from 'zod';

const PublicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

export type PublicEnv = z.infer<typeof PublicEnvSchema>;

export function getPublicEnv(raw: Record<string, string | undefined> = process.env): PublicEnv {
  return PublicEnvSchema.parse({
    NEXT_PUBLIC_SUPABASE_URL: raw.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: raw.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
}
`,
      };
    }

    return {
      envExample: `# Public Next.js client configuration (never put secret keys in NEXT_PUBLIC_*).
NODE_ENV=development
NEXT_PUBLIC_APP_URL=http://localhost:3000
`,
      envTs: `import { z } from 'zod';

const PublicEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  NEXT_PUBLIC_APP_URL: z.string().url(),
});

export type PublicEnv = z.infer<typeof PublicEnvSchema>;

export function getPublicEnv(raw: Record<string, string | undefined> = process.env): PublicEnv {
  return PublicEnvSchema.parse({
    NODE_ENV: raw.NODE_ENV,
    NEXT_PUBLIC_APP_URL: raw.NEXT_PUBLIC_APP_URL,
  });
}
`,
    };
  }

  return {
    envExample: `NODE_ENV=development
DATABASE_URL=postgres://user:password@localhost:5432/app
`,
    envTs: `import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function getEnv(raw: Record<string, string | undefined> = process.env): AppEnv {
  return EnvSchema.parse(raw);
}
`,
  };
}

export const STAMP_MODULES: Record<ModuleId, StampModuleSpec> = {
  anchor: {
    id: 'anchor',
    title: 'Anchor Governance',
    description: 'Adds GLOSSARY.md, .anchor/invariants.md, and starter ADR for @saksia/anchor.',
    appliesTo: () => true,
    isInstalled: (rootDir) =>
      existsSync(path.join(rootDir, 'GLOSSARY.md')) &&
      existsSync(path.join(rootDir, '.anchor', 'invariants.md')),
    render: (profile) => ({
      files: [
        {
          relativePath: 'GLOSSARY.md',
          content: `# Project Glossary

Canonical domain terms for this repository.

## Language

**ExampleTerm**:
Replace this with your first domain term.
_Avoid_: SynonymA, SynonymB
`,
        },
        {
          relativePath: '.anchor/invariants.md',
          content: `# Invariants

## No console.log in source files
- **paths**: \`src/**/*.ts\`
- **forbid**: \`/console\\.log\\(/\`
- **reason**: Use a structured logger or explicit stderr output instead of console.log.
`,
        },
        {
          relativePath: 'docs/adr/0001-initial-architecture.md',
          content: `---
status: accepted
---

# Initial Architecture for ${profile.repoName}

Record key hard-to-reverse architectural choices here so AI coding sessions stay aligned across tasks.
`,
        },
      ],
      notes: ['Run "anchor check" or call Anchor get_context to verify your governance baseline.'],
    }),
  },

  'pglite-rls': {
    id: 'pglite-rls',
    title: 'PGlite RLS Test Harness',
    description: 'Adds vitest.config.ts (30s timeout) and starter supabase/__tests__/rls.test.ts using @saksia/pgcheck.',
    appliesTo: (profile) => profile.traits.includes('supabase'),
    isInstalled: (rootDir) =>
      existsSync(path.join(rootDir, 'supabase', '__tests__', 'rls.test.ts')) ||
      existsSync(path.join(rootDir, 'supabase', '__tests__', 'rls-harness.ts')),
    render: () => ({
      files: [
        {
          relativePath: 'vitest.config.ts',
          content: `import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 30_000,
  },
});
`,
        },
        {
          relativePath: 'supabase/__tests__/rls.test.ts',
          content: `import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  asAnon,
  asAuthenticatedUser,
  createPgcheckDb,
  seedAuthUser,
  truncatePublicTables,
  type PGlite,
} from '@saksia/pgcheck';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

describe('RLS smoke suite', () => {
  let db: PGlite;

  beforeAll(async () => {
    ({ db } = await createPgcheckDb());
  }, 30_000);

  afterAll(async () => {
    await db.close();
  });

  beforeEach(async () => {
    await truncatePublicTables(db);
    await seedAuthUser(db, { id: USER_A, email: 'a@example.com', displayName: 'User A' });
    await seedAuthUser(db, { id: USER_B, email: 'b@example.com', displayName: 'User B' });
  });

  it('replays migrations and resolves auth.uid() inside Role Transactions', async () => {
    const res = await asAuthenticatedUser(db, USER_A, (tx) =>
      tx.query<{ uid: string }>('SELECT auth.uid()::text AS uid'),
    );
    expect(res.rows[0]?.uid).toBe(USER_A);

    const anonRes = await asAnon(db, (tx) =>
      tx.query<{ uid: string | null }>('SELECT auth.uid()::text AS uid'),
    );
    expect(anonRes.rows[0]?.uid).toBeNull();
  });
});
`,
        },
      ],
      pkg: {
        scripts: { test: 'vitest run' },
        devDependencies: {
          '@saksia/pgcheck': '^0.4.0',
          vitest: '^5.1.2',
        },
      },
      notes: ['Run "pgcheck verify" to audit RLS coverage across all public tables.'],
    }),
  },

  'env-zod': {
    id: 'env-zod',
    title: 'Zod Env Validation & .env.example',
    description: 'Adds stack-adapted lib/env.ts Zod validator and .env.example.',
    appliesTo: (profile) => profile.traits.includes('node') && !profile.traits.includes('mcp'),
    isInstalled: (rootDir) =>
      existsSync(path.join(rootDir, '.env.example')) &&
      (existsSync(path.join(rootDir, 'lib', 'env.ts')) ||
        existsSync(path.join(rootDir, 'src', 'lib', 'env.ts'))),
    render: (profile) => {
      const { envTs, envExample } = renderEnvZodModule(profile);
      const envTsPath = profile.usesSrcDir ? 'src/lib/env.ts' : 'lib/env.ts';
      return {
        files: [
          { relativePath: '.env.example', content: envExample },
          { relativePath: envTsPath, content: envTs },
        ],
        pkg: {
          dependencies: {
            zod: '^4.6.7',
          },
        },
        notes: ['Run "envguard check" to verify all code env references match .env.example.'],
      };
    },
  },

  'ci-node': {
    id: 'ci-node',
    title: 'GitHub Actions Node CI',
    description: 'Adds .github/workflows/ci.yml tailored to detected package.json scripts.',
    appliesTo: (profile) => profile.hasPackageJson,
    isInstalled: (rootDir) => existsSync(path.join(rootDir, '.github', 'workflows', 'ci.yml')),
    render: (profile) => ({
      files: [
        {
          relativePath: '.github/workflows/ci.yml',
          content: renderCiWorkflow(profile),
        },
        {
          relativePath: '.github/workflows/release.yml',
          content: renderReleaseWorkflow(),
        },
      ],
    }),
  },

  'supabase-ssr': {
    id: 'supabase-ssr',
    title: 'Next.js Supabase SSR Helpers',
    description: 'Adds lib/supabase/{client,server,middleware}.ts (or src/lib/supabase/*) using @supabase/ssr.',
    appliesTo: (profile) => profile.traits.includes('next') && profile.traits.includes('supabase'),
    isInstalled: (rootDir) =>
      existsSync(path.join(rootDir, 'lib', 'supabase', 'server.ts')) ||
      existsSync(path.join(rootDir, 'utils', 'supabase', 'server.ts')) ||
      existsSync(path.join(rootDir, 'src', 'lib', 'supabase', 'server.ts')) ||
      existsSync(path.join(rootDir, 'src', 'utils', 'supabase', 'server.ts')),
    render: (profile) => {
      const baseDir = profile.usesSrcDir ? 'src/lib/supabase' : 'lib/supabase';
      return {
        files: [
          {
            relativePath: `${baseDir}/client.ts`,
            content: `import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
`,
          },
          {
            relativePath: `${baseDir}/server.ts`,
            content: `import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Called from a Server Component; safe to ignore when middleware refreshes sessions.
          }
        },
      },
    },
  );
}
`,
          },
          {
            relativePath: `${baseDir}/middleware.ts`,
            content: `import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  await supabase.auth.getUser();
  return response;
}
`,
          },
        ],
        pkg: {
          dependencies: {
            '@supabase/ssr': '^0.6.1',
            '@supabase/supabase-js': '^2.49.0',
          },
        },
      };
    },
  },

  'mcp-tool': {
    id: 'mcp-tool',
    title: '@saksia/* MCP + CLI + Skill Scaffold',
    description: 'Scaffolds a complete TypeScript MCP server, CLI, SKILL.md, CI, and Anchor governance package.',
    appliesTo: (profile) => !profile.hasPackageJson || profile.traits.includes('mcp'),
    isInstalled: (rootDir) => {
      const hasEntry =
        existsSync(path.join(rootDir, 'src', 'server.ts')) ||
        existsSync(path.join(rootDir, 'src', 'mcp.ts')) ||
        existsSync(path.join(rootDir, 'src', 'index.ts'));
      if (!hasEntry) {
        return false;
      }
      const pkgPath = path.join(rootDir, 'package.json');
      if (!existsSync(pkgPath)) return false;
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
          dependencies?: Record<string, unknown>;
          devDependencies?: Record<string, unknown>;
        };
        return Boolean(
          pkg.dependencies?.['@modelcontextprotocol/sdk'] ||
            pkg.devDependencies?.['@modelcontextprotocol/sdk'],
        );
      } catch {
        return false;
      }
    },
    render: (profile, options) => {
      const slug = sanitizeSlug(options.name ?? profile.repoName);
      const pascal = slug
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join('');

      return {
        files: [
          {
            relativePath: 'package.json',
            content: `${JSON.stringify(
              {
                name: `@saksia/${slug}`,
                version: '0.1.0',
                description: `${slug} CLI, MCP server, and Skill.`,
                license: 'MIT',
                type: 'module',
                bin: { [slug]: './dist/index.js' },
                files: ['dist', 'skills', 'README.md'],
                scripts: {
                  build: 'tsc',
                  dev: 'tsc --watch',
                  test: 'vitest run',
                  typecheck: 'tsc -p tsconfig.typecheck.json --noEmit',
                  prepublishOnly: 'npm run typecheck && npm run build && npm test',
                },
                engines: { node: '>=20.0.0' },
                dependencies: {
                  '@modelcontextprotocol/sdk': '^1.32.2',
                  zod: '^4.6.7',
                },
                devDependencies: {
                  '@types/node': '^26.6.11',
                  typescript: '^7.0.2',
                  vitest: '^5.1.2',
                },
              },
              null,
              2,
            )}\n`,
          },
          {
            relativePath: 'tsconfig.json',
            content: `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": "src",
    "declaration": true,
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "types": ["node"]
  },
  "include": ["src/**/*"]
}
`,
          },
          {
            relativePath: 'tsconfig.typecheck.json',
            content: `{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "noEmit": true,
    "rootDir": "."
  },
  "include": ["src", "test"]
}
`,
          },
          {
            relativePath: '.gitignore',
            content: `node_modules/
dist/
.env
.env.*
!.env.example
*.log
`,
          },
          {
            relativePath: 'src/server.ts',
            content: `import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export function create${pascal}Server(defaultRoot = process.cwd()): McpServer {
  const server = new McpServer({
    name: '${slug}',
    version: '0.1.0',
  });

  server.registerTool(
    'ping',
    {
      title: 'Ping ${slug}',
      description: 'Verify the ${slug} MCP server is reachable.',
      inputSchema: {
        rootDir: z.string().optional(),
      },
    },
    async ({ rootDir }) => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify({ ok: true, tool: '${slug}', rootDir: rootDir ?? defaultRoot }),
        },
      ],
    }),
  );

  return server;
}
`,
          },
          {
            relativePath: 'src/index.ts',
            content: `#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { create${pascal}Server } from './server.js';

async function main(): Promise<void> {
  const [, , command] = process.argv;
  if (command === '--help' || command === '-h') {
    process.stdout.write('${slug} - MCP server & CLI\\n\\nUsage:\\n  ${slug}        Start MCP server over stdio\\n  ${slug} mcp    Start MCP server over stdio\\n');
    return;
  }

  if (!command || command === 'mcp') {
    const server = create${pascal}Server(process.cwd());
    const transport = new StdioServerTransport();
    await server.connect(transport);
    return;
  }

  console.error(\`Unknown command: \${command}\`);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
`,
          },
          {
            relativePath: `skills/${slug}/SKILL.md`,
            content: `---
name: ${slug}
description: Agent workflow skill for @saksia/${slug}.
---

# ${slug} Workflow

Describe when and how AI coding agents should call \`${slug}\`'s MCP tools.
`,
          },
          {
            relativePath: `test/${slug}.test.ts`,
            content: `import { describe, expect, it } from 'vitest';
import { create${pascal}Server } from '../src/server.js';

describe('${slug}', () => {
  it('creates an MCP server instance', () => {
    expect(create${pascal}Server()).toBeDefined();
  });
});
`,
          },
          {
            relativePath: 'README.md',
            content: `# @saksia/${slug}

\`${slug}\` CLI, MCP server, and Agent Skill.

## Usage

\`\`\`bash
npm install
npm run typecheck
npm run build
npm test
\`\`\`
`,
          },
          {
            relativePath: 'GLOSSARY.md',
            content: `# ${slug}

Canonical domain terms and synonyms to avoid in **${slug}**.

## Language

**${pascal}Tool**:
Primary MCP tool exposed by \`@saksia/${slug}\`.
_Avoid_: Helper script, raw wrapper
`,
          },
          {
            relativePath: '.anchor/invariants.md',
            content: `# Invariants

## Keep stdout clean in MCP server and core modules
- **paths**: \`src/server.ts\`
- **forbid**: \`/console\\.log\\(/\`
- **reason**: MCP stdio transport uses stdout for JSON-RPC frames; never write console.log from core or server modules.
`,
          },
          {
            relativePath: '.github/workflows/ci.yml',
            content: renderCiWorkflow({
              ...profile,
              packageManager: 'npm',
              scripts: ['typecheck', 'build', 'test'],
            }),
          },
          {
            relativePath: '.github/workflows/release.yml',
            content: renderReleaseWorkflow(),
          },
        ],
        notes: [
          `Next: run "npm install && npm run build && npm test" in ${slug}.`,
        ],
      };
    },
  },

  envguard: {
    id: 'envguard',
    title: 'Envguard Zero-Leak Baseline',
    description:
      'Adds stack-adapted .env.example and .envguard.gitignore.snippet for zero-leak env hygiene with @saksia/envguard.',
    appliesTo: (profile) => profile.traits.includes('node') && !profile.traits.includes('mcp'),
    isInstalled: (rootDir) => {
      if (!existsSync(path.join(rootDir, '.env.example'))) return false;
      if (existsSync(path.join(rootDir, '.envguard.gitignore.snippet'))) return true;
      const gitignorePath = path.join(rootDir, '.gitignore');
      if (!existsSync(gitignorePath)) return false;
      try {
        const content = readFileSync(gitignorePath, 'utf8');
        return content.includes('.env');
      } catch {
        return false;
      }
    },
    render: (profile) => {
      const { envExample } = renderEnvZodModule(profile);
      return {
        files: [
          { relativePath: '.env.example', content: envExample },
          {
            relativePath: '.envguard.gitignore.snippet',
            content: `# Add these lines to .gitignore to protect local secrets and @saksia/envguard profiles
.env
.env.local
.env.*.local
.env.*
!.env.example
.envguard.active
`,
          },
        ],
        notes: [
          'Ensure .env, .env.local, .env.*.local, .env.*, and .envguard.active are listed in .gitignore (see .envguard.gitignore.snippet), then run "envguard check".',
        ],
      };
    },
  },

  relay: {
    id: 'relay',
    title: 'Relay Session Handoff',
    description:
      'Initializes .relay/.gitignore and a starter .relay/HANDOFF.md for @saksia/relay session handoffs.',
    appliesTo: () => true,
    isInstalled: (rootDir) =>
      existsSync(path.join(rootDir, '.relay', '.gitignore')) &&
      (existsSync(path.join(rootDir, '.relay', 'HANDOFF.md')) ||
        existsSync(path.join(rootDir, '.relay', 'state.json'))),
    render: (profile) => ({
      files: [
        {
          relativePath: '.relay/.gitignore',
          content: '*\n',
        },
        {
          relativePath: '.relay/HANDOFF.md',
          content: `# Relay Handoff — ${profile.repoName}

No session saved yet. Run \`relay save --summary "..."\` or call Relay's \`save_handoff\` MCP tool at the end of your first session.
`,
        },
      ],
      notes: [
        'Call Relay get_handoff / save_handoff or run "relay save --summary ..." to track session handoffs with zero git noise.',
      ],
    }),
  },
};

export const ALL_MODULE_IDS = Object.keys(STAMP_MODULES) as ModuleId[];
