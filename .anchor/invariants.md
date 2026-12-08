# Invariants

## Keep stdout clean in MCP server and core modules
- **paths**: `src/detect.ts`, `src/modules.ts`, `src/engine.ts`, `src/server.ts`
- **forbid**: `/console\.log\(/`
- **reason**: MCP stdio transport uses stdout for JSON-RPC frames; never write console.log from core or server modules.
