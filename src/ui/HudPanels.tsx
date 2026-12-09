// 좌측 상단 Mission & Telemetry HUD.
import { bestOf, formatTime } from '../lib/records';
import type { GripperState, MissionStatus } from '../sim/simulation';
import { STAGES } from '../sim/stages';
import { useAppStore } from '../store';
import { GRADE_COLOR } from './Header';

const STATUS_CHIP: Record<MissionStatus, { label: string; color: string; blink?: boolean }> = {
  free: { label: 'FREE PLAY', color: '#38BDF8' },
  ready: { label: 'READY', color: '#94A3B8' },
  running: { label: 'RUNNING', color: '#F97316', blink: true },
  cleared: { label: 'CLEAR', color: '#10B981' },
  failed: { label: 'TIME OVER', color: '#EF4444' },
};

const PROGRESS_LABEL: Record<string, string> = {
  stage1: '목표 존 배치',
  stage2: '적재 단계',
  stage3: '분류 완료',
};

function Chip({ label, color, blink }: { label: string; color: string; blink?: boolean }) {
  return (
    <span
      className="num inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[10.5px] font-bold tracking-wider"
      style={{ color, background: `${color}1F`, boxShadow: `inset 0 0 0 1px ${color}59` }}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${blink ? 'anim-blink' : ''}`}
        style={{ background: color }}
      />
      {label}
    </span>
  );
}

export function MissionPanel() {
  const stageId = useAppStore((s) => s.stageId);
  const status = useAppStore((s) => s.status);
  const elapsed = useAppStore((s) => s.elapsed);
  const holdProgress = useAppStore((s) => s.holdProgress);
  const done = useAppStore((s) => s.done);
  const total = useAppStore((s) => s.total);
  const records = useAppStore((s) => s.records);
  const controlMode = useAppStore((s) => s.controlMode);

  const def = STAGES[stageId];
  const best = bestOf(records, stageId);
  const chip = STATUS_CHIP[status];
  const isMission = stageId !== 'sandbox';
  const remaining = def.timeLimit !== undefined ? Math.max(0, def.timeLimit - elapsed) : null;
  const urgent = remaining !== null && remaining <= 10 && status === 'running';

  return (
    <section className="hud-panel p-3.5" aria-label="미션">
      <div className="flex items-center justify-between">
        <span className="hud-label">Mission · {def.label}</span>
        <Chip {...chip} />
      </div>
      <h2 className="mt-2 text-[15px] font-bold leading-snug text-white">{def.title}</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-slate-300">{def.objective}</p>

      {isMission ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-md border border-line bg-ink/50 px-2.5 py-1.5">
              <div className="hud-label !text-[9.5px]">Time</div>
              <div
                className="num text-[22px] font-semibold leading-tight"
                style={{ color: urgent ? '#EF4444' : status === 'cleared' ? '#10B981' : '#F8FAFC' }}
              >
                {formatTime(elapsed)}
              </div>
            </div>
            <div className="rounded-md border border-line bg-ink/50 px-2.5 py-1.5">
              <div className="hud-label flex items-center justify-between !text-[9.5px]">
                Best
                {best && (
                  <span className="num font-bold" style={{ color: GRADE_COLOR[best.grade] }}>
                    {best.grade}
                  </span>
                )}
              </div>
              <div className="num text-[22px] font-semibold leading-tight text-slate-300">
                {best ? formatTime(best.time) : '--:--.-'}
              </div>
            </div>
          </div>

          {/* 제한 시간 바 (Stage 3) */}
          {def.timeLimit !== undefined && remaining !== null && (
            <div className="mt-2.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>남은 시간</span>
                <span className="num" style={{ color: urgent ? '#EF4444' : undefined }}>
                  {remaining.toFixed(1)}s / {def.timeLimit}s
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                <div
                  className="h-full rounded-full transition-[width] duration-100 ease-linear"
                  style={{
                    width: `${(remaining / def.timeLimit) * 100}%`,
                    background: urgent ? '#EF4444' : '#F97316',
                  }}
                />
              </div>
            </div>
          )}

          {/* 진행도 + 클리어 조건 유지 게이지 */}
          <div className="mt-2.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>{PROGRESS_LABEL[stageId]}</span>
              <span className="num text-slate-200">
                {done} / {total}
              </span>
            </div>
            <div className="mt-1 flex gap-1">
              {Array.from({ length: total }, (_, i) => (
                <div
                  key={i}
                  className="h-1.5 flex-1 rounded-full transition-colors"
                  style={{ background: i < done ? '#10B981' : '#334155' }}
                />
              ))}
            </div>
            {def.holdTime >= 1 && (
              <div className="mt-2">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>정지 유지 {def.holdTime.toFixed(1)}초</span>
                  <span className="num text-slate-200">{Math.round(holdProgress * 100)}%</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                  <div
                    className="h-full rounded-full bg-go transition-[width] duration-100 ease-linear"
                    style={{ width: `${holdProgress * 100}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2 text-[11px] text-slate-400">
            {status === 'ready' ? (
              <span className="text-slate-300">
                그리퍼를 닫으면({controlMode === 'webcam' ? '핀치' : 'Space'}) 타이머가 시작됩니다
              </span>
            ) : (
              <span>등급 기준</span>
            )}
            {def.grades && status !== 'ready' && (
              <span className="num">
                <b style={{ color: GRADE_COLOR.S }}>S</b> ≤{def.grades.S}s ·{' '}
                <b style={{ color: GRADE_COLOR.A }}>A</b> ≤{def.grades.A}s ·{' '}
                <b style={{ color: GRADE_COLOR.B }}>B</b> 클리어
              </span>
            )}
          </div>
        </>
      ) : (
        <div className="mt-2.5 border-t border-line pt-2 text-[11.5px] leading-relaxed text-slate-400">
          블록이 밝게 빛날 때 그리퍼를 닫으면 집을 수 있습니다. 바닥의 링은 그리퍼가 놓일 지점입니다.
        </div>
      )}
    </section>
  );
}

function Gauge({ value, min, max }: { value: number; min: number; max: number }) {
  const t = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const zero = Math.min(1, Math.max(0, (0 - min) / (max - min)));
  return (
    <div className="relative h-1 w-[72px] rounded-full bg-line">
      <div className="absolute top-[-2px] h-2 w-px bg-slate-500" style={{ left: `${zero * 100}%` }} />
      <div
        className="absolute top-[-2.5px] h-[9px] w-[3px] -translate-x-1/2 rounded-sm bg-accent"
        style={{ left: `${t * 100}%` }}
      />
    </div>
  );
}

const deg = (v: number) => `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(1)}°`;
const coord = (v: number) => {
  const r = Math.abs(v) < 0.005 ? 0 : v;
  return `${r < 0 ? '-' : ' '}${Math.abs(r).toFixed(2)}`;
};

const GRIPPER_CHIP: Record<GripperState, { color: string; filled: boolean }> = {
  OPEN: { color: '#38BDF8', filled: false },
  CLOSED: { color: '#F97316', filled: false },
  GRASPED: { color: '#F97316', filled: true },
};

export function TelemetryPanel() {
  const t = useAppStore((s) => s.telemetry);
  const grip = GRIPPER_CHIP[t.gripper];

  const row = (label: string, value: number, min: number, max: number) => (
    <div className="flex items-center justify-between gap-2 py-[3px]">
      <span className="text-[12.5px] text-slate-300">{label}</span>
      <div className="flex items-center gap-2.5">
        <Gauge value={value} min={min} max={max} />
        <span className="num w-[62px] text-right text-[13px] font-medium text-slate-100">
          {deg(value)}
        </span>
      </div>
    </div>
  );

  return (
    <section className="hud-panel p-3.5" aria-label="텔레메트리">
      <div className="flex items-center justify-between">
        <span className="hud-label">Telemetry · 실시간 로봇 상태</span>
        {t.limited && (
          <span
            className="num rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-amber-300"
            style={{ background: 'rgba(251,191,36,0.12)', boxShadow: 'inset 0 0 0 1px rgba(251,191,36,0.4)' }}
            title="작업 반경 또는 바닥 한계에 닿아 목표 좌표가 보정되고 있습니다"
          >
            LIMIT
          </span>
        )}
      </div>
      <div className="mt-2">
        {row('Base (Yaw)', t.yaw, -180, 180)}
        {row('Shoulder', t.shoulder, -20, 120)}
        {row('Elbow', t.elbow, -170, 0)}
        <div className="flex items-center justify-between gap-2 py-[3px]">
          <span className="text-[12.5px] text-slate-300">Target XYZ</span>
          <span className="num whitespace-pre text-[13px] font-medium text-slate-100">
            ({coord(t.x)}, {coord(t.y)}, {coord(t.z)})
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 py-[3px]">
          <span className="text-[12.5px] text-slate-300">Gripper</span>
          <span
            className="num rounded px-2 py-0.5 text-[11.5px] font-bold tracking-wider"
            style={{
              color: grip.filled ? '#0F172A' : grip.color,
              background: grip.filled ? grip.color : `${grip.color}1F`,
              boxShadow: `inset 0 0 0 1px ${grip.color}80`,
            }}
          >
            [ {t.gripper} ]
          </span>
        </div>
      </div>
    </section>
  );
}
