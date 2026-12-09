// 토스트 / 결과 카드 / 도움말 · 리더보드 모달.
import { useEffect, useRef, type ReactNode } from 'react';
import { formatTime } from '../lib/records';
import { STAGES, nextStage, type StageId } from '../sim/stages';
import { useAppStore } from '../store';
import { GRADE_COLOR } from './Header';
import { CameraIcon, CloseIcon, KeyboardIcon } from './icons';

// ───────────────────────── 토스트 (EC-01 등) ─────────────────────────

const TOAST_COLOR = { info: '#38BDF8', warn: '#FBBF24', success: '#10B981' } as const;

export function Toasts() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-[68px] z-40 flex flex-col items-center gap-2"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismiss(t.id)}
          className="hud-panel anim-toast pointer-events-auto flex items-center gap-2.5 px-3.5 py-2 text-left text-[13px] font-medium text-slate-100 shadow-lg"
          style={{ borderColor: `${TOAST_COLOR[t.tone]}80` }}
        >
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TOAST_COLOR[t.tone] }} />
          {t.text}
        </button>
      ))}
    </div>
  );
}

// ───────────────────────── 클리어 / 실패 결과 ─────────────────────────

export function ResultOverlay() {
  const status = useAppStore((s) => s.status);
  const stageId = useAppStore((s) => s.stageId);
  const result = useAppStore((s) => s.lastResult);
  const reset = useAppStore((s) => s.reset);
  const selectStage = useAppStore((s) => s.selectStage);
  const setRecordsOpen = useAppStore((s) => s.setRecordsOpen);

  if (status !== 'cleared' && status !== 'failed') return null;
  const def = STAGES[stageId];
  const next = nextStage(stageId);

  const btn =
    'flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-semibold transition-colors';

  return (
    <div className="pointer-events-none absolute inset-x-0 top-[92px] z-20 flex justify-center px-4">
      <div
        className="hud-panel anim-pop pointer-events-auto w-[380px] max-w-full p-5 text-center shadow-2xl"
        style={{ borderColor: status === 'cleared' ? 'rgba(16,185,129,0.6)' : 'rgba(239,68,68,0.6)' }}
        role="dialog"
        aria-label={status === 'cleared' ? '스테이지 클리어' : '시간 초과'}
      >
        {status === 'cleared' && result ? (
          <>
            <div className="hud-label !text-go">{def.label} · Stage Clear</div>
            <div className="mt-2 flex items-center justify-center gap-5">
              <div>
                <div className="num text-[40px] font-bold leading-none text-white">
                  {formatTime(result.time)}
                </div>
                <div className="mt-1.5 text-[12px] text-slate-400">
                  {result.isBest ? (
                    <span className="font-semibold text-amber-300">
                      NEW BEST
                      {result.previousBest !== undefined &&
                        ` · 이전 ${formatTime(result.previousBest)}`}
                    </span>
                  ) : (
                    <>
                      최고 기록 {result.previousBest !== undefined ? formatTime(result.previousBest) : '-'}
                      {result.rank > 0 && ` · 이번 기록 ${result.rank}위`}
                    </>
                  )}
                </div>
              </div>
              <div
                className="num flex h-[68px] w-[68px] items-center justify-center rounded-xl text-[40px] font-extrabold"
                style={{
                  color: GRADE_COLOR[result.grade],
                  background: `${GRADE_COLOR[result.grade]}1A`,
                  boxShadow: `inset 0 0 0 2px ${GRADE_COLOR[result.grade]}`,
                }}
                aria-label={`등급 ${result.grade}`}
              >
                {result.grade}
              </div>
            </div>
            <div className="mt-1 text-[11.5px] text-slate-500">
              {result.mode === 'webcam' ? '웹캠 제어' : '키보드 제어'}로 클리어
            </div>
          </>
        ) : (
          <>
            <div className="hud-label !text-red-400">{def.label} · Time Over</div>
            <div className="mt-2 text-[22px] font-bold text-white">제한 시간을 초과했습니다</div>
            <p className="mt-1 text-[13px] text-slate-400">
              {def.timeLimit}초 안에 모든 큐브를 같은 색 트레이에 넣어야 합니다.
            </p>
          </>
        )}

        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className={`${btn} border-line text-slate-200 hover:border-slate-400`}
          >
            다시 도전 <kbd>R</kbd>
          </button>
          {status === 'cleared' && next && (
            <button
              type="button"
              onClick={() => selectStage(next)}
              className={`${btn} border-accent bg-accent text-ink hover:brightness-110`}
            >
              다음: {STAGES[next].label} <kbd>Enter</kbd>
            </button>
          )}
          {status === 'cleared' && (
            <button
              type="button"
              onClick={() => setRecordsOpen(true)}
              className={`${btn} border-line text-slate-200 hover:border-slate-400`}
            >
              기록 보기
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── 모달 공통 ─────────────────────────

function Modal({
  title,
  label,
  onClose,
  children,
  width = 720,
}: {
  title: string;
  label: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
  }, []);
  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-[rgba(2,6,23,0.72)] p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="hud-panel anim-pop flex max-h-full flex-col overflow-hidden !bg-[rgba(15,23,42,0.96)] shadow-2xl outline-none"
        style={{ width, maxWidth: '100%' }}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div>
            <div className="hud-label">{label}</div>
            <h2 className="mt-0.5 text-[18px] font-bold text-white">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-line text-slate-400 hover:border-slate-500 hover:text-white"
            aria-label="닫기"
          >
            <CloseIcon />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

// ───────────────────────── 도움말 (제스처 가이드) ─────────────────────────

function GuideRow({ lead, children }: { lead: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 py-1.5">
      <span className="flex w-[112px] shrink-0 flex-wrap gap-1 pt-px">{lead}</span>
      <span className="text-[13px] leading-relaxed text-slate-300">{children}</span>
    </li>
  );
}

const Tag = ({ children }: { children: ReactNode }) => (
  <span className="rounded border border-line bg-surface px-1.5 py-px text-[11.5px] font-semibold text-slate-200">
    {children}
  </span>
);

export function HelpModal() {
  const open = useAppStore((s) => s.helpOpen);
  const introSeen = useAppStore((s) => s.introSeen);
  const setHelpOpen = useAppStore((s) => s.setHelpOpen);
  const setControlMode = useAppStore((s) => s.setControlMode);
  if (!open) return null;

  const start = (mode: 'webcam' | 'keyboard') => {
    setHelpOpen(false);
    void setControlMode(mode);
  };

  return (
    <Modal
      title={introSeen ? '조작 가이드' : 'HandTwin 에 오신 것을 환영합니다'}
      label="Web-based Vision-to-Robot Teleoperation"
      onClose={() => setHelpOpen(false)}
    >
      <p className="text-[13.5px] leading-relaxed text-slate-300">
        웹캠에 비친 손의 3D 관절 좌표를 실시간으로 추출해 가상 로봇 암을 원격 조종합니다. 손의 위치가
        그리퍼의 목표 좌표가 되고, 역기구학(IK) 솔버가 관절 각도를 계산합니다. 모든 연산은 브라우저
        안에서만 이루어지며 영상은 어디로도 전송되지 않습니다.
      </p>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-line bg-ink/50 p-3.5">
          <div className="flex items-center gap-2 text-[14px] font-bold text-white">
            <CameraIcon className="text-accent" /> 웹캠 제스처
          </div>
          <ul className="mt-1.5">
            <GuideRow lead={<Tag>손 이동</Tag>}>
              손바닥을 카메라에 보이고 <b className="text-white">좌우 · 상하</b>로 움직이면 그리퍼가
              따라옵니다.
            </GuideRow>
            <GuideRow lead={<Tag>앞 · 뒤</Tag>}>
              손을 <b className="text-white">화면 쪽으로 밀면</b> 그리퍼가 안쪽으로, 몸 쪽으로 당기면
              앞쪽으로 움직입니다.
            </GuideRow>
            <GuideRow lead={<Tag>핀치</Tag>}>
              <b className="text-white">엄지와 검지를 맞대면</b> 집기, 떼면 놓기. 블록이 밝게 빛날 때
              집으세요.
            </GuideRow>
            <GuideRow lead={<Tag>손 이탈</Tag>}>
              손이 화면 밖으로 나가도 로봇은 마지막 위치와 그리퍼 상태를 유지합니다.
            </GuideRow>
          </ul>
        </div>

        <div className="rounded-lg border border-line bg-ink/50 p-3.5">
          <div className="flex items-center gap-2 text-[14px] font-bold text-white">
            <KeyboardIcon className="text-accent" /> 키보드 · 마우스
          </div>
          <ul className="mt-1.5">
            <GuideRow lead={<><kbd>W</kbd><kbd>S</kbd></>}>전 / 후 이동 (Z축)</GuideRow>
            <GuideRow lead={<><kbd>A</kbd><kbd>D</kbd></>}>좌 / 우 이동 (X축)</GuideRow>
            <GuideRow lead={<><kbd>Q</kbd><kbd>E</kbd></>}>상 / 하 이동 (Y축)</GuideRow>
            <GuideRow lead={<kbd>Space</kbd>}>그리퍼 집기 / 놓기 토글</GuideRow>
            <GuideRow lead={<><kbd>Shift</kbd><kbd>R</kbd><kbd>V</kbd></>}>
              정밀 이동 · 스테이지 리셋 · 시점 초기화
            </GuideRow>
            <GuideRow lead={<Tag>마우스</Tag>}>드래그로 시점 회전, 휠로 줌</GuideRow>
          </ul>
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-line bg-ink/50 p-3.5 text-[13px] leading-relaxed text-slate-300">
        <b className="text-white">미션</b> — Stage 1 Pick &amp; Place → Stage 2 2단 적재 → Stage 3 60초
        컬러 분류. 첫 핀치(또는 Space)와 함께 타이머가 시작되고, 클리어 시간에 따라{' '}
        <b style={{ color: GRADE_COLOR.S }}>S</b> / <b style={{ color: GRADE_COLOR.A }}>A</b> /{' '}
        <b style={{ color: GRADE_COLOR.B }}>B</b> 등급이 기록됩니다. 바닥의 링은 그리퍼 바로 아래 지점을
        표시해 깊이 가늠을 돕습니다.
      </div>

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => start('keyboard')}
          className="flex h-10 items-center gap-2 rounded-lg border border-line px-4 text-[13.5px] font-semibold text-slate-200 hover:border-slate-400"
        >
          <KeyboardIcon /> 키보드로 시작
        </button>
        <button
          type="button"
          onClick={() => start('webcam')}
          className="flex h-10 items-center gap-2 rounded-lg border border-accent bg-accent px-4 text-[13.5px] font-bold text-ink hover:brightness-110"
        >
          <CameraIcon /> 웹캠으로 시작
        </button>
      </div>
    </Modal>
  );
}

// ───────────────────────── 로컬 리더보드 ─────────────────────────

const RANKED: StageId[] = ['stage1', 'stage2', 'stage3'];

export function RecordsModal() {
  const open = useAppStore((s) => s.recordsOpen);
  const records = useAppStore((s) => s.records);
  const setRecordsOpen = useAppStore((s) => s.setRecordsOpen);
  const clearAllRecords = useAppStore((s) => s.clearAllRecords);
  if (!open) return null;

  const hasAny = RANKED.some((id) => (records[id]?.length ?? 0) > 0);
  const date = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? '-'
      : `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  };

  return (
    <Modal title="로컬 리더보드" label="Best Times · 이 브라우저에 저장됨" onClose={() => setRecordsOpen(false)}>
      <div className="grid gap-3 md:grid-cols-3">
        {RANKED.map((id) => {
          const list = records[id] ?? [];
          const def = STAGES[id];
          return (
            <div key={id} className="rounded-lg border border-line bg-ink/50 p-3">
              <div className="text-[13.5px] font-bold text-white">{def.title}</div>
              {def.grades && (
                <div className="num mt-0.5 text-[10.5px] text-slate-500">
                  S ≤{def.grades.S}s · A ≤{def.grades.A}s
                </div>
              )}
              <ol className="mt-2 space-y-1">
                {Array.from({ length: 5 }, (_, i) => {
                  const e = list[i];
                  return (
                    <li
                      key={i}
                      className="flex items-center gap-2 rounded px-1.5 py-1 text-[12.5px]"
                      style={{ background: i === 0 && e ? 'rgba(249,115,22,0.08)' : undefined }}
                    >
                      <span className="num w-4 text-slate-500">{i + 1}</span>
                      {e ? (
                        <>
                          <span className="num flex-1 font-semibold text-slate-100">
                            {formatTime(e.time)}
                          </span>
                          <span className="num w-4 text-center font-bold" style={{ color: GRADE_COLOR[e.grade] }}>
                            {e.grade}
                          </span>
                          <span className="text-slate-500" title={e.mode === 'webcam' ? '웹캠 제어' : '키보드 제어'}>
                            {e.mode === 'webcam' ? <CameraIcon width={13} height={13} /> : <KeyboardIcon width={13} height={13} />}
                          </span>
                          <span className="num w-9 text-right text-[11px] text-slate-500">{date(e.date)}</span>
                        </>
                      ) : (
                        <span className="num flex-1 text-slate-600">--:--.-</span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex items-center justify-between">
        <span className="text-[12px] text-slate-500">
          기록은 0.1초 단위로 측정되며 스테이지별 상위 5개가 보관됩니다.
        </span>
        <button
          type="button"
          disabled={!hasAny}
          onClick={() => {
            if (window.confirm('저장된 모든 기록을 삭제할까요?')) clearAllRecords();
          }}
          className="h-8 rounded-md border border-line px-3 text-[12px] font-semibold text-slate-300 hover:border-red-400 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          기록 초기화
        </button>
      </div>
    </Modal>
  );
}
