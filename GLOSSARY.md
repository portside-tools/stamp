# stamp

stamp is a modular, non-destructive stack and convention stamper for bootstrapping new repositories or retrofitting existing ones.

## Language

**Stamp Module**:
A small, self-contained additive unit (`anchor`, `pglite-rls`, `env-zod`, `ci-node`, `supabase-ssr`, `mcp-tool`) that generates specific files and optional `package.json` suggestions.
_Avoid_: Blueprint pack, generator plugin

**Stack Profile**:
The auto-detected set of repository traits (`next`, `expo`, `supabase`, `prisma`, `typescript`, `mcp`) used to tailor generated files and **Repo Health** recommendations.
_Avoid_: Framework fingerprint, project flavor

**Repo Health**:
The diagnostic report produced by `inspect_repo_health` / `stamp doctor` listing detected traits, installed **Stamp Modules**, and recommended missing modules.
_Avoid_: Compliance score, audit grade

**Package Merge**:
The opt-in (`--apply-pkg` / `applyPkg: true`) operation that adds missing `scripts`, `dependencies`, or `devDependencies` into `package.json` without overwriting existing keys.
_Avoid_: Manifest patch, dependency injection
