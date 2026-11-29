import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router';
import './styles/main.css';

createApp(App).use(router).mount('#app');

/**
 * 只在生产环境注册 Service Worker。
 * 开发时不注册，否则改代码后会被旧缓存挡住，排查成本远大于收益。
 */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .catch(() => {
        // 注册失败不影响主流程，静默处理
      });
  });
}
