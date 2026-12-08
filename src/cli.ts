import { ALL_MODULE_IDS, isValidModuleId } from './engine.js';
import type { ModuleId } from './types.js';

export interface ParsedDoctorArgs {
  rootDir?: string;
  workspace: boolean;
  json: boolean;
}

export interface ParsedAddArgs {
  rootDir?: string;
  modules: ModuleId[];
  name?: string;
  dryRun: boolean;
  force: boolean;
  applyPkg: boolean;
  json: boolean;
}

function takeValue(args: string[], index: number, flag: string): string {
  const val = args[index + 1];
  if (!val || val.startsWith('--')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return val;
}

export function parseDoctorArgs(args: string[]): ParsedDoctorArgs {
  const parsed: ParsedDoctorArgs = { workspace: false, json: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--dir' || arg === '--root') {
      parsed.rootDir = takeValue(args, i, arg);
      i++;
    } else if (arg === '--workspace') {
      parsed.workspace = true;
    } else if (arg === '--json') {
      parsed.json = true;
    } else {
      throw new Error(`Unknown flag for doctor: ${arg}`);
    }
  }
  return parsed;
}

export function parseAddArgs(args: string[]): ParsedAddArgs {
  const parsed: ParsedAddArgs = {
    modules: [],
    dryRun: false,
    force: false,
    applyPkg: false,
    json: false,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--dir' || arg === '--root') {
      parsed.rootDir = takeValue(args, i, arg);
      i++;
    } else if (arg === '--name') {
      parsed.name = takeValue(args, i, arg);
      i++;
    } else if (arg === '--dry-run') {
      parsed.dryRun = true;
    } else if (arg === '--force') {
      parsed.force = true;
    } else if (arg === '--apply-pkg') {
      parsed.applyPkg = true;
    } else if (arg === '--json') {
      parsed.json = true;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown flag for add: ${arg}`);
    } else {
      if (!isValidModuleId(arg)) {
        throw new Error(`Unknown module "${arg}". Available: ${ALL_MODULE_IDS.join(', ')}`);
      }
      parsed.modules.push(arg);
    }
  }

  if (parsed.modules.length === 0) {
    throw new Error(`Specify at least one module. Available: ${ALL_MODULE_IDS.join(', ')}`);
  }

  return parsed;
}
