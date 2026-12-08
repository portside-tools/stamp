export type ModuleId =
  | 'anchor'
  | 'pglite-rls'
  | 'env-zod'
  | 'ci-node'
  | 'supabase-ssr'
  | 'mcp-tool'
  | 'envguard'
  | 'relay';

export type StackTrait =
  | 'next'
  | 'expo'
  | 'supabase'
  | 'prisma'
  | 'typescript'
  | 'mcp'
  | 'node';

export interface StackProfile {
  rootDir: string;
  repoName: string;
  traits: StackTrait[];
  packageManager: 'npm' | 'pnpm' | 'yarn';
  scripts: string[];
  hasPackageJson: boolean;
  usesSrcDir: boolean;
}

export interface PlannedFile {
  relativePath: string;
  content: string;
}

export interface PackageSuggestion {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export interface StampModuleSpec {
  id: ModuleId;
  title: string;
  description: string;
  appliesTo: (profile: StackProfile) => boolean;
  isInstalled: (rootDir: string) => boolean;
  render: (
    profile: StackProfile,
    options: { name?: string },
  ) => {
    files: PlannedFile[];
    pkg?: PackageSuggestion;
    notes?: string[];
  };
}

export interface ModuleRecommendation {
  id: ModuleId;
  title: string;
  reason: string;
}

export interface RepoHealthReport {
  rootDir: string;
  repoName: string;
  traits: StackTrait[];
  installed: ModuleId[];
  recommended: ModuleRecommendation[];
  optional: ModuleId[];
}

export interface WorkspaceHealthReport {
  workspaceDir: string;
  totalRepos: number;
  repos: RepoHealthReport[];
}

export interface FileApplyAction {
  relativePath: string;
  status: 'created' | 'overwritten' | 'skipped' | 'would-create' | 'would-overwrite';
}

export interface PackageMergeSummary {
  applied: boolean;
  addedScripts: string[];
  addedDependencies: string[];
  addedDevDependencies: string[];
  suggested: PackageSuggestion;
}

export interface ApplyModulesOptions {
  rootDir?: string;
  modules: ModuleId[];
  name?: string;
  dryRun?: boolean;
  force?: boolean;
  applyPkg?: boolean;
}

export interface ApplyModulesResult {
  ok: boolean;
  rootDir: string;
  dryRun: boolean;
  modules: ModuleId[];
  files: FileApplyAction[];
  packageMerge: PackageMergeSummary;
  notes: string[];
}
