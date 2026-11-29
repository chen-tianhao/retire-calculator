/**
 * 计算引擎入口
 *
 * 纯函数：输入 UserInput + Dataset，输出 EstimateResult。
 * 不读文件、不读环境变量、不取系统时间（除非调用方未传 valuationYm）。
 * 前端与 Functions 共用同一份代码，保证结果完全一致。
 */

import { aggregate } from './aggregate.js';
import { basicPension, personalPension, residentPension } from './formula.js';
import { resolveAssumptions } from './growth.js';
import { projectAccount, resolvePensionBase, type BaseInfo } from './project.js';
import { resolveRetirement } from './retirement.js';
import { applyTransfer, decideRoute } from './route.js';
import { lookupMinContribMonths, lookupPayoutMonths, residentPayoutMonths } from './tables.js';
import type {
  AssumptionRecord,
  OfficialData,
  Dataset,
  EstimateOutcome,
  EstimateResult,
  Money,
  RangeMoney,
  UserInput,
  ValidationIssue,
} from './types.js';
import { validateInput } from './validate.js';
import { fromYm, nowYm, toYm, ymYear } from './ym.js';

export * from './types.js';
export { aggregate } from './aggregate.js';
export { basicPension, personalPension, residentPension } from './formula.js';
export { meanBaseGrowth, meanCreditRate, latestRealGrowth, SCENARIO_PRESETS, resolveAssumptions } from './growth.js';
export { projectAccount, resolvePensionBase, baseAtYear } from './project.js';
export { sensitivity } from './sensitivity.js';
export type { SensitivityCase, SensitivityReport } from './sensitivity.js';
export { scenarios } from './scenarios.js';
export type { ScenarioRow } from './scenarios.js';
export { resolveRetirement } from './retirement.js';
export { applyTransfer, decideRoute } from './route.js';
export { lookupMinContribMonths, lookupPayoutMonths, lookupRetirementAge, residentPayoutMonths } from './tables.js';
export { validateInput } from './validate.js';
export { toYm, fromYm, nowYm, ymYear, formatAge } from './ym.js';

export function estimate(input: UserInput, dataset: Dataset, overrides?: EngineOverrides): EstimateOutcome {
  const valYm = input.valuationYm ? toYm(input.valuationYm) : nowYm();
  const baseScale = overrides?.baseScale ?? 1;
  const residentBaseScale = overrides?.residentBaseScale ?? 1;

  // ---- 汇总与校验 ----
  const agg = aggregate(input.segments);
  // 账户总额以顶层为准：分段金额只是汇总的中间结果，用户填的是总额
  if (typeof input.employeeBalance === 'number') agg.employee.balance = input.employeeBalance;
  if (typeof input.residentBalance === 'number') agg.resident.balance = input.residentBalance;
  const validation = validateInput(input, dataset, valYm, agg);
  if (validation.blocking.length > 0) {
    return { ok: false, blocking: validation.blocking, warnings: validation.warnings };
  }

  const warnings: ValidationIssue[] = [...validation.warnings];
  const assumptions = resolveAssumptions(dataset, input.assumptions);
  const { policy, official } = dataset;

  // ---- B 层：退休时点 ----
  const retirement = resolveRetirement(input, policy);
  warnings.push(...retirement.warnings);

  const minContribAt = lookupMinContribMonths(policy, retirement.retireYear);

  // ---- 账户余额截止年月与可缴费月数 ----
  const asOfYm = input.balanceAsOfYm ? toYm(input.balanceAsOfYm) : pickBalanceAsOfYm(input, valYm);
  const payFromYm = Math.max(asOfYm, valYm) + 1;

  const historicalMonths = agg.employee.months;
  const statutoryRetireYm = retirement.retireYmIndex;
  const availableToStatutory = Math.max(0, statutoryRetireYm - payFromYm + 1);

  /*
   * 未来缴费必须计入两件事，缺一都会算错：
   *   ① 缴费年限（基础养老金按总年限计）
   *   ② 路线判定（一个 40 岁、已缴 10 年、还要工作 20 年的人，退休时显然够年限）
   * 设计文档 5.1 的流程图把「累计月数」当作终值，实现时须先补齐未来缴费再判路线。
   */
  let futureToStatutory = 0;
  if (historicalMonths > 0) {
    if (input.future.continuePaying === 'untilRetire') {
      futureToStatutory = availableToStatutory;
    } else if (input.future.continuePaying === 'untilMinMonths') {
      futureToStatutory = Math.min(availableToStatutory, Math.max(0, minContribAt.months - historicalMonths));
    }
  }
  const monthsAtStatutory = historicalMonths + futureToStatutory;

  // ---- 路线判定（以到达法定退休时的累计月数为准）----
  const decision = decideRoute(monthsAtStatutory, agg.resident.months, minContribAt.months, input.future.extendIfShort);

  if (input.retirePreference === 'early' && monthsAtStatutory < minContribAt.months) {
    warnings.push({
      code: 'EARLY_NEEDS_MIN_CONTRIB',
      message:
        `弹性提前退休须同时达到最低缴费年限 ${minContribAt.months} 个月，` +
        `按当前计划退休时职工侧仅 ${monthsAtStatutory} 个月，本结果按不满足处理`,
      field: 'retirePreference',
    });
  }

  // ---- 延缴：从法定退休时点起顺延，而非从当前年月起算 ----
  let effectiveRetireYm = statutoryRetireYm;
  let payMonths = futureToStatutory;

  if (decision.route === 'employeeExtended' && decision.extendMonths > 0) {
    effectiveRetireYm = statutoryRetireYm + decision.extendMonths;
    payMonths = futureToStatutory + decision.extendMonths;
    warnings.push({
      code: 'RETIRE_POSTPONED',
      message:
        `按当前计划退休时职工侧仅 ${monthsAtStatutory} 个月，不足最低年限 ${minContribAt.months} 个月，` +
        `按延缴 ${decision.extendMonths} 个月处理，退休时点由 ${fromYm(statutoryRetireYm)} 顺延至 ${fromYm(effectiveRetireYm)}`,
      field: 'future.extendIfShort',
    });
  } else if (decision.route === 'resident' && historicalMonths > 0) {
    warnings.push({
      code: 'ROUTE_TO_RESIDENT',
      message:
        `按当前计划退休时职工侧 ${monthsAtStatutory} 个月，不足最低年限 ${minContribAt.months} 个月，` +
        '将转入城乡居民养老保险。职工缴费年限并入居保年限，个人账户余额全额转入',
      field: 'future.extendIfShort',
    });
  }

  const effectiveAgeMonths = effectiveRetireYm - toYm(input.birthYm);
  const effectiveRetireYear = ymYear(effectiveRetireYm);
  const payout = lookupPayoutMonths(policy, effectiveAgeMonths);

  const availableToEffective = Math.max(0, effectiveRetireYm - payFromYm + 1);
  if (decision.route !== 'resident') {
    // 敏感性分析用的钩子；同时不得缴到退休之后
    payMonths = Math.min(availableToEffective, Math.max(0, payMonths + (overrides?.payMonthsDelta ?? 0)));
  }

  // ---- C 层：计发基数 ----
  const base = resolvePensionBase(dataset, input.cityCode, effectiveRetireYear, assumptions.baseGrowth);
  warnings.push(...base.warnings);
  if (baseScale !== 1) base.value *= baseScale;

  const transfer = applyTransfer(decision, agg.employee.balance, agg.resident.balance);

  const precision = decision.route === 'resident' ? 'low' : agg.resident.months > 0 ? 'medium' : 'high';

  const assumptionsRecord = buildAssumptionRecords(assumptions, input);

  const common = {
    policyVersion: dataset.policy.policyVersion,
    input: {
      birthYm: input.birthYm,
      category: input.category,
      cityCode: input.cityCode,
      cityName: dataset.cityName[input.cityCode] ?? input.cityCode,
    },
    retirement: {
      statutoryAgeMonths: retirement.statutoryAgeMonths,
      ageMonths: effectiveAgeMonths,
      retireYm: fromYm(effectiveRetireYm),
      retireYear: effectiveRetireYear,
      flexAppliedMonths: effectiveAgeMonths - retirement.statutoryAgeMonths,
    },
    route: { ...decision, minMonths: minContribAt.months },
    precision,
    assumptions: assumptionsRecord,
    warnings,
  } as const;

  // ---- 路线 A：职工养老金 ----
  if (decision.route !== 'resident') {
    const projection = projectAccount({
      startBalance: transfer.employeeBalanceInFormula,
      startYm: asOfYm,
      retireYm: effectiveRetireYm,
      creditRate: assumptions.creditRate,
      base,
      baseGrowth: assumptions.baseGrowth,
      tier: input.future.tier,
      payMonths,
    });
    warnings.push(...projection.warnings);

    const contribMonths = historicalMonths + payMonths;
    const years = contribMonths / 12;
    const basic = basicPension(base.value, agg.employee.avgIndex, contribMonths);
    const personal = personalPension(projection.balance, payout.months);
    const money: Money = { basic, personal, increment: 0, total: basic + personal };

    const result: EstimateResult = {
      ok: true,
      ...common,
      employee: {
        months: contribMonths,
        years,
        avgIndex: agg.employee.avgIndex,
        historicalMonths,
        futureMonths: payMonths,
        accountAtRetire: projection.balance,
        paidInMonths: projection.paidMonths,
        payoutMonths: payout.months,
        money,
        residentTransferred: {
          balance: agg.resident.balance,
          monthsIncluded: false,
        },
      },
      provenance: {
        pensionBase: {
          value: base.value,
          status: base.status,
          sourceYear: base.sourceYear,
          projectedYears: base.projectedYears,
          province: base.province,
          cityCode: base.cityCode,
        },
        creditRate: {
          value: assumptions.creditRate,
          sourceYear: latestCreditYear(official),
          status: input.assumptions?.creditRate != null ? 'assumed' : 'assumed',
        },
        minContrib: {
          months: minContribAt.months,
          years: minContribAt.years,
          sourceYear: retirement.retireYear,
        },
        payoutMonths: { months: payout.months, interpolated: payout.interpolated },
      },
      accountSchedule: projection.schedule,
    };
    return result;
  }

  // ---- 路线 B：城乡居民养老金 ----
  const residentBaseRaw = resolveResidentBase(dataset, input.cityCode, effectiveRetireYear, assumptions.residentGrowth);
  const residentBase = residentBaseRaw
    ? { ...residentBaseRaw, min: residentBaseRaw.min * residentBaseScale, max: residentBaseRaw.max * residentBaseScale }
    : null;
  if (!residentBase) {
    return {
      ok: false,
      blocking: [
        {
          code: 'RESIDENT_DATA_PENDING',
          message: (() => {
            // 未收录时给出省定最低标准作参考下限——不输出金额，只说明"至少多少、实际更高"
            const prov = dataset.cities.provinces.find((p) =>
              p.cities.some((c) => c.code === input.cityCode),
            );
            const floor = prov ? dataset.official.resident_floor?.[prov.code] : undefined;
            const floorText =
              floor && floor.value != null
                ? `${prov!.name}省定最低标准为 ${Math.round(floor.value)} 元/月，该市实际标准通常更高。`
                : '';
            return (
              `${common.input.cityName}的城乡居民基础养老金标准尚未收录，暂无法估算居保路线。` +
              floorText +
              '建议拨打 12333 咨询当地标准，或使用国家社会保险公共服务平台测算。'
            );
          })(),
          field: 'cityCode',
        },
      ],
      warnings,
    };
  }

  const increment = official.resident_increment.cities[input.cityCode]?.rule ?? null;
  if (!increment) {
    warnings.push({
      code: 'RESIDENT_INCREMENT_MISSING',
      message: '当地缴费年限增发规则未公开，本结果未计入增发部分，实际待遇可能更高',
      field: 'cityCode',
    });
  }

  const projection = projectAccount({
    startBalance: transfer.residentBalanceInFormula,
    startYm: asOfYm,
    retireYm: effectiveRetireYm,
    creditRate: assumptions.creditRate,
    base,
    baseGrowth: assumptions.residentGrowth,
    tier: 0,
    payMonths: 0,
  });

  const residentCalc = residentPension({
    baseMin: residentBase.min,
    baseMax: residentBase.max,
    accountBalance: projection.balance,
    contribMonths: transfer.residentMonthsInFormula,
    payoutMonths: residentPayoutMonths(policy),
    incrementPerYear: increment,
  });

  const money: RangeMoney = { low: residentCalc.low, high: residentCalc.high, mid: residentCalc.mid };

  const result: EstimateResult = {
    ok: true,
    ...common,
    resident: {
      months: transfer.residentMonthsInFormula,
      years: transfer.residentMonthsInFormula / 12,
      accountAtRetire: projection.balance,
      employeeTransferred: {
        balance: agg.employee.balance,
        monthsIncluded: true,
      },
      base: {
        low: residentCalc.baseLow,
        high: residentCalc.baseHigh,
        status: residentBase.status,
        sourceYear: residentBase.sourceYear,
        projectedYears: residentBase.projectedYears,
      },
      money,
      incrementApplied: residentCalc.incrementApplied,
    },
    provenance: {
      pensionBase: {
        value: base.value,
        status: base.status,
        sourceYear: base.sourceYear,
        projectedYears: base.projectedYears,
        province: base.province,
        cityCode: base.cityCode,
      },
      creditRate: {
        value: assumptions.creditRate,
        sourceYear: latestCreditYear(official),
        status: 'assumed',
      },
      minContrib: {
        months: minContribAt.months,
        years: minContribAt.years,
        sourceYear: retirement.retireYear,
      },
      payoutMonths: { months: residentPayoutMonths(policy), interpolated: false },
    },
    accountSchedule: projection.schedule,
  };
  return result;
}

// ---------------------------------------------------------------------------
// 辅助
// ---------------------------------------------------------------------------

function pickBalanceAsOfYm(input: UserInput, valYm: number): number {
  let asOf = valYm;
  for (const seg of input.segments) {
    if (!seg.balanceAsOfYm) continue;
    asOf = Math.min(asOf, toYm(seg.balanceAsOfYm));
  }
  return asOf;
}

function latestCreditYear(official: OfficialData): number {
  const years = Object.keys(official.credit_rate.years).map(Number);
  return years.length ? Math.max(...years) : 0;
}

function buildAssumptionRecords(
  assumptions: { baseGrowth: number; creditRate: number; residentGrowth: number },
  input: UserInput,
): AssumptionRecord[] {
  const o = input.assumptions ?? {};
  return [
    {
      key: 'baseGrowth',
      label: '计发基数年增长率',
      value: assumptions.baseGrowth,
      unit: 'ratio',
      origin: o.baseGrowth != null ? 'user' : 'default',
      note: '默认值由近三年已公布数据实算',
    },
    {
      key: 'creditRate',
      label: '个人账户记账利率',
      value: assumptions.creditRate,
      unit: 'ratio',
      origin: o.creditRate != null ? 'user' : 'default',
      note: '近三年均值，近年呈下行趋势',
    },
    {
      key: 'residentGrowth',
      label: '居保基础养老金年增长率',
      value: assumptions.residentGrowth,
      unit: 'ratio',
      origin: o.residentGrowth != null ? 'user' : 'default',
      note: '地方标准调整幅度，暂无统一实测数据',
    },
  ];
}

/** 居保基础标准取数：当年 → 最新年 → 按增长率推算 */
function resolveResidentBase(
  dataset: Dataset,
  cityCode: string,
  retireYear: number,
  growth: number,
): { min: number; max: number; status: 'published' | 'provisional' | 'projected'; sourceYear: number; projectedYears: number } | null {
  const city = dataset.official.resident_base.cities[cityCode];
  if (!city) return null;

  const entries = Object.entries(city.years)
    .filter(([, e]) => e.status !== 'pending' && e.min != null && e.max != null)
    .map(([y, e]) => ({ year: Number(y), min: e.min as number, max: e.max as number, status: e.status }))
    .sort((a, b) => a.year - b.year);

  if (entries.length === 0) return null;

  const exact = entries.find((e) => e.year === retireYear);
  if (exact) return { min: exact.min, max: exact.max, status: 'published', sourceYear: retireYear, projectedYears: 0 };

  const latest = entries[entries.length - 1]!;
  const gap = retireYear - latest.year;
  if (gap <= 0) {
    return { min: latest.min, max: latest.max, status: 'published', sourceYear: latest.year, projectedYears: 0 };
  }
  if (gap === 1) {
    return { min: latest.min, max: latest.max, status: 'provisional', sourceYear: latest.year, projectedYears: 0 };
  }

  const factor = Math.pow(1 + growth, gap);
  return {
    min: latest.min * factor,
    max: latest.max * factor,
    status: 'projected',
    sourceYear: latest.year,
    projectedYears: gap,
  };
}

export type { BaseInfo };

/**
 * 仅供敏感性分析使用的扰动钩子。
 * 业务代码不得传入——它会让结果偏离真实政策数据。
 */
export interface EngineOverrides {
  /** 计发基数整体缩放，用于测试"基数每 ±1%"的影响 */
  baseScale?: number;
  /** 居保基础标准整体缩放 */
  residentBaseScale?: number;
  /** 未来缴费月数增减，用于测试"多缴一年"的影响 */
  payMonthsDelta?: number;
}
