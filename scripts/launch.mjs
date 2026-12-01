#!/usr/bin/env node
/**
 * MCP launcher for @capcut/jianying-mcp.
 *
 * Exists so the Windows WMI compatibility patch survives reinstalls: the connector's
 * server.mjs is checked (and patched if needed) right before it is started.
 *
 * Set JIANYING_MCP_NO_PATCH=1 to start the connector untouched.
 */
import { spawn } from 'node:child_process';
import { ensurePatched, resolveServerPath } from './patch-connector.mjs';

let server;
try {
  server = resolveServerPath();
  if (process.platform === 'win32' && process.env.JIANYING_MCP_NO_PATCH !== '1') {
    const result = ensurePatched({ quiet: true });
    if (result.changed) process.stderr.write('[jianying-mcp] patched connector for Windows WMI compatibility\n');
  }
} catch (error) {
  process.stderr.write(`[jianying-mcp] launcher: ${error.message}\n`);
  process.exit(1);
}

const child = spawn(process.execPath, [server, '--standalone'], { stdio: 'inherit', windowsHide: true });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
  });
}
child.once('error', (error) => {
  process.stderr.write(`[jianying-mcp] cannot start connector: ${error.message}\n`);
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
