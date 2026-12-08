# Additive Non-Destructive Stamp Modules Over Monolithic Templates

- **Status**: accepted

`stamp` provides small, composable **Stamp Modules** rather than rigid full-repo templates so both brand-new and existing repositories (Next.js, Expo, NestJS/Prisma, and `@saksia/*` MCP tools) can adopt only the conventions that fit their **Stack Profile**. File writes are non-destructive by default (skipping existing files unless `--force` is passed) and `package.json` updates are opt-in via `--apply-pkg` (`Package Merge`) so retrofitting an active repo never clobbers developer customizations.
