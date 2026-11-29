/**
 * 测试文件解析器
 *
 * 为什么不用 `node --test` 加通配符路径：
 * 通配符展开依赖 Node >= 21 的 glob 支持或 shell 展开。Cloudflare Pages 按
 * .node-version 跑 Node 20，会把通配符字面量当成文件名，直接报 Could not find
 * （2026-11-29 实际发生于构建机 /opt/buildhome/repo/ 下）。
 * 本机 Node 22 支持 glob，所以本地全绿、云端失败——这类差异最难自查。
 *
 * 这里自己读目录、显式传文件列表，任何 Node 版本行为一致。
 */

import { readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'tests');

const files = readdirSync(dir)
  .filter((f) => f.endsWith('.test.mjs'))
  .sort()
  .map((f) => join(dir, f));

if (files.length === 0) {
  console.error('✗ tests/ 目录下没有 *.test.mjs 文件');
  process.exit(1);
}

const r = spawnSync(process.execPath, ['--test', ...files], {
  stdio: 'inherit',
  cwd: root,
});

process.exit(r.status ?? 1);
