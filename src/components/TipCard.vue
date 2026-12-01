<script setup lang="ts">
/**
 * 打赏卡（可选，完全自愿）
 *
 * 位置：结果页底部、数据来源页尾部——用户刚获得价值的地方，不弹不抢。
 * 移动端长按识别：用 <img> 原生标签（非 CSS 背景图），并显式放开
 * -webkit-touch-callout，微信/浏览器长按菜单里的「识别二维码」「保存图片」才可用。
 */
</script>

<template>
  <section class="tip-card no-print">
    <h2 class="tip-title">觉得这个工具对你有帮助？</h2>
    <p class="tip-sub">如果它帮你把养老金算清楚了，可以请作者喝杯茶。完全自愿，金额随意。</p>

    <div class="tip-qr">
      <figure class="qr-item">
        <img
          class="qr-img"
          src="/images/wx.png"
          alt="微信支付收款码"
          width="795"
          height="1080"
          loading="lazy"
        />
        <figcaption>微信</figcaption>
      </figure>
      <figure class="qr-item">
        <img
          class="qr-img"
          src="/images/zfb.jpg"
          alt="支付宝收款码"
          width="535"
          height="670"
          loading="lazy"
        />
        <figcaption>支付宝</figcaption>
      </figure>
    </div>

    <p class="tip-hint">手机上长按二维码可识别或保存；电脑上用微信 / 支付宝扫一扫。</p>
  </section>
</template>

<style scoped>
.tip-card {
  margin-top: var(--space-4);
  padding: 18px 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  text-align: center;
}

.tip-title {
  margin: 0;
  font-size: var(--fs-base);
  font-weight: 600;
  color: var(--ink);
}

.tip-sub {
  margin: 6px auto 14px;
  max-width: 26em;
  font-size: var(--fs-sm);
  line-height: 1.65;
  color: var(--ink-2);
}

.tip-qr {
  display: flex;
  justify-content: center;
  gap: 18px;
}

.qr-item {
  margin: 0;
  width: 132px;
}

.qr-img {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 10px;
  border: 1px solid var(--line);
  box-shadow: var(--shadow-sm, 0 1px 3px rgba(0, 0, 0, 0.08));
  /* 关键：放开 iOS 长按菜单（识别二维码 / 保存图片），不能设为 none */
  -webkit-touch-callout: default;
  user-select: none;
  -webkit-user-select: none;
}

.qr-item figcaption {
  margin-top: 6px;
  font-size: var(--fs-xs);
  color: var(--ink-3);
}

.tip-hint {
  margin: 12px 0 0;
  font-size: var(--fs-xs);
  line-height: 1.6;
  color: var(--ink-3);
}
</style>
