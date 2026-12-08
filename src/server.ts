import { existsSync, readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  ALL_MODULE_IDS,
  applyModules,
  formatApplyMarkdown,
  formatHealthMarkdown,
  formatModulesMarkdown,
  formatWorkspaceHealthMarkdown,
  inspectRepoHealth,
  inspectWorkspaceHealth,
  listModules,
  type ModuleId,
} from './engine.js';

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { version?: string };
    return typeof pkg.version === 'string' && pkg.version.length > 0 ? pkg.version : '0.1.0';
  } catch {
    return '0.1.0';
  }
}

const PKG_VERSION = readPackageVersion();

const ModuleIdSchema = z.enum(ALL_MODULE_IDS as [ModuleId, ...ModuleId[]]);

function assertRootExists(rootDir: string): void {
  if (!existsSync(rootDir)) {
    throw new Error(`Repository root does not exist: ${rootDir}`);
  }
}

function errorResult(err: unknown) {
  const text = err instanceof Error ? err.message : String(err);
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text }],
  };
}

/**
 * Create a stamp MCP server bound to a default repository root.
 */
export function createStampServer(defaultRoot = process.cwd()): McpServer {
  const server = new McpServer({
    name: 'stamp',
    version: PKG_VERSION,
  });

  server.registerTool(
    'list_modules',
    {
      title: 'List Stamp Modules',
      description: 'List all available composable Stamp Modules and their descriptions.',
      inputSchema: {},
    },
    async () => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            { modules: listModules(), markdown: formatModulesMarkdown() },
            null,
            2,
          ),
        },
      ],
    }),
  );

  server.registerTool(
    'inspect_repo_health',
    {
      title: 'Inspect Repo Health',
      description:
        'Detect a repository Stack Profile (Next.js, Expo, Supabase, Prisma, TypeScript, MCP) and recommend missing Stamp Modules.',
      inputSchema: {
        rootDir: z
          .string()
          .optional()
          .describe('Repository root directory (defaults to current working directory).'),
      },
    },
    async ({ rootDir }) => {
      try {
        const root = rootDir ?? defaultRoot;
        assertRootExists(root);
        const report = inspectRepoHealth(root);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                { ...report, markdown: formatHealthMarkdown(report) },
                null,
                2,
              ),
            },
          ],
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'inspect_workspace_health',
    {
      title: 'Inspect Workspace Health',
      description:
        'Scan direct child repositories in a workspace directory and return a Repo Health Matrix showing each repository Stack Profile, installed Stamp Modules, and recommended missing modules.',
      inputSchema: {
        workspaceDir: z
          .string()
          .optional()
          .describe(
            'Workspace directory containing child repositories (defaults to current working directory).',
          ),
      },
    },
    async ({ workspaceDir }) => {
      try {
        const dir = workspaceDir ?? defaultRoot;
        assertRootExists(dir);
        const report = inspectWorkspaceHealth(dir);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                { ...report, markdown: formatWorkspaceHealthMarkdown(report) },
                null,
                2,
              ),
            },
          ],
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'apply_modules',
    {
      title: 'Apply Stamp Modules',
      description:
        'Stamp one or more composable modules into a new or existing repository non-destructively (skips existing files unless force=true; supports dryRun and opt-in applyPkg Package Merge).',
      inputSchema: {
        modules: z
          .array(ModuleIdSchema)
          .min(1)
          .describe('One or more Stamp Module IDs to apply.'),
        rootDir: z
          .string()
          .optional()
          .describe('Target repository root directory (defaults to current working directory).'),
        name: z
          .string()
          .optional()
          .describe('Optional package slug override (used by mcp-tool).'),
        dryRun: z
          .boolean()
          .default(false)
          .describe('Preview created/skipped files without writing to disk.'),
        force: z
          .boolean()
          .default(false)
          .describe('Overwrite existing files instead of skipping them.'),
        applyPkg: z
          .boolean()
          .default(false)
          .describe('Merge missing scripts/dependencies/devDependencies into package.json.'),
      },
    },
    async ({ modules, rootDir, name, dryRun, force, applyPkg }) => {
      try {
        const root = rootDir ?? defaultRoot;
        if (!dryRun && !existsSync(root)) {
          throw new Error(`Repository root does not exist: ${root}`);
        }
        const result = applyModules({
          rootDir: root,
          modules,
          name,
          dryRun,
          force,
          applyPkg,
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                { ...result, markdown: formatApplyMarkdown(result) },
                null,
                2,
              ),
            },
          ],
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}
