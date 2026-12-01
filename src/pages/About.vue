<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { dataset, init, provinceBases } from '../stores/useEstimator';
import DataStatusBadge from '../components/DataStatusBadge.vue';
import SourceNote from '../components/SourceNote.vue';
import TipCard from '../components/TipCard.vue';

onMounted(() => {
  if (!dataset.value) void init();
});

const bases = computed(() =>
  provinceBases.value.map((p) => {
    const rows = Object.entries(p.years)
      .filter(([, e]) => (e as { status?: string }).status !== 'pending')
      .sort((a, b) => b[0].localeCompare(a[0]));
    const [year, entry] = rows[0] ?? ['—', null];
    return { code: p.code, name: p.name, caliber: p.caliber, year, entry };
  }),
);

/** 居保数据展示：省级下限 + 该省已收录市级标准的数量 */
const residentRows = computed(() => {
  const ds = dataset.value;
  if (!ds) return [] as { name: string; floor: string; conf: string; done: number; total: number }[];
  return ds.cities.provinces.map((p) => {
    const fl = ds.official.resident_floor?.[p.code];
    const floorText = fl?.value != null ? `${Math.round(fl.value)}` : '未获取';
    const done = p.cities.filter((c) => {
      const e = ds.official.resident_base.cities[c.code]?.years ?? {};
      return Object.keys(e).length > 0;
    }).length;
    return { name: p.name, floor: floorText, conf: fl?.confidence ?? '', done, total: p.cities.length };
  });
});

const residentDoneTotal = computed(() => {
  const ds = dataset.value;
  if (!ds) return 0;
  return Object.values(ds.official.resident_base.cities).filter((c) => Object.keys(c.years ?? {}).length > 0).length;
});

const creditRows = computed(() => {
  const ds = dataset.value;
  if (!ds) return [];
  return Object.entries(ds.official.credit_rate.years)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 4)
    .map(([year, e]) => ({ year, ...e }));
});

const version = computed(() => dataset.value?.policy.policyVersion ?? '—');
</script>

<template>
  <div class="container doc">
    <h1>数据来源与隐私</h1>

    <section>
      <h2>数据来源</h2>
      <p>每个数值都取自省级人社部门的官方公告，页面上的数值旁标注了年份与状态。</p>

      <div class="base-list">
        <div v-for="b in bases" :key="b.code" class="base-item">
          <div class="base-head">
            <strong>{{ b.name }}</strong>
            <span class="num">{{ b.entry?.value?.toLocaleString() }} 元/月</span>
            <span class="base-year">{{ b.year }} 年度</span>
            <DataStatusBadge v-if="b.entry" :status="b.entry.status" />
          </div>
          <p class="caliber">{{ b.caliber }}</p>
          <SourceNote
            v-if="b.entry"
            :source="b.entry.source"
            :published-at="b.entry.published_at"
            :url="b.entry.source_url"
          />
        </div>
      </div>

      <h3>城乡居民基础养老金（省定最低标准）</h3>
      <p class="hint">
        城乡居民基础养老金由地方财政确定。下表为各省 2025 年省定最低标准（下限），
        各市、县通常在此之上上浮，实际以当地公布为准。市级标准已收录 {{ residentDoneTotal }} 市，其余城市在估算时按省定下限提示、不输出金额。
      </p>
      <table class="tbl">
        <thead>
          <tr><th>省</th><th class="ta-r">省定最低标准（元/月）</th><th class="ta-r">已收录市级标准</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in residentRows" :key="r.name">
            <td>{{ r.name }}</td>
            <td class="num ta-r">{{ r.floor }}</td>
            <td class="num ta-r">{{ r.done }} / {{ r.total }}</td>
          </tr>
        </tbody>
      </table>
      <p class="hint">
        省定最低标准含中央确定的 143 元/月（2025 年）+ 省级自筹部分。京沪等直辖市标准显著高于各省。
      </p>

      <h3>个人账户记账利率</h3>
      <p class="hint">
        全国统一参数，由人力资源社会保障部、财政部每年公布，不存在省级差异。
      </p>
      <table class="tbl">
        <thead>
          <tr><th>年度</th><th>记账利率</th><th>状态</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in creditRows" :key="r.year">
            <td class="num">{{ r.year }}</td>
            <td class="num">{{ (r.rate * 100).toFixed(2) }}%</td>
            <td><DataStatusBadge :status="r.status" /></td>
          </tr>
        </tbody>
      </table>
    </section>

    <section>
      <h2>数据更新与更正</h2>
      <p>
        政策数据每年更新一次：各省通常在 9–12 月公布下一年度计发基数，随后本工具同步。
        每次更新会递增数据版本号（当前 {{ version }}），格式为「年.月.序号」。
      </p>
      <p>
        分享链接里带着生成时的版本号。若你打开的链接来自旧版本，页面顶部会提示「已按当前版本重算」，
        而不是悄悄给出一个和当初不同的数字。
      </p>
      <p class="hint">
        本工具未设客服渠道。若发现某个数字与官方公告不符，<b>一律以官方公告为准</b>，
        并可拨打 12333 核实。数据缺口的完整清单见各数值旁的状态标签。
      </p>
    </section>

    <section>
      <h2>隐私</h2>
      <ul class="privacy">
        <li>不收集姓名、身份证号、手机号、社保号，没有账号体系。</li>
        <li>不落库、不写访问日志，服务端不保存任何计算结果。</li>
        <li>填写内容保存在你自己浏览器的 localStorage；分享链接会把参数编码进网址，不含任何直接身份信息。</li>
        <li>不使用第三方统计 SDK，不做用户画像。</li>
      </ul>
      <p class="hint">
        分享链接包含你的出生年月与账户余额。虽然无法据此识别个人，仍建议只发给可信任的人。
      </p>
    </section>

    <section>
      <h2>免责声明</h2>
      <p>
        本工具为第三方估算工具，与社会保险经办机构无关。所有输出为基于公开政策的估算值，
        不构成任何参保或投资建议，也不具备任何核定效力。实际待遇以退休时参保地社会保险经办机构核定为准。
      </p>
    </section>

    <TipCard />

    <p class="version">
      政策数据版本 {{ version }}<span class="dot">·</span>本工具为估算，非核定
    </p>
  </div>
</template>

<style scoped>
.doc {
  padding-top: var(--space-4);
  max-width: 640px;
}

h1 {
  font-size: var(--fs-xl);
  font-weight: 700;
}

section {
  margin-top: var(--space-5);
  padding-top: var(--space-4);
  border-top: 1px solid var(--line);
}

h2 {
  font-size: var(--fs-base);
  font-weight: 600;
}

h3 {
  margin-top: var(--space-4);
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--ink-2);
}

section > p {
  margin-top: 8px;
  font-size: var(--fs-sm);
  line-height: 1.75;
  color: var(--ink-2);
}

.base-list {
  margin-top: 12px;
  display: grid;
  gap: 10px;
}

.base-item {
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.base-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
  font-size: var(--fs-sm);
}

.base-head strong {
  font-weight: 600;
}

.base-head .num {
  font-size: var(--fs-base);
  font-weight: 600;
}

.base-year {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

.caliber {
  margin-top: 4px;
  font-size: var(--fs-xs);
  line-height: 1.5;
  color: var(--ink-3);
}

.res-group {
  margin-top: 12px;
}

.res-province {
  font-size: var(--fs-xs);
  color: var(--ink-3);
  margin-bottom: 6px;
}

.res-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: 6px;
}

.res-item {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface);
  font-size: var(--fs-xs);
}

.res-city {
  color: var(--ink-2);
  min-width: 3em;
}

.res-value {
  margin-left: auto;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
}

.res-pending {
  margin-left: auto;
  color: var(--ink-3);
}

.tbl {
  width: 100%;
  margin-top: 8px;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}

.tbl th,
.tbl td {
  padding: 7px 8px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}

.tbl th {
  font-size: var(--fs-xs);
  font-weight: 500;
  color: var(--ink-3);
  background: var(--canvas);
}

.privacy {
  margin: 10px 0 0;
  padding-left: 18px;
}

.privacy li {
  font-size: var(--fs-sm);
  line-height: 1.75;
  color: var(--ink-2);
}

.hint {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: var(--radius);
  background: var(--canvas);
  font-size: var(--fs-xs) !important;
  line-height: 1.6;
  color: var(--ink-3) !important;
}

.dot {
  margin: 0 6px;
  opacity: 0.45;
}

.version {
  margin-top: var(--space-5);
  text-align: center;
  font-size: var(--fs-xs);
  color: var(--ink-3);
}
</style>
