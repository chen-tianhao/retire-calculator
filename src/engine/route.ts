/**
 * 待遇路线判定
 *
 * 两条线的不对称（设计文档 5.2，最容易实现错的地方）：
 *   走职工线：居保只转钱、不转年限
 *   走居保线：职工既转钱、又转年限
 *
 * 注意入参语义：employeeMonthsAtRetire 是「到达退休时点的累计月数」，
 * 已包含按未来计划继续缴费的部分，不是用户当前查到的历史月数。
 * 用历史月数判路线会把「40 岁已缴 10 年、还要工作 20 年」的人误判为需转居保。
 */

import type { Route, RouteDecision } from './types.js';

export function decideRoute(
  employeeMonthsAtRetire: number,
  residentMonths: number,
  minMonths: number,
  extendIfShort: boolean,
): RouteDecision {
  const emp = Math.max(0, Math.trunc(employeeMonthsAtRetire));
  const res = Math.max(0, Math.trunc(residentMonths));
  const min = Math.max(0, Math.trunc(minMonths));

  const gapMonths = Math.max(0, min - emp);

  let route: Route;
  let extendMonths = 0;

  if (emp >= min) {
    route = 'employee';
  } else if (extendIfShort && emp > 0) {
    route = 'employeeExtended';
    extendMonths = gapMonths;
  } else {
    route = 'resident';
  }

  return {
    route,
    employeeMonths: emp,
    residentMonths: res,
    minMonths: min,
    gapMonths,
    extendMonths,
  };
}

/**
 * 账户与年限的转移规则
 *
 * 把"转什么、不转什么"集中在一处，避免散落在计算代码里。
 * 职工侧的缴费年限由调用方（index）单独汇总，此处只管余额与居保年限。
 */
export function applyTransfer(
  decision: RouteDecision,
  employeeBalance: number,
  residentBalance: number,
): {
  employeeBalanceInFormula: number;
  residentBalanceInFormula: number;
  residentMonthsInFormula: number;
  residentYearsIncluded: boolean;
} {
  if (decision.route === 'resident') {
    return {
      employeeBalanceInFormula: 0,
      // 职工既转钱、又转年限
      residentBalanceInFormula: employeeBalance + residentBalance,
      residentMonthsInFormula: decision.employeeMonths + decision.residentMonths,
      residentYearsIncluded: true,
    };
  }

  return {
    // 居保只转钱、不转年限
    employeeBalanceInFormula: employeeBalance + residentBalance,
    residentBalanceInFormula: 0,
    residentMonthsInFormula: 0,
    residentYearsIncluded: false,
  };
}
