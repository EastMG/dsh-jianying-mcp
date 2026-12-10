#!/usr/bin/env node
/**
 * Local compatibility patch for @capcut/jianying-mcp on Windows.
 *
 * Two independent WMI triggers are disabled here. Both made WmiPrvSE.exe eat
 * 4-17 cores on this machine. Upstream 0.8.98 removed both, but we cannot
 * upgrade the connector because the JianyingHubMCP shared-backend build is
 * pinned to 0.8.85, so the fix is applied locally.
 *
 * 1. WMI host probe (JIANYING_MCP_WMI_PROBE).
 *    The connector's win32 process reader detects the host by enumerating
 *    Win32_Process through WMI on every server start. The MCP server exits when
 *    idle and the host relaunches it, so that query replays constantly; under
 *    load it saturates WmiPrvSE.exe and can wedge the cimwin32 provider for the
 *    whole machine. Short-circuit the reader on win32 so no WMI query is issued
 *    at all. The only consumer is host detection (doubao / doubao_lark / codex);
 *    every other host already classifies as "unknown", DSH included, so nothing
 *    is lost there.
 *
 * 2. Windows liveness probe (JIANYING_MCP_TASKLIST_PROBE).
 *    isLiveProcess() and clientProcessState() answered "is this PID alive?" with
 *    tasklist.exe /FI "PID eq <pid>". tasklist resolves such filters through WMI
 *    (Win32_Process WHERE ProcessId = <pid>), so every liveness check became a
 *    WMI query. The connector polls the shared-backend PID once per second, and
 *    one Win32_Process query takes ~3.5 s on this machine, so the queries overlap
 *    and pile up inside cimwin32 until WmiPrvSE.exe burns 4-17 cores.
 *    process.kill(pid, 0) already proved the process is alive before the tasklist
 *    call, and Windows has no zombie state to detect, so the probe is redundant.
 *    Upstream 0.8.98 dropped these tasklist calls altogether.
 *
 * Restore the original behaviour with JIANYING_MCP_WMI_PROBE=1 and/or
 * JIANYING_MCP_TASKLIST_PROBE=1.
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

const WMI_MARKER = 'JIANYING_MCP_WMI_PROBE';
const TASKLIST_ENV = 'JIANYING_MCP_TASKLIST_PROBE';
const TASKLIST_PROBE = 'PID eq';

const WMI_ANCHOR = 'if (platform !== "win32") return (pid, platform2, remainingMs) => readProcess(pid, platform2, remainingMs, run);';
const WMI_GUARD = [
  '  // Windows host detection is disabled by the DSH jianying-mcp bundle: it used a',
  '  // full Win32_Process enumeration over WMI on every start, which wedges WmiPrvSE.',
  '  // Restore with JIANYING_MCP_WMI_PROBE=1.',
  '  if (process.env.JIANYING_MCP_WMI_PROBE !== "1") return async () => void 0;'
].join('\n');

const TASKLIST_STATE_MARKER = 'DSH_PATCH_TASKLIST_CLIENT_STATE';
const TASKLIST_STATE_FROM = [
  '  if (platform !== "win32") return "running";',
  '  try {',
  '    const { stdout } = await inspect2("tasklist.exe", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], {'
].join('\n');
const TASKLIST_STATE_TO = [
  '  if (platform !== "win32") return "running";',
  '  // ' + TASKLIST_STATE_MARKER,
  '  // DSH patch: tasklist.exe resolves /FI filters through WMI (Win32_Process WHERE',
  '  // ProcessId = ...), and this connector polls liveness once per second, so the',
  '  // queries pile up inside cimwin32 until WmiPrvSE.exe eats 4-17 cores.',
  '  // kill(pid, 0) above already proved the process is alive.',
  '  // Restore with JIANYING_MCP_TASKLIST_PROBE=1.',
  '  if (process.env.JIANYING_MCP_TASKLIST_PROBE !== "1") return "running";',
  '  try {',
  '    const { stdout } = await inspect2("tasklist.exe", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], {'
].join('\n');

const TASKLIST_LIVE_MARKER = 'DSH_PATCH_TASKLIST_LIVE_PROCESS';
const TASKLIST_LIVE_FROM = [
  '  if (platform === "win32") {',
  '    const status = inspectWindowsPid();',
  '    if (status.status === 0) return new RegExp(`,"${pid}",`).test(status.stdout);',
  '  }'
].join('\n');
const TASKLIST_LIVE_TO = [
  '  // ' + TASKLIST_LIVE_MARKER,
  '  // DSH patch: see clientProcessState() above - tasklist.exe resolves /FI filters',
  '  // through WMI, which saturates cimwin32 when polled at 1 Hz.',
  '  // kill(pid, 0) above already proved the process is alive, and Windows has no',
  '  // zombie state to detect.',
  '  // Restore with JIANYING_MCP_TASKLIST_PROBE=1.',
  '  if (platform === "win32" && process.env.JIANYING_MCP_TASKLIST_PROBE === "1") {',
  '    const status = inspectWindowsPid();',
  '    if (status.status === 0) return new RegExp(`,"${pid}",`).test(status.stdout);',
  '  }'
].join('\n');

const STEPS = [
  {
    id: 'wmi-probe',
    marker: WMI_MARKER,
    from: WMI_ANCHOR,
    to: WMI_ANCHOR + '\n' + WMI_GUARD,
    satisfied: (text) => text.includes(WMI_MARKER)
  },
  {
    id: 'tasklist-client-state',
    marker: TASKLIST_STATE_MARKER,
    from: TASKLIST_STATE_FROM,
    to: TASKLIST_STATE_TO,
    satisfied: (text) => text.includes(TASKLIST_STATE_MARKER) || !text.includes(TASKLIST_PROBE)
  },
  {
    id: 'tasklist-live-process',
    marker: TASKLIST_LIVE_MARKER,
    from: TASKLIST_LIVE_FROM,
    to: TASKLIST_LIVE_TO,
    satisfied: (text) => text.includes(TASKLIST_LIVE_MARKER) || !text.includes(TASKLIST_PROBE)
  }
];

export function resolveServerPath() {
  const pkg = require.resolve(`${CONNECTOR}/package.json`);
  return join(dirname(pkg), 'runtime', 'server.mjs');
}

function countOccurrences(text, needle) {
  let count = 0;
  let index = text.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = text.indexOf(needle, index + needle.length);
  }
  return count;
}

export function classify(text) {
  const applied = STEPS.filter((step) => step.satisfied(text)).length;
  if (applied === STEPS.length) return 'patched';
  if (applied === 0) return 'unpatched';
  return 'partial';
}

export function ensurePatched({ quiet = false } = {}) {
  const file = resolveServerPath();
  let text = readFileSync(file, 'utf8');
  const applied = [];
  for (const step of STEPS) {
    if (step.satisfied(text)) continue;
    const hits = countOccurrences(text, step.from);
    if (hits !== 1) {
      throw new Error(`patch ${step.id}: anchor matched ${hits} times in ${file}; not touching it`);
    }
    const backup = `${file}.bak-dsh-${step.id}`;
    if (!existsSync(backup)) {
      copyFileSync(file, backup);
      if (!quiet) console.log(`backup: ${backup}`);
    }
    text = text.replace(step.from, step.to);
    applied.push(step.id);
  }
  if (applied.length === 0) {
    if (!quiet) console.log(`already patched: ${file}`);
    return { file, state: classify(text), changed: false, applied: [] };
  }
  writeFileSync(file, text, 'utf8');
  if (!quiet) console.log(`patched ${applied.join(', ')}: ${file}`);
  return { file, state: classify(text), changed: true, applied };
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
