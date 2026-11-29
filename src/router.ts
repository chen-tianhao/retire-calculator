import { createRouter, createWebHistory } from 'vue-router';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('./pages/Home.vue') },
    { path: '/input', name: 'input', component: () => import('./pages/Input.vue') },
    { path: '/result', name: 'result', component: () => import('./pages/Result.vue') },
    { path: '/policy', name: 'policy', component: () => import('./pages/Policy.vue') },
    { path: '/about', name: 'about', component: () => import('./pages/About.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior(_to, _from, saved) {
    return saved ?? { top: 0 };
  },
});
