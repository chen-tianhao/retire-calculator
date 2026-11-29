import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: { port: 5173, strictPort: false },
  build: {
    outDir: 'dist',
    // 数据文件在 public/data，构建时原样拷贝，不进 bundle
    assetsInlineLimit: 0,
  },
});
