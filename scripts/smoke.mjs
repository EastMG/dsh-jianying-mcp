#!/usr/bin/env node
/**
 * 剪映 MCP 冒烟检查（只读）。
 *
 * 剪映客户端随时会自动更新，更新后"旧组合是否仍然可用"是未知的。
 * 这个脚本不碰任何工程：只做握手 + 列工程 + 查状态，三件事都是只读。
 *
 * 用法：
 *   node scripts/smoke.mjs [--editor|--hub]
 *
 * 退出码：
 *   0  通过
 *   1  连接器起了但业务调用失败（多半是客户端/协议不匹配）
 *   2  环境问题（连接器未安装、Node 版本过低、剪映没运行）
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const require = createRequire(import.meta.url);

const wantHub = process.argv.includes('--hub');
const kind = wantHub ? 'hub' : 'editor';

function fail(code, message) {
  console.error(`SMOKE FAIL (${code}): ${message}`);
  process.exit(code);
}

// ── 环境 ────────────────────────────────────────────────────────────────
if (process.platform !== 'win32' && process.platform !== 'darwin') {
  fail(2, `unsupported platform ${process.platform}`);
}
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
if (nodeMajor < 18 || (nodeMajor === 18 && nodeMinor < 17)) {
  fail(2, `Node.js >=18.17 required, got ${process.versions.node}`);
}

let pkgPath;
try {
  pkgPath = require.resolve('@capcut/jianying-mcp/package.json');
} catch {
  fail(2, '@capcut/jianying-mcp is not installed next to this package');
}
const connectorRoot = dirname(pkgPath);
const connectorVersion = JSON.parse(readFileSync(pkgPath, 'utf8')).version;
const serverEntry = join(connectorRoot, 'runtime', 'server.mjs');
const ownPkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const skillFile = new URL('../SKILL.md', import.meta.url);

// 发现文件只是"剪映这边有没有开桥"的信号，不读取令牌。
const discovery = join(tmpdir(), 'infinite-canvas-native-bridge.json');
let bridge = null;
try {
  const raw = JSON.parse(readFileSync(discovery, 'utf8'));
  bridge = { port: raw.port, pid: raw.pid, version: raw.version };
  // 发现文件会残留：剪映正常退出或崩溃后文件还在，pid 已经死了。
  if (Number.isInteger(raw.pid)) {
    try {
      process.kill(raw.pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') bridge.stale = true;
    }
  }
} catch {
  bridge = null;
}

console.log(`plugin    : dsh-jianying-mcp@${ownPkg.version}`);
console.log(`skill     : ${existsSync(skillFile) ? 'SKILL.md present' : 'SKILL.md MISSING'}`);
console.log(`connector : ${connectorVersion}`);
console.log(`node      : ${process.versions.node}`);
console.log(`bridge    : ${bridge ? `port ${bridge.port}, pid ${bridge.pid}, discovery v${bridge.version}${bridge.stale ? ' （pid 已退出，发现文件是残留）' : ''}` : '发现文件缺失（剪映没运行，或版本不支持）'}`);

// ── 握手 ────────────────────────────────────────────────────────────────
const child = spawn(process.execPath, [serverEntry, '--standalone'], {
  cwd: connectorRoot,
  stdio: ['pipe', 'pipe', 'pipe'],
});

let buffer = '';
const pending = new Map();
child.stdout.on('data', chunk => {
  buffer += chunk.toString();
  let index;
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    try {
      const message = JSON.parse(line);
      if (message.id && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
      }
    } catch { /* 非 JSON 行忽略 */ }
  }
});
child.stderr.on('data', chunk => {
  const text = chunk.toString().trim();
  if (text) console.error(`[connector] ${text.slice(0, 300)}`);
});

const send = value => child.stdin.write(`${JSON.stringify(value)}\n`);
const rpc = (id, method, params, timeoutMs = 60000) => new Promise(resolve => {
  const timer = setTimeout(() => resolve({ timeout: true }), timeoutMs);
  pending.set(id, message => {
    clearTimeout(timer);
    resolve(message);
  });
  send({ jsonrpc: '2.0', id, method, params });
});

const shutdown = code => {
  try { child.kill(); } catch { /* ignore */ }
  process.exit(code);
};

const init = await rpc(1, 'initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'dsh-jianying-mcp-smoke', version: '0.1.0' },
});
if (init.timeout) fail(1, 'initialize timed out — connector did not answer');
if (init.error) fail(1, `initialize failed: ${JSON.stringify(init.error).slice(0, 200)}`);
send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });

const list = await rpc(2, 'tools/list', {});
const toolCount = list.result?.tools?.length ?? 0;
if (!toolCount) fail(1, 'tools/list returned nothing');
console.log(`tools     : ${toolCount}`);

// ── 只读业务调用 ────────────────────────────────────────────────────────
const checks = [
  ['get_jianying_installation', {}],
  ['list_projects', { pageSize: 1 }],
  ['get_jianying_state', { kind }],
];

let failed = 0;
let nextId = 10;
const results = new Map();
for (const [name, args] of checks) {
  const reply = await rpc(nextId++, 'tools/call', { name, arguments: args });
  results.set(name, reply.result?.structuredContent);
  if (reply.timeout) {
    console.log(`  ✗ ${name}: timeout`);
    failed += 1;
    continue;
  }
  const payload = reply.result?.structuredContent ?? reply.result?.content?.[0]?.text ?? reply.error;
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const code = reply.result?.structuredContent?.userGuidance?.code;
  const isError = reply.result?.isError === true || Boolean(reply.error);
  if (isError) {
    failed += 1;
    console.log(`  ✗ ${name}: ${code ?? 'error'} — ${text.slice(0, 220)}`);
  } else {
    const hint = name === 'list_projects'
      ? `totalMatched=${reply.result?.structuredContent?.totalMatched ?? '?'}`
      : name === 'get_jianying_state'
        ? `ready=${reply.result?.structuredContent?.ready}`
        : text.slice(0, 80);
    console.log(`  ✓ ${name}: ${hint}`);
  }
}

if (failed) {
  console.error(`SMOKE FAIL (1): ${failed} read-only call(s) failed — 多半是剪映版本与连接器不匹配，见 references/troubleshooting.md`);
  shutdown(1);
}

// 环境判据：接口不报错 ≠ 客户端可用。草稿列表是从磁盘读的，剪映没运行也能返回。
if (bridge?.stale) {
  console.error('SMOKE FAIL (2): 发现文件里的 pid 已退出 —— 剪映没在运行，本地桥是残留');
  shutdown(2);
}
if (results.get('get_jianying_state')?.ready === false) {
  console.error('SMOKE FAIL (2): 剪映在运行但没有就绪的工程（ready=false）——先打开一个工程再试');
  shutdown(2);
} else {
  console.log(`SMOKE PASS: connector ${connectorVersion} · 本地桥可用${bridge ? `（discovery v${bridge.version}）` : ''}`);
  console.log('注意：通过只代表只读链路可用。写操作（提交任务/导出）需另行验证。');
  shutdown(0);
}
