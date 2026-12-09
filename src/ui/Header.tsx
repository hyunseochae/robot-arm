// 상단 고정 바 (56px): 로고·도움말 / 스테이지 탭 / 제어 모드 토글·리셋.
import type { MouseEvent, ReactNode } from 'react';
import { bestOf } from '../lib/records';
import { STAGES, STAGE_ORDER, type Grade } from '../sim/stages';
import { useAppStore } from '../store';
import {
  CameraIcon,
  CheckIcon,
  HelpIcon,
  KeyboardIcon,
  LogoMark,
  ResetIcon,
  TrophyIcon,
} from './icons';

export const GRADE_COLOR: Record<Grade, string> = {
  S: '#FBBF24',
  A: '#10B981',
  B: '#94A3B8',
};

/** 클릭 후 포커스를 풀어 Space/Enter 가 버튼을 다시 누르지 않게 한다 */
const act = (fn: () => void) => (e: MouseEvent<HTMLButtonElement>) => {
  e.currentTarget.blur();
  fn();
};

function StageTabs() {
  const stageId = useAppStore((s) => s.stageId);
  const records = useAppStore((s) => s.records);
  const selectStage = useAppStore((s) => s.selectStage);

  return (
    <nav className="flex items-center gap-1 rounded-lg border border-line bg-ink/60 p-1" aria-label="스테이지 선택">
      {STAGE_ORDER.map((id) => {
        const active = id === stageId;
        const best = bestOf(records, id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={act(() => selectStage(id))}
            className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold transition-colors ${
              active
                ? 'bg-accent text-ink shadow-[0_0_0_1px_rgba(249,115,22,0.5)]'
                : 'text-slate-300 hover:bg-surface hover:text-white'
            }`}
          >
            {STAGES[id].label}
            {best && (
              <span
                className="num flex h-[18px] items-center gap-0.5 rounded px-1 text-[10.5px] font-bold"
                style={{
                  color: active ? '#0F172A' : GRADE_COLOR[best.grade],
                  background: active ? 'rgba(15,23,42,0.18)' : 'rgba(148,163,184,0.12)',
                }}
                title={`클리어 — 최고 등급 ${best.grade}`}
              >
                <CheckIcon width={11} height={11} strokeWidth={3} />
                {best.grade}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

function ModeToggle() {
  const mode = useAppStore((s) => s.controlMode);
  const setControlMode = useAppStore((s) => s.setControlMode);
  const item = (value: 'webcam' | 'keyboard', label: string, icon: ReactNode) => {
    const active = mode === value;
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={act(() => void setControlMode(value))}
        className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-semibold transition-colors ${
          active
            ? 'bg-accent/15 text-accent shadow-[inset_0_0_0_1px_rgba(249,115,22,0.6)]'
            : 'text-slate-400 hover:text-slate-100'
        }`}
      >
        {icon}
        <span className="hidden lg:inline">{label}</span>
      </button>
    );
  };
  return (
    <div
      className="flex items-center gap-1 rounded-lg border border-line bg-ink/60 p-1"
      role="group"
      aria-label="제어 모드"
    >
      <span className="hud-label hidden pl-1.5 pr-0.5 xl:inline">제어 모드</span>
      {item('webcam', '웹캠 제어', <CameraIcon />)}
      {item('keyboard', '키보드 제어', <KeyboardIcon />)}
    </div>
  );
}

export function Header() {
  const reset = useAppStore((s) => s.reset);
  const setHelpOpen = useAppStore((s) => s.setHelpOpen);
  const setRecordsOpen = useAppStore((s) => s.setRecordsOpen);

  return (
    <header className="absolute inset-x-0 top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-[rgba(15,23,42,0.92)] px-4 backdrop-blur-md">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <LogoMark />
        <div className="leading-tight">
          <div className="text-[15px] font-bold tracking-tight text-white">
            Hand<span className="text-accent">Twin</span>
          </div>
          <div className="hud-label hidden !text-[9px] !tracking-[0.12em] xl:block">
            Vision-to-Robot Teleoperation
          </div>
        </div>
        <button
          type="button"
          onClick={act(() => setHelpOpen(true))}
          className="ml-1 flex h-7 w-7 items-center justify-center rounded-md border border-line text-slate-400 transition-colors hover:border-slate-500 hover:text-white"
          title="도움말 — 제스처 · 키보드 가이드"
          aria-label="도움말 열기"
        >
          <HelpIcon />
        </button>
      </div>

      <StageTabs />

      <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
        <ModeToggle />
        <button
          type="button"
          onClick={act(() => setRecordsOpen(true))}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[12.5px] font-semibold text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
          title="로컬 리더보드"
        >
          <TrophyIcon />
          <span className="hidden lg:inline">기록</span>
        </button>
        <button
          type="button"
          onClick={act(reset)}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[12.5px] font-semibold text-slate-300 transition-colors hover:border-accent hover:text-accent"
          title="오브젝트 위치 · 타이머 초기화"
        >
          <ResetIcon />
          <span className="hidden md:inline">리셋</span>
          <kbd>R</kbd>
        </button>
      </div>
    </header>
  );
}
