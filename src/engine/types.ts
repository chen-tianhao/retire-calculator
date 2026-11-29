/**
 * 引擎类型定义
 *
 * 约定：
 *  - 所有时间以「月序号」为内部表示（ym = 年 × 12 + 月），与数据文件的 "YYYY-MM" 互转
 *  - 所有年龄以「月」为单位，与计发月数表对齐
 *  - 金额单位为元，中间计算保留小数，展示层四舍五入
 */

export type PersonCategory = 'male' | 'femaleMgmt' | 'femaleWorker';

/** 险种类型：判定归属的唯一依据，不看就业身份 */
export type SegmentType = 'enterprise' | 'flexEmployee' | 'resident' | 'unknown';

export type Route = 'employee' | 'employeeExtended' | 'resident';

/** 数据可靠性四态 */
export type DataStatus = 'published' | 'provisional' | 'projected' | 'pending';

export type Confidence = 'high' | 'medium' | 'low';

export type Precision = 'high' | 'medium' | 'low';

/** 一段参保经历 */
export interface ContributionSegment {
  /** UI 用，便于增删与排序 */
  id?: string;
  type: SegmentType;
  /** 该段月数；由起止年月算出后写入，引擎以此为准 */
  months: number;
  /**
   * 该段对应的账户金额（元）。
   * 用户在界面上填的是「账户总额 + 截止年月」，不是分段金额，
   * 因此新增段时一般留空，由 UserInput 顶层的总额覆盖。
   */
  balance?: number;
  /** 该段平均缴费指数，缺省则以其他段的加权结果代入 */
  avgIndex?: number;
  /** 该段余额的数据截止年月 */
  balanceAsOfYm?: string;
  /** 起始年月 "YYYY-MM"，仅用于界面回填与重叠校验 */
  startYm?: string;
  /** 结束年月 "YYYY-MM"；null 表示持续至今 */
  endYm?: string | null;
}

export interface Assumptions {
  /** 社平 / 计发基数年增长率 */
  baseGrowth: number;
  /** 个人账户记账利率 */
  creditRate: number;
  /** 居保基础养老金年增长率 */
  residentGrowth: number;
}

export interface FuturePlan {
  /** untilRetire 缴至退休 / untilMinMonths 缴满最低年限即停 / stopNow 现在停缴 */
  continuePaying: 'untilRetire' | 'untilMinMonths' | 'stopNow';
  /** 未来缴费档位，相对社平的倍数 */
  tier: number;
  /** 职工侧不足最低年限时是否延缴 */
  extendIfShort: boolean;
}

export interface UserInput {
  /** 出生年月 "YYYY-MM" */
  birthYm: string;
  category: PersonCategory;
  /** 退休地行政区划代码 */
  cityCode: string;
  /** 首次参加职工基本养老保险年月；无职工经历时可为 null */
  firstInsuredYm?: string | null;
  /** 用户确认「从未参加职工养老保险」 */
  noEmployeeRecord?: boolean;
  retirePreference?: 'statutory' | 'early' | 'late';
  /** 弹性月数，提前或延后，0–36 */
  flexMonths?: number;
  segments: ContributionSegment[];
  /**
   * 账户总额（元）。
   * 现实中个人账户是累计的，社保只给一个总额，不按参保段拆分，
   * 所以余额放在顶层而不放在每个 segment 上。
   */
  employeeBalance?: number;
  residentBalance?: number;
  /** 账户余额的数据截止年月 */
  balanceAsOfYm?: string;
  future: FuturePlan;
  assumptions?: Partial<Assumptions>;
  /** 估值基准年月，缺省取运行时当前年月 */
  valuationYm?: string;
}

// ---------------------------------------------------------------------------
// 数据文件结构
// ---------------------------------------------------------------------------

export interface RetirementRow {
  birth: string;
  male: number;
  femaleMgmt: number;
  femaleWorker: number;
}

export interface PolicyData {
  policyVersion: string;
  retirement: {
    table: RetirementRow[];
    table_range: { from: string; to: string };
    original_age_months: Record<PersonCategory, number>;
    cap_age_months: Record<PersonCategory, number>;
    flexibility: {
      early_max_months: number;
      late_max_months: number;
      early_floor_age_months: Record<PersonCategory, number>;
    };
  };
  payout_months: {
    table: Record<string, number>;
    clamp_below_40: number;
    clamp_above_70: number;
  };
  resident: { payout_months: number };
  min_contrib_years: { table: { year: number; years: number; months: number }[] };
  target_user: { birth_ym_min: string; first_insured_ym_min: string };
}

export interface BaseEntry {
  value: number;
  status: DataStatus;
  confidence: Confidence;
  source?: string;
  source_url?: string | null;
  published_at?: string | null;
  note?: string;
}

export interface ProvinceBase {
  name: string;
  caliber: string;
  caliber_detail?: string;
  years: Record<string, BaseEntry>;
  /** 可选：市级覆盖，用于未来出现市级差异时扩展 */
  city_override?: Record<string, Record<string, BaseEntry>>;
}

export interface ResidentBaseEntry {
  min: number | null;
  max: number | null;
  status: DataStatus;
  confidence?: Confidence;
  source?: string;
  source_url?: string | null;
  published_at?: string | null;
  note?: string;
}

export interface OfficialData {
  policyVersion: string;
  pension_base: Record<string, ProvinceBase>;
  credit_rate: {
    basis: 'national';
    years: Record<string, { rate: number; status: DataStatus; confidence: Confidence }>;
  };
  resident_base: {
    cities: Record<string, { name: string; years: Record<string, ResidentBaseEntry> }>;
  };
  /** 各省居保基础养老金省定最低标准（下限提示用，不参与金额计算） */
  resident_floor?: Record<
    string,
    { value: number; status: string; confidence?: string; source?: string; source_url?: string | null; note?: string }
  >;
  resident_increment: {
    cities: Record<
      string,
      {
        name: string;
        rule: { min: number; max: number } | null;
        status: DataStatus;
        source?: string;
        source_url?: string | null;
        note?: string;
      }
    >;
  };
}

export interface CitiesData {
  policyVersion: string;
  provinces: { code: string; name: string; administrative_code: string; cities: { code: string; name: string }[] }[];
}

export interface ManifestData {
  policyVersion: string;
  derived_defaults: {
    pension_base_growth: { mean: number | null; fallback: number };
    credit_rate: { mean: number | null; fallback: number };
  };
}

/** 引擎运行所需的全部数据 */
export interface Dataset {
  policy: PolicyData;
  official: OfficialData;
  cities: CitiesData;
  manifest: ManifestData;
  /** cityCode → provinceCode */
  cityProvince: Record<string, string>;
  /** cityCode → 城市名 */
  cityName: Record<string, string>;
}

// ---------------------------------------------------------------------------
// 结果
// ---------------------------------------------------------------------------

export interface AssumptionRecord {
  key: string;
  label: string;
  value: number;
  unit: 'ratio' | 'amount';
  origin: 'default' | 'user';
  note?: string;
}

export interface DataProvenance {
  /** 计发基数 */
  pensionBase: {
    value: number;
    status: DataStatus;
    sourceYear: number;
    projectedYears: number;
    province: string;
    cityCode: string;
  };
  creditRate: {
    value: number;
    /** 取值年份；未来年份为推算 */
    sourceYear: number;
    status: DataStatus | 'assumed';
  };
  minContrib: { months: number; years: number; sourceYear: number };
  payoutMonths: { months: number; interpolated: boolean };
}

export interface RouteDecision {
  route: Route;
  employeeMonths: number;
  residentMonths: number;
  minMonths: number;
  gapMonths: number;
  extendMonths: number;
}

export interface Money {
  basic: number;
  personal: number;
  increment: number;
  total: number;
}

export interface RangeMoney {
  low: number;
  high: number;
  mid: number;
}

export interface ValidationIssue {
  code: string;
  message: string;
  field?: string;
}

export interface EstimateResult {
  ok: true;
  policyVersion: string;
  input: {
    birthYm: string;
    category: PersonCategory;
    cityCode: string;
    cityName: string;
  };
  retirement: {
    statutoryAgeMonths: number;
    ageMonths: number;
    retireYm: string;
    retireYear: number;
    flexAppliedMonths: number;
  };
  route: RouteDecision;
  precision: Precision;
  /** 职工路线 */
  employee?: {
    /** 计入公式的缴费年限（历史 + 未来） */
    months: number;
    years: number;
    /** 用户提供的历史累计月数 */
    historicalMonths: number;
    /** 按未来计划继续缴费的月数 */
    futureMonths: number;
    avgIndex: number;
    accountAtRetire: number;
    paidInMonths: number;
    payoutMonths: number;
    money: Money;
    residentTransferred: { balance: number; monthsIncluded: boolean };
  };
  /** 居保路线 */
  resident?: {
    months: number;
    years: number;
    accountAtRetire: number;
    employeeTransferred: { balance: number; monthsIncluded: boolean };
    base: { low: number; high: number; status: DataStatus; sourceYear: number; projectedYears: number };
    money: RangeMoney;
    incrementApplied: boolean;
  };
  provenance: DataProvenance;
  assumptions: AssumptionRecord[];
  warnings: ValidationIssue[];
  /** 供结果页做逐年展开 */
  accountSchedule?: { year: number; opening: number; interest: number; inflow: number; closing: number }[];
}

export interface EstimateFailure {
  ok: false;
  blocking: ValidationIssue[];
  warnings: ValidationIssue[];
}

export type EstimateOutcome = EstimateResult | EstimateFailure;
