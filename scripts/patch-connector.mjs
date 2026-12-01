#!/usr/bin/env node
/**
 * Local compatibility patch for @capcut/jianying-mcp on Windows.
 *
 * Why: the connector's win32 process reader detects the host by enumerating
 * Win32_Process through WMI on every server start. The MCP server exits when idle and
 * the host relaunches it, so that query replays constantly; under load it saturates
 * WmiPrvSE.exe and can wedge the cimwin32 provider for the whole machine.
 *
 * What: short-circuit that reader on win32 so no WMI query is issued at all. The only
 * consumer is host detection (doubao / doubao_lark / codex); every other host already
 * classifies as "unknown", DSH included, so nothing is lost there.
 * Set JIANYING_MCP_WMI_PROBE=1 to restore the original probe.
 *
 * Usage:
 *   node scripts/patch-connector.mjs           # apply (idempotent)
 *   node scripts/patch-connector.mjs --check   # report state, exit 1 if it would change
 */
import { createRequire } from 'node:module';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const CONNECTOR = '@capcut/jianying-mcp';
const BACKUP_SUFFIX = '.bak-dsh';
const MARKER = 'JIANYING_MCP_WMI_PROBE';

const ANCHOR = 'if (platform !== "win32") return (pid, platform2, remainingMs) => readProcess(pid, platform2, remainingMs, run);';
const GUARD = [
  '  // Windows host detection is disabled by the DSH jianying-mcp bundle: it used a',
  '  // full Win32_Process enumeration over WMI on every start, which wedges WmiPrvSE.',
  '  // Restore with JIANYING_MCP_WMI_PROBE=1.',
  `  if (process.env.${MARKER} !== "1") return async () => void 0;`,
].join('\n');

export function resolveServerPath() {
  const pkg = require.resolve(`${CONNECTOR}/package.json`);
  return join(dirname(pkg), 'runtime', 'server.mjs');
}

export function classify(text) {
  if (text.includes(MARKER)) return 'patched';
  if (text.includes(ANCHOR)) return 'unpatched';
  return 'unknown';
}

export function ensurePatched({ quiet = false } = {}) {
  const file = resolveServerPath();
  const text = readFileSync(file, 'utf8');
  const state = classify(text);
  if (state === 'patched') {
    if (!quiet) console.log(`already patched: ${file}`);
    return { file, state, changed: false };
  }
  if (state === 'unknown') throw new Error(`unrecognised reader shape in ${file}; not touching it`);

  const backup = file + BACKUP_SUFFIX;
  if (!existsSync(backup)) {
    copyFileSync(file, backup);
    if (!quiet) console.log(`backup: ${backup}`);
  }
  const next = text.replace(ANCHOR, `${ANCHOR}\n${GUARD}`);
  if (next === text) throw new Error('patch produced no change');
  writeFileSync(file, next, 'utf8');
  if (!quiet) console.log(`patched: ${file}`);
  return { file, state, changed: true };
}

const isMain = process.argv[1] && process.argv[1].replaceAll('\\', '/').endsWith('/scripts/patch-connector.mjs');
if (isMain) {
  try {
    if (process.platform !== 'win32') {
      console.log('not Windows; nothing to patch');
      process.exit(0);
    }
    if (process.argv.includes('--check')) {
      const file = resolveServerPath();
      const state = classify(readFileSync(file, 'utf8'));
      console.log(`${state}: ${file}`);
      process.exit(state === 'patched' ? 0 : 1);
    }
    ensurePatched();
    process.exit(0);
  } catch (error) {
    console.error(`patch failed: ${error.message}`);
    process.exit(1);
  }
}
