import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource-variable/jetbrains-mono';
import './index.css';
import App from './App';

// 개발 모드 전용 디버그 핸들 — 콘솔에서 __handtwin.sim 등으로 상태를 들여다볼 수 있다
if (import.meta.env.DEV) {
  void Promise.all([import('./sim'), import('./input/handTracker'), import('./store')]).then(
    ([{ sim }, { handTracker }, { useAppStore }]) => {
      (window as unknown as Record<string, unknown>).__handtwin = { sim, handTracker, useAppStore };
    },
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
