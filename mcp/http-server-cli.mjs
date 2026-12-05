#!/usr/bin/env node
import { createMcpHttpServer } from './http-server.mjs';

function log(message) { process.stderr.write(`[character-studio-mcp-http] ${message}\n`); }

const api = await createMcpHttpServer();
await api.listen();
log(`ready · ${api.url} · ${api.runtime.tools.size} tools · workspace ${api.runtime.workspaceRoot}`);
const shutdown = async () => { try { await api.close(); } finally { process.exit(0); } };
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
