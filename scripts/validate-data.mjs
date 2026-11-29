/**
 * 数据校验：npm run data:check
 *
 * 七条规则（对应设计文档 9.6）：
 *   1. Schema 完整性
 *   2. 计发基数区间（防口径混用导致的量级错误）
 *   3. 逻辑一致性（居保基础标准不应接近职工计发基数）
 *   4. 相邻年度增速异常
 *   5. 来源完整性
 *   6. 未完成条目（pending）清单
 *   7. 城市覆盖
 *
 * 另有政策表自身的结构校验（单调性、封顶、边界值）。
 * 任一 error 即以非零码退出，阻断部署。
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(__dirname, '../public/data');

const errors = [];
const warnings = [];
const infos = [];
let checks = 0;

const ok = () => { checks++; };
const err = (rule, msg) => { checks++; errors.push(`[${rule}] ${msg}`); };
const warn = (rule, msg) => { checks++; warnings.push(`[${rule}] ${msg}`); };
const info = (rule, msg) => { infos.push(`[${rule}] ${msg}`); };

const read = (f) => {
  try {
    return JSON.parse(readFileSync(resolve(DATA, f), 'utf8'));
  } catch (e) {
    console.error(`✗ 无法读取或解析 ${f}: ${e.message}`);
    process.exit(1);
  }
};

const cities = read('cities.json');
const policy = read('policy.json');
const official = read('official.json');

const STATUSES = ['published', 'provisional', 'projected', 'pending'];
const CONFIDENCE = ['high', 'medium', 'low'];

// ---------------------------------------------------------------------------
// 规则 1：Schema 完整性
// ---------------------------------------------------------------------------
const flatCities = (cities.provinces ?? []).flatMap((p) =>
  (p.cities ?? []).map((c) => ({ ...c, province: p.code, provinceName: p.name })),
);
if (flatCities.length !== 25) err('schema', `cities.json 城市数应为 25，实际 ${flatCities.length}`);
else ok();

const seenCodes = new Set();
for (const c of flatCities) {
  if (!/^\d{6}$/.test(c.code ?? '')) err('schema', `城市代码格式非法：${c.code}（${c.name}）`);
  else ok();
  if (seenCodes.has(c.code)) err('schema', `城市代码重复：${c.code}`);
  seenCodes.add(c.code);
  if (!c.name) err('schema', `城市 ${c.code} 缺少 name`);
}

for (const prov of ['JS', 'ZJ', 'SH']) {
  const p = official.pension_base?.[prov];
  if (!p) { err('schema', `official.pension_base 缺少省份 ${prov}`); continue; }
  ok();
  const years = p.years ?? {};
  if (Object.keys(years).length === 0) err('schema', `${prov} 无任何年度计发基数`);
  for (const [y, e] of Object.entries(years)) {
    if (!/^\d{4}$/.test(y)) err('schema', `${prov}.${y} 年度键格式非法`);
    if (typeof e.value !== 'number' || !Number.isFinite(e.value)) err('schema', `${prov}.${y} value 非数值`);
    if (!STATUSES.includes(e.status)) err('schema', `${prov}.${y} status 非法：${e.status}`);
    if (!CONFIDENCE.includes(e.confidence)) err('schema', `${prov}.${y} confidence 非法或缺失`);
    if (!e.source) err('schema', `${prov}.${y} 缺少 source`);
    ok();
  }
}

for (const [y, e] of Object.entries(official.credit_rate?.years ?? {})) {
  if (typeof e.rate !== 'number') err('schema', `credit_rate.${y} rate 非数值`);
  if (!STATUSES.includes(e.status)) err('schema', `credit_rate.${y} status 非法`);
  ok();
}
if (official.credit_rate?.basis !== 'national') {
  err('schema', 'credit_rate.basis 必须为 national（记账利率由人社部、财政部全国统一公布，无省级差异）');
} else ok();

// 版本号一致性
const versions = {
  'cities.json': cities.policy_version,
  'policy.json': policy.policy_version,
  'official.json': official.policy_version,
};
const versionSet = new Set(Object.values(versions));
if (versionSet.size !== 1) err('schema', `policy_version 不一致：${JSON.stringify(versions)}`);
else ok();

// ---------------------------------------------------------------------------
// 规则 2：计发基数区间
// ---------------------------------------------------------------------------
const BASE_MIN = 4000;
const BASE_MAX = 20000;

for (const prov of ['JS', 'ZJ', 'SH']) {
  for (const [y, e] of Object.entries(official.pension_base?.[prov]?.years ?? {})) {
    if (e.status === 'pending') continue;
    if (e.value < BASE_MIN || e.value > BASE_MAX) {
      err('base-range',
        `${prov}.${y} 计发基数 ${e.value} 超出合理区间 [${BASE_MIN}, ${BASE_MAX}]，` +
        `极可能误填了缴费基数上下限或月平均数`);
    } else ok();
  }
}

// ---------------------------------------------------------------------------
// 规则 3：逻辑一致性（居保基础标准 vs 职工计发基数）
// ---------------------------------------------------------------------------
for (const [code, c] of Object.entries(official.resident_base?.cities ?? {})) {
  const provCode = code.slice(0, 2);
  const prov = provCode === '31' ? 'SH' : provCode === '32' ? 'JS' : provCode === '33' ? 'ZJ' : null;
  if (!prov) { err('logic', `城市 ${code} 无法映射到省份`); continue; }
  const pb = official.pension_base?.[prov]?.years ?? {};
  const latest = Object.keys(pb).sort().pop();
  const baseValue = latest ? pb[latest]?.value : null;

  for (const [y, e] of Object.entries(c.years ?? {})) {
    if (e.status === 'pending' || e.min == null) continue;
    // 绝对值区间：居保基础养老金通常在 100–2000 元之间，超出即疑似口径错误
    const RES_MIN = 100;
    const RES_MAX = 2000;
    if (e.min < RES_MIN || e.min > RES_MAX) {
      err('logic', `${code}.${y} 居保基础养老金 ${e.min} 元超出合理区间 [${RES_MIN}, ${RES_MAX}]，疑似口径错误`);
    } else ok();

    // 关系检查：居保标准不应接近职工计发基数。阈值取 1/6 而非 1/10——
    // 上海城乡差距小，居保 1555 元对职工基数 12577 的比值达 12.4%，用 1/10 会误报。
    if (baseValue && e.min > baseValue / 6) {
      err('logic', `${code}.${y} 居保基础养老金 ${e.min} 元超过职工计发基数的 1/6（${Math.round(baseValue / 6)} 元），口径可疑`);
    } else ok();
    if (e.max != null && e.min != null && e.max < e.min) {
      err('logic', `${code}.${y} 居保区间下限 ${e.min} 大于上限 ${e.max}`);
    } else ok();
  }
}

// ---------------------------------------------------------------------------
// 规则 4：相邻年度增速异常
// ---------------------------------------------------------------------------
const GROWTH_MIN = -0.10;
const GROWTH_MAX = 0.15;

for (const prov of ['JS', 'ZJ', 'SH']) {
  const years = Object.entries(official.pension_base?.[prov]?.years ?? {})
    .filter(([, e]) => e.status !== 'pending' && typeof e.value === 'number')
    .sort(([a], [b]) => a.localeCompare(b));
  for (let i = 1; i < years.length; i++) {
    const [y0, e0] = years[i - 1];
    const [y1, e1] = years[i];
    const g = e1.value / e0.value - 1;
    if (g < GROWTH_MIN || g > GROWTH_MAX) {
      err('growth',
        `${prov} ${y0}→${y1} 增速 ${(g * 100).toFixed(2)}% 超出 [${GROWTH_MIN * 100}%, ${GROWTH_MAX * 100}%]，` +
        `排查是否口径切换（如预发值改正式值）或年度值错位`);
    } else ok();
  }
}

// ---------------------------------------------------------------------------
// 规则 5：来源完整性
// ---------------------------------------------------------------------------
for (const prov of ['JS', 'ZJ', 'SH']) {
  for (const [y, e] of Object.entries(official.pension_base?.[prov]?.years ?? {})) {
    if (e.status === 'published' && e.confidence === 'high' && !e.source_url) {
      err('source', `${prov}.${y} 标记为 published/high 但缺少 source_url`);
    } else if (e.status === 'published' && e.confidence !== 'high' && !e.source_url) {
      warn('source', `${prov}.${y} 标记为 published 但无原文链接（confidence=${e.confidence}），需补链`);
    } else ok();
  }
}

for (const [y, e] of Object.entries(official.credit_rate?.years ?? {})) {
  if (e.status === 'published' && e.confidence === 'high' && !e.source_url) {
    err('source', `credit_rate.${y} 标记为 published/high 但缺少 source_url`);
  } else if (e.status === 'provisional' && e.confidence === 'low') {
    warn('source', `credit_rate.${y} 为低置信度临时值（${e.rate}），须标记后参与默认值计算（剔除反而会被历史高利率拉高均值），待人社部原文补齐后升级置信度`);
  } else ok();
}

for (const s of policy.sources ?? []) {
  if (!s.name || !s.url) err('source', `policy.sources 条目缺少 name 或 url：${JSON.stringify(s)}`);
  else ok();
}

// 居保条目的来源完整性（新增规则：与计发基数同标准）
for (const [code, c] of Object.entries(official.resident_base?.cities ?? {})) {
  for (const [y, e] of Object.entries(c.years ?? {})) {
    if (e.status === 'pending') continue;
    if (e.min == null) continue;
    if (!e.source) {
      err('source', `resident_base.${code}.${y} 有数值但缺少 source`);
    } else if (e.status === 'published' && e.confidence === 'high' && !e.source_url) {
      err('source', `resident_base.${code}.${y} 标记为 published/high 但缺少 source_url`);
    } else if (!e.source_url) {
      warn('source', `resident_base.${code}.${y} 缺官方原文链接（confidence=${e.confidence ?? '未标'}）`);
    } else ok();
  }
}

// ---------------------------------------------------------------------------
// 规则 6：未完成条目清单
// ---------------------------------------------------------------------------
const pendingBase = [];
for (const prov of ['JS', 'ZJ', 'SH']) {
  for (const [y, e] of Object.entries(official.pension_base?.[prov]?.years ?? {})) {
    if (e.status === 'pending') pendingBase.push(`${prov}.${y}`);
  }
}
if (pendingBase.length) warn('pending', `计发基数待补：${pendingBase.join(', ')}`); else ok();

const provisionalBase = [];
for (const prov of ['JS', 'ZJ', 'SH']) {
  for (const [y, e] of Object.entries(official.pension_base?.[prov]?.years ?? {})) {
    if (e.status === 'provisional') provisionalBase.push(`${prov}.${y}=${e.value}`);
  }
}
if (provisionalBase.length) info('pending', `计发基数为预发/代理值：${provisionalBase.join(', ')}`);

const pendingResident = Object.entries(official.resident_base?.cities ?? {})
  .filter(([, c]) => Object.keys(c.years ?? {}).length === 0)
  .map(([code, c]) => `${code} ${c.name}`);
if (pendingResident.length) {
  warn('pending', `居保基础养老金未录入 ${pendingResident.length}/25 市：${pendingResident.join('、')}`);
} else ok();

const pendingIncrement = Object.entries(official.resident_increment?.cities ?? {})
  .filter(([, c]) => c.status === 'pending')
  .map(([code, c]) => `${code} ${c.name}`);
if (pendingIncrement.length) {
  warn('pending', `居保缴费年限增发系数未录入 ${pendingIncrement.length}/25 市（多数地区规则为比例制或未公开，属预期缺口）`);
} else ok();

// ---------------------------------------------------------------------------
// 规则 7：城市覆盖
// ---------------------------------------------------------------------------
const officialCityCodes = new Set(Object.keys(official.resident_base?.cities ?? {}));
for (const c of flatCities) {
  if (!officialCityCodes.has(c.code)) err('coverage', `official.resident_base 缺少城市 ${c.code}（${c.name}）`);
  else ok();
}
const incrementCodes = new Set(Object.keys(official.resident_increment?.cities ?? {}));
for (const c of flatCities) {
  if (!incrementCodes.has(c.code)) err('coverage', `official.resident_increment 缺少城市 ${c.code}（${c.name}）`);
  else ok();
}
for (const code of officialCityCodes) {
  if (!seenCodes.has(code)) err('coverage', `official.resident_base 存在 cities.json 中不存在的城市 ${code}`);
  else ok();
}

// ---------------------------------------------------------------------------
// 政策表结构校验
// ---------------------------------------------------------------------------
const table = policy.retirement?.table ?? [];
const [from, to] = [policy.retirement?.table_range?.from, policy.retirement?.table_range?.to];
if (!from || !to) err('policy', 'retirement.table_range 缺失');
else ok();

const toIdx = (s) => { const [y, m] = s.split('-').map(Number); return y * 12 + m; };
if (table.length && (table[0].birth !== from || table[table.length - 1].birth !== to)) {
  err('policy', `retirement.table 首尾（${table[0]?.birth} ~ ${table.at(-1)?.birth}）与 table_range（${from} ~ ${to}）不符`);
} else ok();

for (let i = 1; i < table.length; i++) {
  if (toIdx(table[i].birth) - toIdx(table[i - 1].birth) !== 1) {
    err('policy', `retirement.table 出生年月不连续：${table[i - 1].birth} → ${table[i].birth}`);
    break;
  }
}
ok();

for (const cat of ['male', 'femaleMgmt', 'femaleWorker']) {
  let prev = 0;
  for (const row of table) {
    if (row[cat] < prev) { err('policy', `retirement.table.${cat} 在 ${row.birth} 出现回落（${prev} → ${row[cat]}）`); break; }
    prev = row[cat];
  }
  ok();
  const cap = policy.retirement?.cap_age_months?.[cat];
  if (table.at(-1)?.[cat] !== cap) err('policy', `${cat} 末端未封顶到 ${cap}，实际 ${table.at(-1)?.[cat]}`);
  else ok();
}

const minTable = policy.min_contrib_years?.table ?? [];
const yrs = Object.fromEntries(minTable.map((r) => [r.year, r.years]));
if (yrs[2029] !== 15) err('policy', `最低缴费年限 2029 年应为 15 年，实际 ${yrs[2029]}`); else ok();
if (yrs[2030] !== 15.5) err('policy', `最低缴费年限 2030 年应为 15.5 年，实际 ${yrs[2030]}`); else ok();
if (yrs[2039] !== 20) err('policy', `最低缴费年限 2039 年应为 20 年，实际 ${yrs[2039]}`); else ok();
for (let y = 2030; y <= 2039; y++) {
  if (Math.abs((yrs[y] - yrs[y - 1]) - 0.5) > 1e-9) { err('policy', `最低缴费年限 ${y - 1}→${y} 增量不等于 0.5 年`); break; }
}
ok();

const pm = policy.payout_months?.table ?? {};
if (pm[40] !== 233 || pm[60] !== 139 || pm[70] !== 56) err('policy', '计发月数表边界档位不符（应为 40→233、60→139、70→56）');
else ok();
for (const a of Object.keys(pm).map(Number).sort((x, y) => x - y)) {
  if (a > 40 && pm[a] >= pm[a - 1]) { err('policy', `计发月数表在 ${a} 岁未递减`); break; }
}
ok();

// ---------------------------------------------------------------------------
// 输出
// ---------------------------------------------------------------------------
const line = '─'.repeat(64);
console.log(line);
console.log(`数据校验｜policy_version ${official.policy_version}｜共 ${checks} 项检查`);
console.log(line);

if (errors.length) {
  console.log(`\n✗ 错误 ${errors.length} 项（必须修复，阻断部署）`);
  for (const e of errors) console.log(`  · ${e}`);
} else {
  console.log('\n✓ 错误 0 项');
}

if (warnings.length) {
  console.log(`\n⚠ 警告 ${warnings.length} 项（不阻断，但需登记）`);
  for (const w of warnings) console.log(`  · ${w}`);
}

if (infos.length) {
  console.log(`\nℹ 提示 ${infos.length} 项`);
  for (const i of infos) console.log(`  · ${i}`);
}

console.log();
if (errors.length) {
  console.log('结论：校验未通过。');
  process.exit(1);
}
console.log('结论：校验通过。');
