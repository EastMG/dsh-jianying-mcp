#!/usr/bin/env node
/**
 * 上游版本巡检：把锁定的连接器版本和 npm latest 比一比；
 * 加 --inspect 时顺带下载 latest 的 tarball，静态检查 Windows 补丁是否仍然需要。
 *
 * 用法：
 *   node scripts/check-upstream.mjs              # 版本对比
 *   node scripts/check-upstream.mjs --inspect    # 另外静态检查 latest 需要哪些补丁
 *   node scripts/check-upstream.mjs --json       # 机器可读
 *
 * 退出码：0 无更新；1 有更新；2 检查失败。
 * 只读：不安装、不改 node_modules；临时下载的 tarball 用完即删。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from './patch-connector.mjs';

const PKG = '@capcut/jianying-mcp';
const own = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const pinned = own.dependencies?.[PKG] ?? '?';
const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

function run(cmd, args, options = {}) {
  if (isWin) {
    // npm is a .cmd shim; run it through cmd.exe instead of shell:true (which warns on Node 22+).
    const line = [cmd, ...args]
      .map((part) => (/[\s"&|<>()^]/.test(part) ? `"${part.replaceAll('"', '""')}"` : part))
      .join(' ');
    return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line], { encoding: 'utf8', timeout: 60000, ...options });
  }
  return spawnSync(cmd, args, { encoding: 'utf8', timeout: 60000, ...options });
}

function compare(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

const LABEL = {
  applied: '已满足（无需补丁）',
  'not-needed': '该探测已不存在（无需补丁）',
  pending: '仍需补丁',
  absent: '锚点不存在（上游已改写）',
  ambiguous: '锚点多处匹配（需人工核对）',
};

const jsonMode = process.argv.includes('--json');
const inspectMode = process.argv.includes('--inspect');
const out = { plugin: own.version, pinned, latest: null, updateAvailable: null, inspected: null, error: null };

function fail(message) {
  out.error = message;
  if (jsonMode) console.log(JSON.stringify(out, null, 2));
  else console.error(`check-upstream: ${message}`);
  process.exit(2);
}

const tags = run(npm, ['view', PKG, 'dist-tags', '--json']);
if (tags.status !== 0 || !tags.stdout?.trim()) {
  fail(`npm view 失败: ${(tags.stderr || tags.stdout || `exit ${tags.status}`).trim().slice(0, 300)}`);
}
let distTags;
try {
  distTags = JSON.parse(tags.stdout);
} catch {
  fail(`npm view 返回的不是 JSON: ${tags.stdout.slice(0, 200)}`);
}
out.latest = distTags.latest ?? null;
if (!out.latest) fail('npm dist-tags 里没有 latest');
out.updateAvailable = compare(out.latest, pinned) > 0;

if (inspectMode) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-jianying-upstream-'));
  try {
    const pack = run(npm, ['pack', `${PKG}@${out.latest}`, '--silent'], { cwd: dir, timeout: 180000 });
    if (pack.status !== 0) throw new Error(`npm pack 失败: ${(pack.stderr || `exit ${pack.status}`).trim().slice(0, 200)}`);
    const tgz = readdirSync(dir).find((name) => name.endsWith('.tgz'));
    if (!tgz) throw new Error('npm pack 没有产出 tarball');
    const untar = spawnSync('tar', ['-xzf', tgz], { cwd: dir, encoding: 'utf8', timeout: 60000 });
    if (untar.status !== 0) throw new Error(`tar 解包失败: ${(untar.stderr || `exit ${untar.status}`).trim().slice(0, 200)}`);

    const candidates = ['package/runtime/server.mjs', 'package/runtime/shared-backend.mjs'];
    const files = [];
    for (const rel of candidates) {
      const abs = join(dir, rel);
      if (!existsSync(abs)) continue;
      const result = inspect(readFileSync(abs, 'utf8'));
      files.push({
        file: rel.replace('package/runtime/', ''),
        state: result.state,
        steps: result.steps.map((step) => ({ id: step.id, state: step.state })),
      });
    }
    out.inspected = { version: out.latest, files };
  } catch (error) {
    out.inspected = { version: out.latest, error: error.message };
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

if (jsonMode) {
  console.log(JSON.stringify(out, null, 2));
} else {
  console.log(`plugin    : dsh-jianying-mcp@${out.plugin}`);
  console.log(`connector : ${pinned}（package.json 锁定）`);
  console.log(`npm latest: ${out.latest}${out.updateAvailable ? '  ← 有新版本' : '  （已是最新）'}`);
  if (out.inspected) {
    if (out.inspected.error) {
      console.log(`inspect   : 失败 — ${out.inspected.error}`);
    } else {
      console.log(`inspect   : ${out.latest} 的 Windows 补丁需求（静态，不安装）`);
      for (const file of out.inspected.files) {
        console.log(`  ${file.file}  [${file.state}]`);
        for (const step of file.steps) {
          const label = LABEL[step.state] ?? step.state;
          console.log(`    ${step.id.padEnd(24)} ${label}`);
        }
      }
      const needsPatch = out.inspected.files.some((file) => file.steps.some((step) => step.state === 'pending'));
      console.log(needsPatch
        ? '  → latest 仍带 Windows 探测：升级前先确认补丁锚点、并在干净环境验证。'
        : '  → latest 静态看已不需要本地补丁。');
    }
  }
}

if (out.updateAvailable) {
  if (!jsonMode && !inspectMode) console.log('提示：加 --inspect 看 latest 是否仍需 Windows 补丁；本包不自动升级。');
  process.exitCode = 1;
}
