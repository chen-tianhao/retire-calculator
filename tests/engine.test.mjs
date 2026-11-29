/**
 * 引擎验收测试
 *
 * 对应设计文档 10.4「必写单元测试」的 20 项，逐条覆盖。
 * 用 Node 内置测试运行器，跑在编译产物 dist/ 上 —— 测的就是最终会发布的代码。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  aggregate,
  basicPension,
  decideRoute,
  estimate,
  lookupMinContribMonths,
  lookupPayoutMonths,
  meanBaseGrowth,
  meanCreditRate,
  resolvePensionBase,
  sensitivity,
  scenarios,
} from '../dist-node/engine/index.js';
import { encodeShare, decodeShare } from '../dist-node/utils/shareUrl.js';
import { dataset, makeInput, withResidentData, close } from './fixtures.mjs';

const ok = (r) => {
  if (!r.ok) throw new Error(`估算失败：${r.blocking.map((b) => b.code).join(', ')}`);
  return r;
};

// ---------------------------------------------------------------------------
// 1. 公式
// ---------------------------------------------------------------------------
test('01 基础养老金：15 年整、指数 0.6、基数 8000 → 960', () => {
  assert.equal(basicPension(8000, 0.6, 180), 960);
});

test('02 工龄不足 1 年按比例折算（月为单位，不四舍五入成年）', () => {
  // 187 个月 = 15.5833 年
  const v = basicPension(8000, 1.0, 187);
  assert.ok(close(v, 8000 * 1 * (187 / 12) * 0.01, 1e-9));
  assert.ok(close(v, 1246.6667, 1e-3));
});

// ---------------------------------------------------------------------------
// 2–3. 路线判定边界
// ---------------------------------------------------------------------------
test('03 职工月数恰好等于最低年限 → 走职工线，不进延缴', () => {
  // 1985-03 男 → 2048-03 退休，最低年限 240 个月
  const d = decideRoute(240, 0, 240, false);
  assert.equal(d.route, 'employee');
  assert.equal(d.extendMonths, 0);
});

test('04 职工月数差 1 个月、不延缴 → 走居保线', () => {
  const d = decideRoute(239, 0, 240, false);
  assert.equal(d.route, 'resident');
  assert.equal(d.gapMonths, 1);
});

test('05 差 1 个月且选择延缴 → 延缴 1 个月', () => {
  const d = decideRoute(239, 0, 240, true);
  assert.equal(d.route, 'employeeExtended');
  assert.equal(d.extendMonths, 1);
});

test('06 职工侧为 0 时不得走延缴分支', () => {
  const d = decideRoute(0, 120, 240, true);
  assert.equal(d.route, 'resident');
});

// ---------------------------------------------------------------------------
// 7–8. 险种归属（最容易出错的一步）
// ---------------------------------------------------------------------------
test('07 灵活就业交居保 → 计入居保侧，不进职工年限', () => {
  const r = aggregate([
    { type: 'resident', months: 60, balance: 5000 },
    { type: 'resident', months: 24, balance: 2000 },
  ]);
  assert.equal(r.employee.months, 0);
  assert.equal(r.resident.months, 84);
  assert.equal(r.resident.balance, 7000);
});

test('08 灵活就业交职工保 → 与企业职工合并，指数按月加权', () => {
  const r = aggregate([
    { type: 'enterprise', months: 120, balance: 80000, avgIndex: 1.0 },
    { type: 'flexEmployee', months: 60, balance: 30000, avgIndex: 0.6 },
  ]);
  assert.equal(r.employee.months, 180);
  assert.equal(r.employee.balance, 110000);
  // (1.0×120 + 0.6×60) / 180 = 156/180 = 0.8667
  assert.ok(close(r.employee.avgIndex, 0.8666667, 1e-6));
});

test('09 险种未知 → 不默认归类，产生告警', () => {
  const r = aggregate([{ type: 'unknown', months: 30, balance: 0 }]);
  assert.equal(r.employee.months, 0);
  assert.equal(r.resident.months, 0);
  assert.equal(r.unknownMonths, 30);
  assert.ok(r.warnings.some((w) => w.code === 'UNKNOWN_SEGMENT_TYPE'));
});

// ---------------------------------------------------------------------------
// 10–11. 两条线的转移不对称
// ---------------------------------------------------------------------------
test('10 职工线：居保只转钱、不转年限', () => {
  const ds = withResidentData();
  const r = ok(
    estimate(
      makeInput({
        segments: [
          { type: 'enterprise', months: 300, balance: 150000, avgIndex: 0.9, balanceAsOfYm: '2026-10' },
          { type: 'resident', months: 60, balance: 4200 },
        ],
      }),
      ds,
    ),
  );
  assert.equal(r.route.route, 'employee');
  // 历史 300 个月 + 未来按计划缴费；居保 60 个月不并入
  assert.equal(r.employee.historicalMonths, 300);
  assert.equal(r.employee.months, 300 + r.employee.futureMonths);
  assert.ok(r.employee.futureMonths > 0);
  assert.equal(r.employee.residentTransferred.balance, 4200);
  assert.equal(r.employee.residentTransferred.monthsIncluded, false);
});

test('11 居保线：职工既转钱、又转年限', () => {
  const ds = withResidentData();
  const r = ok(
    estimate(
      makeInput({
        birthYm: '1988-06',
        category: 'femaleWorker',
        segments: [
          { type: 'enterprise', months: 100, balance: 40000, avgIndex: 0.7, balanceAsOfYm: '2026-10' },
          { type: 'resident', months: 80, balance: 3000 },
        ],
        // 现在停缴，否则继续缴到 2043 年会自然满足 240 个月
        future: { continuePaying: 'stopNow', tier: 0.7, extendIfShort: false },
      }),
      ds,
    ),
  );
  assert.equal(r.route.route, 'resident');
  assert.equal(r.resident.months, 180); // 100 + 80 并入
  assert.equal(r.resident.employeeTransferred.monthsIncluded, true);
  assert.equal(r.resident.employeeTransferred.balance, 40000);
});

// ---------------------------------------------------------------------------
// 12–13. 弹性退休
// ---------------------------------------------------------------------------
test('12 弹性提前 3 年：计发月数↑、账户滚存↓、基数↓ 三项同向', () => {
  const statutory = ok(estimate(makeInput({ retirePreference: 'statutory' }), dataset));
  const early = ok(estimate(makeInput({ retirePreference: 'early', flexMonths: 36 }), dataset));

  assert.equal(statutory.retirement.ageMonths - early.retirement.ageMonths, 36);
  // 计发月数上升
  assert.ok(early.employee.payoutMonths > statutory.employee.payoutMonths);
  // 账户滚存下降
  assert.ok(early.employee.accountAtRetire < statutory.employee.accountAtRetire);
  // 计发基数下降（正增长假设下）
  assert.ok(early.provenance.pensionBase.value < statutory.provenance.pensionBase.value);
});

test('13 弹性提前不得低于原法定退休年龄', () => {
  // 女工人岗 1988-06：法定 55 岁（660 个月），提前 36 个月 → 52 岁，高于原 50 岁，允许
  const r1 = ok(estimate(makeInput({ birthYm: '1988-06', category: 'femaleWorker', retirePreference: 'early', flexMonths: 36, segments: [{ type: 'enterprise', months: 300, balance: 150000, avgIndex: 0.9, balanceAsOfYm: '2026-10' }] }), dataset));
  assert.equal(r1.retirement.ageMonths, 624); // 52 岁

  // 同一个人若把弹性月数当 60 传进来，应被夹到 36
  const r2 = ok(estimate(makeInput({ birthYm: '1988-06', category: 'femaleWorker', retirePreference: 'early', flexMonths: 60, segments: [{ type: 'enterprise', months: 300, balance: 150000, avgIndex: 0.9, balanceAsOfYm: '2026-10' }] }), dataset));
  assert.equal(r2.retirement.ageMonths, 624);
});

// ---------------------------------------------------------------------------
// 14–16. 数值健壮性
// ---------------------------------------------------------------------------
test('14 记账利率 0% → 账户不增值，无 NaN / Infinity', () => {
  const r = ok(estimate(makeInput({ assumptions: { creditRate: 0 } }), dataset));
  assert.ok(Number.isFinite(r.employee.accountAtRetire));
  assert.ok(r.employee.accountAtRetire > 0);
  // 全部利息项应为 0
  const interest = r.accountSchedule.reduce((a, s) => a + s.interest, 0);
  assert.equal(interest, 0);
});

test('15 职工月数为 0、仅有居保 → 不崩溃，走居保线', () => {
  const ds = withResidentData();
  const r = ok(
    estimate(
      makeInput({
        birthYm: '1988-06',
        category: 'femaleWorker',
        firstInsuredYm: null,
        noEmployeeRecord: true,
        segments: [{ type: 'resident', months: 120, balance: 6000 }],
      }),
      ds,
    ),
  );
  assert.equal(r.route.route, 'resident');
  assert.ok(r.resident.money.low > 0);
  assert.ok(r.resident.money.high > r.resident.money.low);
});

test('16 两侧月数同时为 0 → 阻断', () => {
  const r = estimate(makeInput({ segments: [] }), dataset);
  assert.equal(r.ok, false);
  assert.ok(r.blocking.some((b) => b.code === 'NO_MONTHS'));
});

// ---------------------------------------------------------------------------
// 17–18. 政策表边界
// ---------------------------------------------------------------------------
test('17 最低缴费年限跨 2030 边界：2029=15 年、2030=15.5 年、2039=20 年', () => {
  assert.equal(lookupMinContribMonths(dataset.policy, 2029).months, 180);
  assert.equal(lookupMinContribMonths(dataset.policy, 2030).months, 186);
  assert.equal(lookupMinContribMonths(dataset.policy, 2035).months, 216);
  assert.equal(lookupMinContribMonths(dataset.policy, 2039).months, 240);
});

test('18 非整岁计发月数插值：60.33 岁 → 136.7', () => {
  const r = lookupPayoutMonths(dataset.policy, 724); // 724/12 = 60.333
  assert.equal(r.interpolated, true);
  assert.equal(r.months, 136.7);
  // 整岁不插值
  assert.equal(lookupPayoutMonths(dataset.policy, 720).months, 139);
  // 边界钳制
  assert.equal(lookupPayoutMonths(dataset.policy, 400).months, 233);
  assert.equal(lookupPayoutMonths(dataset.policy, 900).months, 56);
});

// ---------------------------------------------------------------------------
// 19–20. 「新人」限定（范围级约束，必须拦截）
// ---------------------------------------------------------------------------
test('19 出生 1979-12 被拦截', () => {
  const r = estimate(makeInput({ birthYm: '1979-12', firstInsuredYm: '2000-01' }), dataset);
  assert.equal(r.ok, false);
  assert.ok(r.blocking.some((b) => b.code === 'BIRTH_YM_TOO_EARLY'));
});

test('20 首次参保 1995-06 被拦截（可能存在视同缴费年限）', () => {
  const r = estimate(makeInput({ firstInsuredYm: '1995-06' }), dataset);
  assert.equal(r.ok, false);
  assert.ok(r.blocking.some((b) => b.code === 'NOT_NEW_PERSON'));
});

// ---------------------------------------------------------------------------
// 21–23. 数据可靠性三态
// ---------------------------------------------------------------------------
test('21 计发基数当年未公布 → 沿用上年值并标记 provisional', () => {
  // 浙江仅有 2024/2025 数据；2026 应沿用 2025 的 8433
  const b = resolvePensionBase(dataset, '330100', 2026, 0.014);
  assert.equal(b.value, 8433);
  assert.equal(b.status, 'provisional');
  assert.equal(b.sourceYear, 2025);
});

test('22 计发基数缺口超过一年 → 按增长率推算并标记 projected', () => {
  const b = resolvePensionBase(dataset, '330100', 2030, 0.02);
  assert.equal(b.status, 'projected');
  assert.equal(b.projectedYears, 5);
  assert.ok(close(b.value, 8433 * Math.pow(1.02, 5), 0.01));
});

test('23 江苏 2026 沿用 2025 值，原样返回 provisional 而不二次推算', () => {
  const b = resolvePensionBase(dataset, '320100', 2026, 0.014);
  assert.equal(b.value, 8917);
  assert.equal(b.status, 'provisional');
  assert.equal(b.projectedYears, 0);
});

test('24 市级覆盖 city_override 优先于省级值', () => {
  const ds = structuredClone(dataset);
  ds.official.pension_base.JS.city_override = {
    '320100': { '2048': { value: 20000, status: 'published', confidence: 'high' } },
  };
  const b = resolvePensionBase(ds, '320100', 2048, 0.014);
  assert.equal(b.value, 20000);
  assert.equal(b.status, 'published');
  // 同省其他城市不受影响
  const other = resolvePensionBase(ds, '320500', 2048, 0.014);
  assert.notEqual(other.value, 20000);
});

test('25 居保数据缺失 → 阻断居保路线，给出可执行提示', () => {
  // 构造"该市居保数据为空"的场景，而不是依赖真实数据当前是否录满
  const ds = structuredClone(dataset);
  for (const city of Object.values(ds.official.resident_base.cities)) city.years = {};

  const r = estimate(
    makeInput({
      birthYm: '1988-06',
      category: 'femaleWorker',
      firstInsuredYm: null,
      noEmployeeRecord: true,
      segments: [{ type: 'resident', months: 120, balance: 6000 }],
    }),
    ds,
  );
  assert.equal(r.ok, false);
  assert.ok(r.blocking.some((b) => b.code === 'RESIDENT_DATA_PENDING'));
  assert.match(r.blocking[0].message, /12333/);
});

test('25b 真实数据下居保路线可算，且区间下界不高于上界', () => {
  const r = estimate(
    makeInput({
      birthYm: '1988-06',
      category: 'femaleWorker',
      firstInsuredYm: null,
      noEmployeeRecord: true,
      segments: [{ type: 'resident', months: 120, balance: 6000 }],
    }),
    dataset,
  );
  assert.equal(r.ok, true);
  assert.equal(r.route.route, 'resident');
  assert.ok(r.resident.money.low > 0);
  assert.ok(r.resident.money.high >= r.resident.money.low);
});

// ---------------------------------------------------------------------------
// 26–27. 分享链接
// ---------------------------------------------------------------------------
test('26 URL 参数往返后输入完全一致', () => {
  const input = makeInput({ retirePreference: 'early', flexMonths: 12 });
  const qs = encodeShare(input, dataset.policy.policyVersion);
  const back = decodeShare(`?${qs}`, dataset.policy.policyVersion);
  assert.equal(back.ok, true);
  assert.deepEqual(back.input, input);
  assert.equal(back.stale, false);
});

test('27 分享链接跨版本 → 标记 stale 而非静默算错', () => {
  const input = makeInput();
  const qs = encodeShare(input, '2025.10.1');
  const back = decodeShare(`?${qs}`, dataset.policy.policyVersion);
  assert.equal(back.ok, true);
  assert.equal(back.stale, true);
  assert.equal(back.policyVersion, '2025.10.1');
});

test('28 缺参数 / 乱码 → 明确失败而非抛错', () => {
  assert.equal(decodeShare('', '2026.11.1').reason, 'missing');
  assert.equal(decodeShare('?p=%%%not-base64%%%', '2026.11.1').reason, 'malformed');
});

// ---------------------------------------------------------------------------
// 29–30. 派生默认值
// ---------------------------------------------------------------------------
test('29 社平增速均值 = 三省非沿用样本等权平均（1.38%）', () => {
  const mean = meanBaseGrowth(dataset.official, ['JS', 'ZJ', 'SH']);
  assert.ok(mean != null);
  assert.ok(close(mean, 0.01378, 0.0002), `实际 ${mean}`);
});

test('30 记账利率均值含低置信度年份（2.70%，非 4.24%）', () => {
  const { mean, samples } = meanCreditRate(dataset.official, 3);
  assert.equal(samples.length, 3);
  assert.ok(close(mean, 0.02697, 0.0002), `实际 ${mean}`);
  // 必须包含 2025 的低置信度值，否则会高估到 4.24%
  assert.ok(samples.some((s) => s.year === 2025 && s.confidence === 'low'));
});

// ---------------------------------------------------------------------------
// 31–33. 延缴、情景、敏感性
// ---------------------------------------------------------------------------
test('31 延缴：从法定退休时点起顺延，不是从当前年月起算', () => {
  // 1988-06 女工人岗 → 法定 2043-06 退休（55 岁），届时最低年限 240 个月
  // 职工侧仅 200 个月，差 40 个月 → 延缴后应于 2046-10 退休
  const base = {
    birthYm: '1988-06',
    category: 'femaleWorker',
    segments: [{ type: 'enterprise', months: 200, balance: 40000, avgIndex: 0.8, balanceAsOfYm: '2026-10' }],
  };

  // 现在停缴：到 2043-06 只有 200 个月，差 40 个月
  const noExtend = ok(
    estimate(makeInput({ ...base, future: { continuePaying: 'stopNow', tier: 0.8, extendIfShort: false } }), withResidentData()),
  );
  assert.equal(noExtend.route.route, 'resident');

  const extend = ok(
    estimate(
      makeInput({ ...base, future: { continuePaying: 'stopNow', tier: 0.8, extendIfShort: true } }),
      withResidentData(),
    ),
  );
  assert.equal(extend.route.route, 'employeeExtended');
  assert.equal(extend.route.extendMonths, 40);
  assert.equal(extend.retirement.retireYm, '2046-10');
  assert.equal(extend.retirement.ageMonths, 660 + 40);
  // 缴费月数达到最低年限
  assert.equal(extend.employee.months, 240);
  assert.ok(extend.employee.money.total > 0);
});

test('32 三情景：乐观 > 中性 > 保守，且中性即基准', () => {
  const rows = scenarios(makeInput(), dataset);
  const [c, n, o] = [rows[0].total, rows[1].total, rows[2].total];
  assert.ok(c != null && n != null && o != null);
  assert.ok(o > n && n > c);
  assert.equal(rows[1].relativeToNeutral, 0);
  assert.ok(rows[0].relativeToNeutral < 0);
  assert.ok(rows[2].relativeToNeutral > 0);
});

test('33 敏感性：按影响降序，长周期下增长率影响大于基数本身', () => {
  const rep = sensitivity(makeInput(), dataset, 3);
  assert.ok(rep.baseline != null);
  assert.ok(rep.items.length > 0 && rep.items.length <= 3);
  for (let i = 1; i < rep.items.length; i++) {
    assert.ok(rep.items[i - 1].magnitude >= rep.items[i].magnitude, '未按影响降序排列');
  }

  // 距退休约 22 年，1 个百分点的增速差异在复利下远大于基数 ±1%。
  // 这修正了设计文档 7.4 示例中"计发基数影响最大"的想当然排序。
  const wide = sensitivity(makeInput(), dataset, 6);
  const byKey = Object.fromEntries(wide.items.map((i) => [i.key, i.magnitude]));
  assert.ok(byKey.baseGrowth > byKey.pensionBase, '长周期下增速影响应大于基数 ±1%');
  assert.ok(byKey.pensionBase > 0);
});

// ---------------------------------------------------------------------------
// 34. 结果自洽性
// ---------------------------------------------------------------------------
test('34 职工路线合计 = 基础 + 个人账户，且各项均为有限正数', () => {
  const r = ok(estimate(makeInput(), dataset));
  const m = r.employee.money;
  assert.ok(close(m.total, m.basic + m.personal, 1e-6));
  for (const v of [m.basic, m.personal, m.total, r.employee.accountAtRetire]) {
    assert.ok(Number.isFinite(v) && v > 0, `出现非有限或非正值：${v}`);
  }
  assert.equal(r.precision, 'high');
});

test('35 混合参保走职工线 → 精度降为中等', () => {
  const r = ok(
    estimate(
      makeInput({
        segments: [
          { type: 'enterprise', months: 300, balance: 150000, avgIndex: 0.9, balanceAsOfYm: '2026-10' },
          { type: 'resident', months: 36, balance: 3000 },
        ],
      }),
      withResidentData(),
    ),
  );
  assert.equal(r.precision, 'medium');
});

test('36 估算结果可复现：同一输入两次调用完全一致', () => {
  const a = ok(estimate(makeInput(), dataset));
  const b = ok(estimate(makeInput(), dataset));
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// 37. 真实核定表校准（外部数据反证，非自证）
// ---------------------------------------------------------------------------
test('37 用江苏 2026 年真实核定表校准基础养老金与个人账户养老金', () => {
  // 案例：1966-02 出生，2026-06 退休，累计 41 年 3 个月（495 个月），
  // 平均缴费指数 1.2928，计发基数 8917，账户余额 278752.85，60.33 岁 → 计发月数 136.7
  // 核定结果：基础养老金 4216.76，个人账户养老金 2039.16
  const basic = basicPension(8917, 1.2928, 495);
  assert.ok(close(basic, 4216.76, 0.05), `基础养老金 ${basic.toFixed(2)}，核定表 4216.76`);

  const payout = lookupPayoutMonths(dataset.policy, 724); // 60.33 岁
  assert.equal(payout.months, 136.7);
  const personal = 278752.85 / payout.months;
  assert.ok(close(personal, 2039.16, 0.05), `个人账户养老金 ${personal.toFixed(2)}，核定表 2039.16`);
});

// ---------------------------------------------------------------------------
// 多段参保经历（阶段 5 交互改造引入的模型）
// ---------------------------------------------------------------------------
test('38 多段经历按月加权自动算平均指数，无需用户自己求平均', () => {
  // 用户给出的例子：1.0 / 2.5 / 1.5 / 0.6，各段月数不同
  const r = aggregate([
    { type: 'enterprise', months: 60, avgIndex: 1.0 },
    { type: 'enterprise', months: 36, avgIndex: 2.5 },
    { type: 'flexEmployee', months: 24, avgIndex: 1.5 },
    { type: 'flexEmployee', months: 120, avgIndex: 0.6 },
  ]);
  // (1.0×60 + 2.5×36 + 1.5×24 + 0.6×120) / 240 = 258/240 = 1.075
  // 注：我最初把这个期望值算成 0.9，手算加权平均恰好就是这类容易出错的地方
  assert.equal(r.employee.months, 240);
  assert.ok(close(r.employee.avgIndex, 1.075, 1e-9), `实际 ${r.employee.avgIndex}`);
});

test('39 职工与居保段混排时各自归集，居保不进职工指数', () => {
  const r = aggregate([
    { type: 'enterprise', months: 60, avgIndex: 1.0 },
    { type: 'resident', months: 36 },
    { type: 'enterprise', months: 24, avgIndex: 1.5 },
  ]);
  assert.equal(r.employee.months, 84);
  assert.equal(r.resident.months, 36);
  assert.ok(close(r.employee.avgIndex, (1.0 * 60 + 1.5 * 24) / 84, 1e-9));
});

test('40 参保经历时间重叠 → 阻断，避免年限重复计算', () => {
  const r = estimate(
    makeInput({
      segments: [
        {
          type: 'enterprise', months: 60, balance: 0, avgIndex: 1.0,
          startYm: '2010-01', endYm: '2014-12',
        },
        {
          type: 'enterprise', months: 24, balance: 0, avgIndex: 1.0,
          startYm: '2013-01', endYm: '2014-12',
        },
      ],
    }),
    dataset,
  );
  assert.equal(r.ok, false);
  assert.ok(r.blocking.some((b) => b.code === 'SEGMENT_OVERLAP'));
});

test('41 起止年月算出的月数进入计算，而非只看手填月数', () => {
  // 2010-01 至 2014-12 = 60 个月
  const r = estimate(
    makeInput({
      segments: [
        { type: 'enterprise', months: 60, balance: 100000, avgIndex: 1.0, startYm: '2010-01', endYm: '2014-12' },
        { type: 'enterprise', months: 24, balance: 0, avgIndex: 1.0, startYm: '2015-01', endYm: '2016-12' },
      ],
      future: { continuePaying: 'stopNow', tier: 1.0, extendIfShort: true },
    }),
    dataset,
  );
  assert.equal(r.ok, true);
  // 历史 60+24 = 84 个月，停缴后不足 240 → 延缴
  assert.equal(r.employee.historicalMonths, 84);
  assert.equal(r.route.route, 'employeeExtended');
});

// ---------------------------------------------------------------------------
// 42–43. 缴费基数法定上下限（社平 60%–300%）
// ---------------------------------------------------------------------------
test('42 缴费基数 0.1 或 100 倍 → 阻断（超出法定 0.6–3.0）', () => {
  for (const bad of [0.1, 100]) {
    const r = estimate(
      makeInput({
        segments: [{ type: 'enterprise', months: 120, balance: 50000, avgIndex: bad, startYm: '2015-01', endYm: '2024-12' }],
      }),
      dataset,
    );
    assert.equal(r.ok, false, `${bad} 倍应被拦截`);
    assert.ok(r.blocking.some((b) => b.code === 'INDEX_OUT_OF_RANGE'), `${bad} 倍应报 INDEX_OUT_OF_RANGE`);
  }
});

test('43 缴费基数 0.6 与 3.0 为合法边界，不拦截', () => {
  for (const edge of [0.6, 3.0]) {
    const r = estimate(
      makeInput({
        segments: [{ type: 'enterprise', months: 240, balance: 80000, avgIndex: edge, startYm: '2006-01', endYm: '2025-12' }],
      }),
      dataset,
    );
    assert.equal(r.ok, true, `${edge} 倍应放行`);
    assert.ok(close(r.employee.avgIndex, edge, 1e-9));
  }
});
