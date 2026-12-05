const { readFileSync } = require('node:fs');

const NODE_HOME = process.env.CHARACTER_STUDIO_NODE_HOME || '/usr/local/node-v22.14.0';
const ENV_FILE = process.env.CHARACTER_STUDIO_MCP_ENV_FILE || '/etc/openrigstudio/mcp.env';

function readEnvFile(path) {
  const values = {};
  let text = '';
  try { text = readFileSync(path, 'utf8'); } catch { return values; }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 0) continue;
    values[trimmed.slice(0, separator)] = trimmed.slice(separator + 1);
  }
  return values;
}

module.exports = {
  apps: [
    {
      name: 'openrigstudio-mcp',
      script: 'mcp/http-server-cli.mjs',
      cwd: '/var/www/OpenRigStudio',
      // The native renderer needs the global WebSocket client from Node 22.
      interpreter: `${NODE_HOME}/bin/node`,
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      kill_timeout: 15000,
      time: true,
      out_file: '/var/log/openrigstudio-mcp.out.log',
      error_file: '/var/log/openrigstudio-mcp.err.log',
      env: {
        ...readEnvFile(ENV_FILE),
        NODE_HOME,
        PATH: `${NODE_HOME}/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`,
      },
    },
  ],
};
