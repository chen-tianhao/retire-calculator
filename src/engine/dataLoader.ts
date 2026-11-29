/**
 * 数据集装载
 *
 * 把四个 JSON 文件拼成引擎需要的 Dataset。
 * 只做结构映射与最小完整性检查，不做业务校验（那是 data:check 的职责）。
 */

import type {
  CitiesData,
  Dataset,
  ManifestData,
  OfficialData,
  PolicyData,
} from './types.js';

interface RawPolicy extends Omit<PolicyData, 'policyVersion'> {
  policy_version: string;
}
interface RawOfficial extends Omit<OfficialData, 'policyVersion'> {
  policy_version: string;
}
interface RawCities extends Omit<CitiesData, 'policyVersion'> {
  policy_version: string;
}
interface RawManifest extends Omit<ManifestData, 'policyVersion'> {
  policy_version: string;
}

export interface RawFiles {
  cities: unknown;
  policy: unknown;
  official: unknown;
  manifest: unknown;
}

export function buildDataset(raw: RawFiles): Dataset {
  const citiesRaw = raw.cities as RawCities;
  const policyRaw = raw.policy as RawPolicy;
  const officialRaw = raw.official as RawOfficial;
  const manifestRaw = raw.manifest as RawManifest;

  const policy: PolicyData = { ...policyRaw, policyVersion: policyRaw.policy_version };
  const official: OfficialData = { ...officialRaw, policyVersion: officialRaw.policy_version };
  const cities: CitiesData = { ...citiesRaw, policyVersion: citiesRaw.policy_version };
  const manifest: ManifestData = { ...manifestRaw, policyVersion: manifestRaw.policy_version };

  const cityProvince: Record<string, string> = {};
  const cityName: Record<string, string> = {};
  for (const prov of cities.provinces ?? []) {
    for (const city of prov.cities ?? []) {
      cityProvince[city.code] = prov.code;
      cityName[city.code] = city.name;
    }
  }

  if (Object.keys(cityProvince).length === 0) {
    throw new Error('cities.json 未解析出任何城市，检查 provinces / cities 结构');
  }

  return { policy, official, cities, manifest, cityProvince, cityName };
}

/** 浏览器/Pages Functions 用：从 URL 并发取四个文件 */
export async function loadDataset(baseUrl = '/data'): Promise<Dataset> {
  const name = ['cities', 'policy', 'official', 'manifest'] as const;
  const responses = await Promise.all(name.map((n) => fetch(`${baseUrl}/${n}.json`)));
  responses.forEach((r, i) => {
    if (!r.ok) throw new Error(`加载 ${name[i]}.json 失败：HTTP ${r.status}`);
  });
  const [cities, policy, official, manifest] = await Promise.all(responses.map((r) => r.json()));
  return buildDataset({ cities, policy, official, manifest });
}
