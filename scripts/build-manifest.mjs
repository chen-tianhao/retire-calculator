/**
 * 生成 public/data/manifest.json：npm run data:manifest
 *
 * 作用：
 *   1. 为每个数据文件生成 sha256，供 /api/policy-version 与前端自检比对
 *   2. 固化 policy_version / effective_from，使分享链接可复算
 *   3. 汇总数据完整度，让"哪些城市还不能算"成为可观测的元数据，而不是埋在代码里
 *
 * 注意：manifest.json 本身不参与哈希，避免自引用。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(__dirname, '../public/data');

const FILES = ['cities.json', 'policy.json', 'official.json'];

const raw = Object.fromEntries(FILES.map((f) => [f, readFileSync(resolve(DATA, f))]));
const json = Object.fromEntries(FILES.map((f) => [f, JSON.parse(raw[f].toString('utf8'))]));

const versions = new Set(FILES.map((f) => json[f].policy_version));
if (versions.size !== 1) {
  console.error(`✗ policy_version 不一致：${FILES.map((f) => `${f}=${json[f].policy_version}`).join(', ')}`);
  process.exit(1);
}
const policyVersion = [...versions][0];

const official = json['official.json'];
const cities = json['cities.json'];

const flatCities = (cities.provinces ?? []).flatMap((p) => p.cities ?? []);

// 计发基数覆盖情况
const baseCoverage = {};
for (const prov of Object.keys(official.pension_base ?? {})) {
  if (prov === 'basis' || prov === 'caliber_note') continue;
  const years = official.pension_base[prov]?.years ?? {};
  baseCoverage[prov] = Object.fromEntries(
    Object.entries(years).map(([y, e]) => [y, { value: e.value, status: e.status, confidence: e.confidence }]),
  );
}

const residentDone = Object.entries(official.resident_base?.cities ?? {})
  .filter(([, c]) => Object.keys(c.years ?? {}).length > 0).length;
const incrementDone = Object.entries(official.resident_increment?.cities ?? {})
  .filter(([, c]) => c.status !== 'pending').length;

// ---- 派生默认值：社平增长率 ----
// 方法：每个省取"最近一次非沿用的同比增速"，再对省取等权平均。
// 排除两种失真样本：
//   a) 值与前一年相同的 provisional 条码（如江苏 2026 沿用 8917，是"未公布"而非"零增长"）
//   b) pending 条目
function latestRealGrowth(prov) {
  const entries = Object.entries(official.pension_base?.[prov]?.years ?? {})
    .filter(([, e]) => e.status !== 'pending' && typeof e.value === 'number')
    .sort(([a], [b]) => a.localeCompare(b));
  for (let i = entries.length - 1; i >= 1; i--) {
    const [y0, e0] = entries[i - 1];
    const [y1, e1] = entries[i];
    const isCarryForward = e1.status === 'provisional' && e1.value === e0.value;
    if (isCarryForward) continue;
    return { prov, from: y0, to: y1, growth: e1.value / e0.value - 1, viaStatus: e1.status };
  }
  return null;
}

// 全国口径：所有省份参与等权平均（各省取最近一次非沿用同比）
const ALL_PROVS = (cities.provinces ?? []).map((p) => p.code);
const growthByProvince = ALL_PROVS.map(latestRealGrowth).filter(Boolean);
const growthMean = growthByProvince.length
  ? growthByProvince.reduce((a, b) => a + b.growth, 0) / growthByProvince.length
  : null;

// ---- 派生默认值：记账利率 ----
// 方法：取最近 3 个年度（按年份连续），低置信度年份参与但必须标记。
// 若排除低置信度年份，均值会被历史上的高利率年份拉高，严重高估未来收益。
const crEntries = Object.entries(official.credit_rate?.years ?? {})
  .filter(([, e]) => typeof e.rate === 'number')
  .sort(([a], [b]) => a.localeCompare(b));
const crRecent = crEntries.slice(-3).map(([y, e]) => ({
  year: y,
  rate: e.rate,
  confidence: e.confidence,
}));
const crMean = crRecent.length ? crRecent.reduce((a, b) => a + b.rate, 0) / crRecent.length : null;
const crLowConfidenceYears = crRecent.filter((r) => r.confidence === 'low').map((r) => r.year);

const manifest = {
  schema_version: '1.0',
  policy_version: policyVersion,
  generated_at: new Date().toISOString(),
  effective_from: '2026-01-01',

  files: Object.fromEntries(
    FILES.map((f) => [
      f,
      {
        sha256: createHash('sha256').update(raw[f]).digest('hex'),
        bytes: raw[f].length,
      },
    ]),
  ),

  quality: {
    cities_total: flatCities.length,
    pension_base: baseCoverage,
    resident_base_done: residentDone,
    resident_increment_done: incrementDone,
    pending_cities: flatCities
      .filter((c) => Object.keys(official.resident_base?.cities?.[c.code]?.years ?? {}).length === 0)
      .map((c) => c.code),
  },

  derived_defaults: {
    note: 'D 层默认值由已确认数据实时计算，不硬编码。计算公式与样本须随 manifest 一起发布，便于复核。',
    pension_base_growth: {
      method: '每省取最近一次非沿用的同比增速，再对省等权平均；排除沿用预发值的零增长样本',
      samples: growthByProvince.map((g) => ({
        prov: g.prov,
        period: `${g.from}→${g.to}`,
        growth: Number(g.growth.toFixed(5)),
        via_status: g.viaStatus,
      })),
      mean: growthMean == null ? null : Number(growthMean.toFixed(5)),
      fallback: 0.015,
      caveat:
        '近年计发基数增速被"计发基数与全口径社平并轨"进程压低至 1%–1.5%，属过渡期现象，不等价于长期工资增长。结果页须提示用户可上调，并提供乐观情景。',
    },
    credit_rate: {
      method: '取最近 3 个自然年度的算术平均，低置信度年份参与但标记',
      samples: crRecent,
      mean: crMean == null ? null : Number(crMean.toFixed(5)),
      fallback: 0.025,
      low_confidence_years: crLowConfidenceYears,
      caveat:
        '记账利率已从 2022 年 6.12% 降至 2024 年 2.62%，下行趋势明显，三年均值会滞后于当年水平。结果页须并列展示当年值与均值。',
    },
  },

  sources: (json['policy.json'].sources ?? []).map((s) => ({
    name: s.name,
    url: s.url,
    published_at: s.published_at,
  })),
};

const out = resolve(DATA, 'manifest.json');
writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log(`✓ 已生成 ${out}`);
console.log(`  policy_version : ${manifest.policy_version}`);
console.log(`  城市覆盖       : ${flatCities.length} 市（居保已录 ${residentDone}，增发已录 ${incrementDone}）`);
console.log(`  计发基数增速    : ${growthMean == null ? '不适用' : (growthMean * 100).toFixed(2) + '%'}（${growthByProvince.length} 省等权）`);
for (const g of growthByProvince) {
  console.log(`      ${g.prov} ${g.from}→${g.to}: ${(g.growth * 100).toFixed(2)}% (${g.viaStatus})`);
}
console.log(`  记账利率均值    : ${crMean == null ? '不适用' : (crMean * 100).toFixed(2) + '%'}（样本 ${crRecent.map((r) => r.year).join('、')}）`);
for (const f of FILES) console.log(`  ${f.padEnd(14)}: ${manifest.files[f].sha256.slice(0, 16)}…`);
