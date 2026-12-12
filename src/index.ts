#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { parseAddArgs, parseDoctorArgs } from './cli.js';
import {
  applyModules,
  formatApplyMarkdown,
  formatHealthMarkdown,
  formatModulesMarkdown,
  formatWorkspaceHealthMarkdown,
  inspectRepoHealth,
  inspectWorkspaceHealth,
  listModules,
} from './engine.js';
import { createStampServer } from './server.js';

const USAGE = `stamp - Modular, non-destructive stack and convention stamper CLI & MCP server

Usage:
  stamp                                 Start the MCP server over stdio
  stamp mcp                             Start the MCP server over stdio
  stamp list [--json]                   List available Stamp Modules
  stamp doctor [--dir <path>] [--workspace] [--json]
                                        Inspect Repo Health (or scan a workspace) and recommend missing modules
  stamp add <module...> [--dir <path>] [--name <slug>] [--dry-run] [--force] [--apply-pkg] [--json]
                                        Stamp one or more modules into a new or existing repo
  stamp --version | -v                  Print package version`;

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

async function main(): Promise<void> {
  const [, , command, ...args] = process.argv;
  const defaultRoot = process.cwd();

  if (command === '--help' || command === '-h') {
    console.log(USAGE);
    return;
  }

  if (command === '--version' || command === '-v') {
    console.log(readPackageVersion());
    return;
  }

  if (command === 'list') {
    if (args.includes('--help') || args.includes('-h')) {
      console.log(USAGE);
      return;
    }
    const json = args.includes('--json');
    console.log(json ? JSON.stringify(listModules(), null, 2) : formatModulesMarkdown());
    return;
  }

  if (command === 'doctor') {
    if (args.includes('--help') || args.includes('-h')) {
      console.log(USAGE);
      return;
    }
    const parsed = parseDoctorArgs(args);
    if (parsed.workspace) {
      const report = inspectWorkspaceHealth(parsed.rootDir ?? defaultRoot);
      console.log(
        parsed.json ? JSON.stringify(report, null, 2) : formatWorkspaceHealthMarkdown(report),
      );
      return;
    }
    const report = inspectRepoHealth(parsed.rootDir ?? defaultRoot);
    console.log(parsed.json ? JSON.stringify(report, null, 2) : formatHealthMarkdown(report));
    return;
  }

  if (command === 'add') {
    if (args.includes('--help') || args.includes('-h')) {
      console.log(USAGE);
      return;
    }
    const parsed = parseAddArgs(args);
    const result = applyModules({
      rootDir: parsed.rootDir ?? defaultRoot,
      modules: parsed.modules,
      name: parsed.name,
      dryRun: parsed.dryRun,
      force: parsed.force,
      applyPkg: parsed.applyPkg,
    });
    console.log(parsed.json ? JSON.stringify(result, null, 2) : formatApplyMarkdown(result));
    return;
  }

  if (!command || command === 'mcp') {
    const server = createStampServer(defaultRoot);
    const transport = new StdioServerTransport();
    await server.connect(transport);
    return;
  }

  console.error(`Unknown command: ${command}\nRun "stamp --help" for usage.`);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
