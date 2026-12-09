// 좌측 하단 설정 패널 — EC-05 감도(Smoothing Factor) 슬라이더 + 깊이 보정.
import type { CSSProperties } from 'react';
import { HAND } from '../config';
import { useAppStore } from '../store';
import { ViewIcon } from './icons';

export function SettingsPanel() {
  const smoothing = useAppStore((s) => s.smoothing);
  const setSmoothing = useAppStore((s) => s.setSmoothing);
  const invertDepth = useAppStore((s) => s.invertDepth);
  const setInvertDepth = useAppStore((s) => s.setInvertDepth);
  const calibrateDepth = useAppStore((s) => s.calibrateDepth);
  const resetView = useAppStore((s) => s.resetView);
  const controlMode = useAppStore((s) => s.controlMode);
  const webcam = controlMode === 'webcam';

  const fill =
    ((smoothing - HAND.smoothingMin) / (HAND.smoothingMax - HAND.smoothingMin)) * 100;

  return (
    <section className="hud-panel w-[300px] p-3.5" aria-label="설정">
      <div className="flex items-center justify-between">
        <label htmlFor="smoothing" className="hud-label">
          감도 · Smoothing Factor
        </label>
        <span className="num text-[13px] font-semibold text-accent">{smoothing.toFixed(2)}</span>
      </div>
      <input
        id="smoothing"
        className="slider mt-2.5"
        type="range"
        min={HAND.smoothingMin}
        max={HAND.smoothingMax}
        step={0.01}
        value={smoothing}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        onChange={(e) => setSmoothing(Number(e.target.value))}
        onPointerUp={(e) => e.currentTarget.blur()}
        aria-label="손 떨림 스무딩 감도"
      />
      <div className="mt-1.5 flex justify-between text-[11px] text-slate-400">
        <span>안정 (떨림 억제)</span>
        <span>민감 (빠른 반응)</span>
      </div>
      {!webcam && (
        <p className="mt-1.5 text-[11px] leading-snug text-slate-500">
          웹캠 제어에서 손 좌표 필터에 적용됩니다.
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
        {webcam && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                calibrateDepth();
              }}
              className="h-7 rounded-md border border-line px-2 text-[11.5px] font-semibold text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
              title="지금 손의 거리를 작업 구역 깊이로 맞춥니다"
            >
              깊이 영점 보정
            </button>
            <label className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-line px-2 text-[11.5px] font-semibold text-slate-300">
              <input
                type="checkbox"
                checked={invertDepth}
                onChange={(e) => {
                  setInvertDepth(e.target.checked);
                  e.currentTarget.blur();
                }}
                className="accent-[#F97316]"
              />
              깊이 반전
            </label>
          </>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            resetView();
          }}
          className="flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-[11.5px] font-semibold text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
          title="카메라 시점을 기본값으로"
        >
          <ViewIcon width={13} height={13} />
          시점 초기화 <kbd>V</kbd>
        </button>
      </div>
    </section>
  );
}
