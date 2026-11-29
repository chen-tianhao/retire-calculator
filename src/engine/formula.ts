/**
 * 养老金公式
 *
 * 纯函数，不读数据、不读时间。所有入参由调用方推导完毕。
 */

/** 基础养老金 = 计发基数 × (1 + 平均缴费指数) ÷ 2 × 缴费年限 × 1% */
export function basicPension(base: number, avgIndex: number, contribMonths: number): number {
  const years = contribMonths / 12;
  return base * ((1 + avgIndex) / 2) * years * 0.01;
}

/** 个人账户养老金 = 退休时账户余额 ÷ 计发月数 */
export function personalPension(balance: number, payoutMonths: number): number {
  if (!(payoutMonths > 0)) {
    throw new Error(`计发月数必须大于 0，实际为 ${payoutMonths}`);
  }
  return balance / payoutMonths;
}

export interface ResidentInput {
  baseMin: number;
  baseMax: number;
  accountBalance: number;
  contribMonths: number;
  payoutMonths: number;
  /** 缴费年限增发（元/年），缺失时为 null，对应地方规则未公开 */
  incrementPerYear: { min: number; max: number } | null;
}

export interface ResidentOutput {
  low: number;
  high: number;
  mid: number;
  baseLow: number;
  baseHigh: number;
  personal: number;
  incrementLow: number;
  incrementHigh: number;
  incrementApplied: boolean;
}

/**
 * 居保待遇区间
 * 区间来源于两个不确定项：基础标准（地方财政定）与年限增发（地方规则不统一）
 */
export function residentPension(input: ResidentInput): ResidentOutput {
  const personal = personalPension(input.accountBalance, input.payoutMonths);
  const years = input.contribMonths / 12;

  const incLow = input.incrementPerYear ? input.incrementPerYear.min * years : 0;
  const incHigh = input.incrementPerYear ? input.incrementPerYear.max * years : 0;

  const baseLow = input.baseMin;
  const baseHigh = input.baseMax;

  const low = baseLow + personal + incLow;
  const high = baseHigh + personal + incHigh;

  return {
    low,
    high,
    mid: (low + high) / 2,
    baseLow,
    baseHigh,
    personal,
    incrementLow: incLow,
    incrementHigh: incHigh,
    incrementApplied: input.incrementPerYear != null,
  };
}
