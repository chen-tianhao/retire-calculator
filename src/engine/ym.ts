/**
 * 年月与月序号互转
 * 月序号 ym = year × 12 + month，month 取 1–12，保证跨年连续且可做加减法
 */

export function toYm(value: string): number {
  const m = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!m) throw new Error(`非法年月格式："${value}"，应为 YYYY-MM`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) throw new Error(`非法月份："${value}"`);
  return year * 12 + month;
}

export function fromYm(ym: number): string {
  const year = Math.floor((ym - 1) / 12);
  const month = ((ym - 1) % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function ymYear(ym: number): number {
  return Math.floor((ym - 1) / 12);
}

export function ymMonth(ym: number): number {
  return ((ym - 1) % 12) + 1;
}

/** 两个年月之间的整月数（含首尾） */
export function monthsBetween(fromYmIdx: number, toYmIdx: number): number {
  return toYmIdx - fromYmIdx + 1;
}

/** 当前年月（本地时区） */
export function nowYm(now: Date = new Date()): number {
  return now.getFullYear() * 12 + (now.getMonth() + 1);
}

/** 月龄 → "X 岁 Y 个月" */
export function formatAge(ageMonths: number): string {
  const y = Math.floor(ageMonths / 12);
  const m = ageMonths % 12;
  return m === 0 ? `${y} 岁` : `${y} 岁 ${m} 个月`;
}
