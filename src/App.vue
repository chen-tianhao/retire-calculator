<script setup lang="ts">
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { computed } from 'vue';

const route = useRoute();
const isInput = computed(() => route.path === '/input');
</script>

<template>
  <div class="page">
    <header class="site-head">
      <div class="container head-inner">
        <RouterLink to="/" class="brand">
          <span class="brand-mark" aria-hidden="true">养</span>
          <span class="brand-text">
            <strong>看得懂算得准的养老金待遇估算器</strong>
            <span class="brand-sub">全国 31 省 · 369 市 · 第三方估算工具</span>
          </span>
        </RouterLink>
        <RouterLink v-if="!isInput" to="/input" class="head-cta">开始估算</RouterLink>
      </div>
    </header>

    <main class="main">
      <RouterView />
    </main>

    <footer class="site-foot">
      <div class="container">
        <p class="disclaimer">
          本结果为基于公开政策的估算，不构成任何参保或投资建议，实际待遇以退休时参保地社会保险经办机构核定为准。
        </p>
        <p class="foot-meta">
          <span>第三方估算工具，与社保经办机构无关</span>
          <span class="dot" aria-hidden="true">·</span>
          <RouterLink to="/policy">政策与算法</RouterLink>
          <span class="dot" aria-hidden="true">·</span>
          <RouterLink to="/about">数据来源与隐私</RouterLink>
        </p>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.site-head {
  position: sticky;
  top: 0;
  z-index: 20;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: saturate(1.6) blur(8px);
  border-bottom: 1px solid var(--line);
}

.head-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: 58px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  color: inherit;
  text-decoration: none;
}

.brand:hover {
  text-decoration: none;
}

.brand-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: var(--accent);
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  flex-shrink: 0;
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}

.brand-text strong {
  font-size: var(--fs-base);
  font-weight: 600;
  letter-spacing: -0.01em;
}

.brand-sub {
  font-size: 11px;
  color: var(--ink-3);
}

.head-cta {
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--accent);
  white-space: nowrap;
}

.main {
  flex: 1;
  padding: var(--space-4) 0 var(--space-7);
}

.site-foot {
  border-top: 1px solid var(--line);
  background: var(--surface);
  padding: var(--space-5) 0 var(--space-6);
}

.disclaimer {
  font-size: var(--fs-xs);
  line-height: 1.65;
  color: var(--ink-3);
}

.foot-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

.dot {
  opacity: 0.5;
}
</style>
