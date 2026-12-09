// 100vw × 100vh 단일 뷰포트 레이아웃 (PRD 5.2)
import { useKeyboardControls } from './input/useKeyboardControls';
import { Scene } from './scene/Scene';
import { Header } from './ui/Header';
import { MissionPanel, TelemetryPanel } from './ui/HudPanels';
import { HelpModal, RecordsModal, ResultOverlay, Toasts } from './ui/Overlays';
import { SettingsPanel } from './ui/SettingsPanel';
import { WebcamPip } from './ui/WebcamPip';

export default function App() {
  useKeyboardControls();

  return (
    <div className="relative h-screen w-screen select-none overflow-hidden bg-ink text-slate-200">
      <Header />

      {/* 중앙 메인 3D 캔버스 */}
      <main className="absolute inset-x-0 bottom-0 top-14">
        <Scene />
      </main>

      {/* 좌측 상단: Mission & Telemetry HUD */}
      <aside className="pointer-events-none absolute left-4 top-[72px] z-10 flex w-[300px] flex-col gap-3">
        <div className="pointer-events-auto">
          <MissionPanel />
        </div>
        <div className="pointer-events-auto">
          <TelemetryPanel />
        </div>
      </aside>

      {/* 좌측 하단: 감도 슬라이더 */}
      <div className="absolute bottom-4 left-4 z-10">
        <SettingsPanel />
      </div>

      {/* 우측 하단: 웹캠 PiP */}
      <div className="absolute bottom-4 right-4 z-10">
        <WebcamPip />
      </div>

      <div className="hud-label pointer-events-none absolute bottom-4 left-1/2 z-10 hidden -translate-x-1/2 !text-[10px] !text-slate-500 lg:block">
        마우스 드래그: 시점 회전 · 휠: 줌
      </div>

      <ResultOverlay />
      <Toasts />
      <HelpModal />
      <RecordsModal />
    </div>
  );
}
