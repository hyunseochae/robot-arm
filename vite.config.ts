import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// base 를 상대 경로로 두어 Vercel(루트)과 GitHub Pages(/repo-name/ 하위) 모두에서 그대로 동작한다.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 1800,
  },
  // 손 추론 워커는 MediaPipe 로더를 동적 import 하므로 ES 모듈 포맷으로 번들한다
  worker: {
    format: 'es',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
