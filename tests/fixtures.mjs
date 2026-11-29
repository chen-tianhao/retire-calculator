/**
 * 测试夹具
 *
 * 直接读取 public/data 下的真实数据，而不是手写 mock。
 * 理由：数据文件的形状与内容本身就是被验收对象之一（例如 2026 年江苏的 provisional 状态）。
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { buildDataset } from '../dist-node/engine/dataLoader.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(__dirname, '../public/data');

const readJson = (name) => JSON.parse(readFileSync(resolve(DATA, name), 'utf8'));

export const raw = {
  cities: readJson('cities.json'),
  policy: readJson('policy.json'),
  official: readJson('official.json'),
  manifest: readJson('manifest.json'),
};

export const dataset = buildDataset(raw);

/** 追加居保数据，用于测试居保路线（真实数据当前为空） */
export function withResidentData(base = dataset, cityCodes = ['320100', '330100'], years = null) {
  const clone = structuredClone(base);
  const yearsMap = years ?? {
    2040: { min: 350, max: 700 },
    2041: { min: 350, max: 700 },
    2042: { min: 350, max: 700 },
    2043: { min: 350, max: 700 },
    2044: { min: 350, max: 700 },
    2045: { min: 350, max: 700 },
    2046: { min: 350, max: 700 },
    2047: { min: 350, max: 700 },
    2048: { min: 350, max: 700 },
    2049: { min: 350, max: 700 },
    2050: { min: 350, max: 700 },
  };
  for (const code of cityCodes) {
    const city = clone.official.resident_base.cities[code];
    if (!city) continue;
    for (const [y, v] of Object.entries(yearsMap)) {
      city.years[y] = { ...v, status: 'published', note: '测试夹具' };
    }
    if (clone.official.resident_increment.cities[code]) {
      clone.official.resident_increment.cities[code] = {
        ...clone.official.resident_increment.cities[code],
        rule: { min: 2, max: 6 },
        status: 'published',
      };
    }
  }
  return clone;
}

/** 基准输入：1985-03 出生，男，南京，职工侧 240 个月 */
export function makeInput(overrides = {}) {
  const base = {
    birthYm: '1985-03',
    category: 'male',
    cityCode: '320100',
    firstInsuredYm: '2005-07',
    retirePreference: 'statutory',
    flexMonths: 0,
    segments: [
      {
        type: 'enterprise',
        months: 240,
        balance: 120000,
        avgIndex: 0.8,
        balanceAsOfYm: '2026-10',
      },
    ],
    future: { continuePaying: 'untilRetire', tier: 0.8, extendIfShort: false },
    valuationYm: '2026-11',
    ...overrides,
  };
  return base;
}

export const close = (actual, expected, tolerance = 0.01) => Math.abs(actual - expected) <= tolerance;
