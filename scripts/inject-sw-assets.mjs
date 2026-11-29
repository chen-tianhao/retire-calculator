/**
 * 把构建产物清单注入 dist/sw.js
 *
 * 时机：vite build 之后。因为 assets 的文件名带内容哈希，只能在构建完成后才知道。
 * 源文件 public/sw.js 保留 __BUILD_ASSETS__ 占位符，构建产物里替换成实际数组。
 */

import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(__dirname, '../dist');

const swPath = resolve(DIST, 'sw.js');
if (!existsSync(swPath)) {
  console.error('✗ dist/sw.js 不存在，先执行 vite build');
  process.exit(1);
}

const assetsDir = resolve(DIST, 'assets');
const files = existsSync(assetsDir)
  ? readdirSync(assetsDir).filter((f) => /\.(js|css)$/.test(f)).sort()
  : [];

const list = files.map((f) => `/assets/${f}`);
const literal = JSON.stringify(list, null, 2);

const sw = readFileSync(swPath, 'utf8');
if (!sw.includes('__BUILD_ASSETS__')) {
  console.error('✗ dist/sw.js 中找不到占位符 __BUILD_ASSETS__');
  process.exit(1);
}

writeFileSync(swPath, sw.replace('__BUILD_ASSETS__', literal), 'utf8');
console.log(`✓ 已注入 ${list.length} 个构建产物到 dist/sw.js`);
for (const f of list) console.log(`    ${f}`);
