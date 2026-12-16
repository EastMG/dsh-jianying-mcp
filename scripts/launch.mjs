#!/usr/bin/env node
/**
 * MCP launcher for @capcut/jianying-mcp.
 *
 * Exists so the Windows WMI compatibility patch survives reinstalls: the connector's
 * server.mjs is checked (and patched if needed) right before it is started.
 *
 * Set JIANYING_MCP_NO_PATCH=1 to start the connector untouched.
 * Set JIANYING_MCP_PATCH_STRICT=1 to refuse to start when the patch cannot be applied.
 * By default a patch problem is reported on stderr and the connector still starts:
 * an upstream reshape must not brick the integration.
 */
import { spawn } from 'node:child_process';
import { ensurePatched, resolveServerPath } from './patch-connector.mjs';

let server;
try {
  server = resolveServerPath();
} catch (error) {
  process.stderr.write(`[jianying-mcp] launcher: ${error.message}\n`);
  process.exit(1);
}

if (process.platform === 'win32' && process.env.JIANYING_MCP_NO_PATCH !== '1') {
  try {
    const result = ensurePatched({ quiet: true });
    if (result.changed) process.stderr.write(`[jianying-mcp] patched connector for Windows WMI compatibility (${result.applied.join(', ')})\n`);
    if (result.skipped?.length) process.stderr.write(`[jianying-mcp] patch steps not needed (anchor absent): ${result.skipped.join(', ')}\n`);
  } catch (error) {
    process.stderr.write(`[jianying-mcp] compatibility patch skipped: ${error.message}\n`);
    if (process.env.JIANYING_MCP_PATCH_STRICT === '1') process.exit(1);
    process.stderr.write('[jianying-mcp] starting the connector unpatched; check scripts/check-upstream.mjs\n');
  }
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
