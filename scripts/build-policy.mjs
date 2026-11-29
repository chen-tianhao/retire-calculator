/**
 * 生成 public/data/policy.json（B 层：政策查表数据）
 *
 * 设计原则：引擎只做查表，不做政策推导。本脚本负责把官方规则"编译"成可查表的数据，
 * 并在生成时用官方对照表的锚点做断言，确保与《国务院关于渐进式延迟法定退休年龄的办法》
 * 附件 1—3 逐行等价。
 *
 * 运行：npm run data:policy
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, '../public/data/policy.json');

const POLICY_VERSION = '2026.11.2';

/** 出生年月 → 月序号（1 基） */
const ym = (y, m) => y * 12 + m;

/**
 * 官方对照表的三条延退规则
 * 起点 = 2025 年 1 月 1 日时，该类别人群中"最早一批达到原法定退休年龄"的出生年月
 */
const CATEGORIES = {
  male: {
    label: '男职工',
    originalMonths: 720,      // 60 岁
    startYm: ym(1965, 1),     // 1965-01 出生者 2025-01 满 60 岁
    step: 4,                  // 每 4 个月出生队列延迟 1 个月
    capMonths: 756,           // 63 岁
  },
  femaleMgmt: {
    label: '女管理技术岗（原 55）',
    originalMonths: 660,      // 55 岁
    startYm: ym(1970, 1),
    step: 4,
    capMonths: 696,           // 58 岁
  },
  femaleWorker: {
    label: '女工人岗（原 50）',
    originalMonths: 600,      // 50 岁
    startYm: ym(1975, 1),
    step: 2,
    capMonths: 660,           // 55 岁
  },
};

/** 官方对照表锚点（来源：全国人大常委会公报 2024 年第五号 附件 1—3） */
const ANCHORS = [
  { cat: 'male', birth: '1965-01', expectMonths: 721, desc: '60 岁 1 个月，2025 年 2 月退休' },
  { cat: 'male', birth: '1965-05', expectMonths: 722, desc: '60 岁 2 个月' },
  { cat: 'male', birth: '1976-02', expectMonths: 754, desc: '62 岁 10 个月' },
  { cat: 'male', birth: '1976-09', expectMonths: 756, desc: '63 岁，此后封顶' },
  { cat: 'femaleMgmt', birth: '1970-01', expectMonths: 661, desc: '55 岁 1 个月' },
  { cat: 'femaleMgmt', birth: '1981-01', expectMonths: 694, desc: '57 岁 10 个月' },
  { cat: 'femaleMgmt', birth: '1982-01', expectMonths: 696, desc: '58 岁，此后封顶' },
  { cat: 'femaleWorker', birth: '1975-01', expectMonths: 601, desc: '50 岁 1 个月' },
  { cat: 'femaleWorker', birth: '1985-01', expectMonths: 660, desc: '55 岁，此后封顶' },
];

const parseYm = (s) => {
  const [y, m] = s.split('-').map(Number);
  return ym(y, m);
};

const fmtYm = (v) => `${Math.floor((v - 1) / 12)}-${String(((v - 1) % 12) + 1).padStart(2, '0')}`;

/** 查表规则：出生月序落在第几个 step 队列，就延迟几个月 */
function retirementMonths(cat, birthYm) {
  const c = CATEGORIES[cat];
  if (birthYm < c.startYm) return c.originalMonths;
  const groups = Math.floor((birthYm - c.startYm) / c.step) + 1;
  return c.originalMonths + Math.min(c.capMonths - c.originalMonths, groups);
}

// ---- 锚点断言：与官方对照表不等价就拒绝生成 ----
for (const a of ANCHORS) {
  const got = retirementMonths(a.cat, parseYm(a.birth));
  if (got !== a.expectMonths) {
    console.error(`✗ 锚点校验失败 ${a.cat} ${a.birth}: 期望 ${a.expectMonths} 个月，实际 ${got} 个月（${a.desc}）`);
    process.exit(1);
  }
}
console.log(`✓ 锚点校验通过：${ANCHORS.length} 项全部与官方对照表一致`);

// ---- 生成出生年月 → 退休年龄（月）对照表 ----
const TABLE_START = ym(1965, 1);
const TABLE_END = ym(2010, 11); // 覆盖至 2034 年前后仍处于劳动年龄段的人群
const retirementAgeTable = [];
for (let b = TABLE_START; b <= TABLE_END; b++) {
  retirementAgeTable.push({
    birth: fmtYm(b),
    male: retirementMonths('male', b),
    femaleMgmt: retirementMonths('femaleMgmt', b),
    femaleWorker: retirementMonths('femaleWorker', b),
  });
}

// ---- 个人账户养老金计发月数表（国发〔2005〕38 号 附表）----
const PAYOUT_MONTHS = {
  40: 233, 41: 230, 42: 226, 43: 223, 44: 220, 45: 216, 46: 212, 47: 208, 48: 204, 49: 199,
  50: 195, 51: 190, 52: 185, 53: 180, 54: 175, 55: 170, 56: 164, 57: 158, 58: 152, 59: 145,
  60: 139, 61: 132, 62: 125, 63: 117, 64: 109, 65: 101, 66: 93, 67: 84, 68: 75, 69: 65, 70: 56,
};

// ---- 最低缴费年限（第二条规定：2030 年起每年提高 6 个月，2039 年达 20 年）----
const minContribYears = [];
for (let y = 2025; y <= 2060; y++) {
  let years;
  if (y <= 2029) years = 15;
  else if (y >= 2039) years = 20;
  else years = 15 + (y - 2029) * 0.5;
  minContribYears.push({ year: y, years, months: Math.round(years * 12) });
}

const policy = {
  schema_version: '1.0',
  policy_version: POLICY_VERSION,
  generated_at: new Date().toISOString().slice(0, 10),
  generator: 'scripts/build-policy.mjs',

  retirement: {
    rule_note:
      '按《国务院关于渐进式延迟法定退休年龄的办法》第一条规定：男职工与原 55 周岁女职工每 4 个月延迟 1 个月，原 50 周岁女职工每 2 个月延迟 1 个月。本表由该规则编译生成，并在生成时以 9 个官方对照表锚点断言校验，与全国人大常委会公报 2024 年第五号附件 1—3 等价。',
    effective_from: '2025-01-01',
    original_age_months: {
      male: CATEGORIES.male.originalMonths,
      femaleMgmt: CATEGORIES.femaleMgmt.originalMonths,
      femaleWorker: CATEGORIES.femaleWorker.originalMonths,
    },
    cap_age_months: {
      male: CATEGORIES.male.capMonths,
      femaleMgmt: CATEGORIES.femaleMgmt.capMonths,
      femaleWorker: CATEGORIES.femaleWorker.capMonths,
    },
    table_range: { from: fmtYm(TABLE_START), to: fmtYm(TABLE_END) },
    table: retirementAgeTable,
    flexibility: {
      early_max_months: 36,
      late_max_months: 36,
      early_floor_age_months: {
        male: 720,
        femaleMgmt: 660,
        femaleWorker: 600,
      },
      note:
        '弹性提前最长 3 年且不得低于原法定退休年龄（男 60、女 55、女 50）；弹性延后最长 3 年，需与单位协商一致。办理弹性提前须同时满足最低缴费年限要求。',
    },
  },

  payout_months: {
    effective_from: '2006-01-01',
    age_months_from: 480,
    age_months_to: 840,
    table: PAYOUT_MONTHS,
    interpolation: 'linear',
    clamp_below_40: 233,
    clamp_above_70: 56,
    note:
      '国家统一表（国发〔2005〕38 号 附表）。非整岁按相邻两档线性插值，结果保留 1 位小数；不满 40 周岁按 40 周岁标准，超过 70 周岁按 70 周岁标准（《江苏省企业职工基本养老保险实施办法》第二十三条同此口径）。实战校验：60.33 岁 → 139 −(139−132)×0.33 = 136.7，与经办核定表一致。注：中国政府网 2015 年转发件 47 岁一档印为 207，国发〔2005〕38 号原文与各省级文件均为 208，本项目取 208；因最低退休年龄为 50 岁，该档不影响计算。',
  },

  resident: {
    payout_months: 139,
    note: '城乡居民养老保险个人账户养老金统一除以 139，不随退休年龄变化。',
  },

  min_contrib_years: {
    rule_note:
      '第二条规定：从 2030 年 1 月 1 日起，用 10 年时间将最低缴费年限由 15 年逐步提高至 20 年，每年提高 6 个月。2025—2029 年退休仍为 15 年。',
    table: minContribYears,
  },

  target_user: {
    birth_ym_min: '1980-01',
    first_insured_ym_min: '1996-01',
    reason:
      '两条同时满足即可确认不存在视同缴费年限，过渡性养老金为 0。1980-01 出生者在 1996-01-01 时未满 16 周岁，不可能合法参保，故与「1996 年后首次参保」互为冗余校验。',
  },

  sources: [
    {
      name: '《全国人民代表大会常务委员会关于实施渐进式延迟法定退休年龄的决定》及《国务院关于渐进式延迟法定退休年龄的办法》',
      url: 'https://www.gov.cn/yaowen/liebiao/202409/content_6974294.htm',
      published_at: '2024-09-13',
      used_for: '退休年龄规则、最低缴费年限、弹性退休',
    },
    {
      name: '全国人大常委会公报 2024 年第五号 附件 1—3（延迟法定退休年龄对照表）',
      url: 'https://www.gov.cn/zhengce/202409/content_6974483.htm',
      published_at: '2024-09-13',
      used_for: '锚点校验',
    },
    {
      name: '《国务院关于机关事业单位工作人员养老保险制度改革的决定》附件：个人账户养老金计发月数表（国发〔2005〕38 号 附表）',
      url: 'https://www.gov.cn/zhengce/content/2015-01/14/content_9394.htm',
      published_at: '2015-01-14',
      used_for: '计发月数表',
    },
    {
      name: '《江苏省企业职工基本养老保险实施办法》（苏人社规〔2024〕1 号）',
      url: 'https://jshrss.jiangsu.gov.cn/attach/0/1415eee29aa14edb9e19586bb5fbc45c.pdf',
      published_at: '2024',
      used_for: '计发基数定义与适用年度、计发月数边界口径',
    },
  ],
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(policy, null, 2) + '\n', 'utf8');

console.log(`✓ 已生成 ${OUT}`);
console.log(`  退休年龄对照表：${retirementAgeTable.length} 条（${fmtYm(TABLE_START)} ~ ${fmtYm(TABLE_END)}）`);
console.log(`  计发月数表：${Object.keys(PAYOUT_MONTHS).length} 档（40 ~ 70 岁）`);
console.log(`  最低缴费年限：${minContribYears.length} 条（2025 ~ 2060）`);
