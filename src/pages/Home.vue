<script setup lang="ts">
import { onMounted } from 'vue';
import { RouterLink } from 'vue-router';
import { dataset, init } from '../stores/useEstimator';

onMounted(() => {
  if (!dataset.value) void init();
});

const points = [
  {
    title: '算得出来',
    body: '把你查得到的历史数据填进来，系统按政策规则补齐查不到的退休时点参数。',
  },
  {
    title: '说得清楚',
    body: '每个数字都能追到官方公告；用于推算的假设逐项列出，可调可看。',
  },
  {
    title: '留得下来',
    body: '免登录、不收集个人信息。想对比不同打算，就把链接发给未来的自己。',
  },
];
</script>

<template>
  <div class="container home">
    <section class="hero">
      <p class="eyebrow">全国 31 省 369 市 · 城镇职工与城乡居民</p>
      <h1>退休能领多少，<br />先自己算一遍</h1>
      <p class="lede">
        输入你在电子社保卡上查得到的缴费年限与账户余额，
        5 分钟得到一份带区间、带假设、可追溯来源的待遇估算。
      </p>
      <RouterLink to="/input" class="btn btn-primary cta">开始估算</RouterLink>
      <p class="hero-note">免登录 · 不收集个人信息 · 结果仅供参考</p>
    </section>

    <section class="points">
      <article v-for="p in points" :key="p.title" class="point">
        <h2>{{ p.title }}</h2>
        <p>{{ p.body }}</p>
      </article>
    </section>

    <section class="limits">
      <h2>先说清楚不做什么</h2>
      <ul>
        <li>不替代社保经办机构核定，输出是估算不是核定金额。</li>
        <li>只覆盖 1996 年 1 月后首次参保的「新人」，不含视同缴费年限与过渡性养老金。</li>
        <li>覆盖全国 31 省 369 个市（含地级市与省直辖县级单位）；港澳台社保体系不同，不在范围内。</li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.home {
  padding-top: var(--space-4);
}

.eyebrow {
  font-size: var(--fs-xs);
  letter-spacing: 0.04em;
  color: var(--accent);
  font-weight: 500;
}

h1 {
  margin-top: 10px;
  font-size: var(--fs-2xl);
  line-height: 1.3;
  letter-spacing: -0.02em;
  font-weight: 700;
}

.lede {
  margin-top: 12px;
  font-size: var(--fs-base);
  line-height: 1.7;
  color: var(--ink-2);
}

.cta {
  margin-top: var(--space-5);
  width: 100%;
  min-height: 48px;
  font-size: var(--fs-lg);
}

.hero-note {
  margin-top: 10px;
  font-size: var(--fs-xs);
  color: var(--ink-3);
  text-align: center;
}

.points {
  display: grid;
  gap: var(--space-3);
  margin-top: var(--space-6);
}

.point {
  padding: 16px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
}

.point h2 {
  font-size: var(--fs-base);
  font-weight: 600;
}

.point p {
  margin-top: 6px;
  font-size: var(--fs-sm);
  line-height: 1.6;
  color: var(--ink-2);
}

.limits {
  margin-top: var(--space-6);
  padding: 16px;
  border-radius: var(--radius-lg);
  background: var(--canvas);
  border: 1px solid var(--line);
}

.limits h2 {
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--ink-2);
}

.limits ul {
  margin: 8px 0 0;
  padding-left: 18px;
}

.limits li {
  font-size: var(--fs-sm);
  line-height: 1.7;
  color: var(--ink-3);
}
</style>
