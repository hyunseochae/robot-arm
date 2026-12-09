// 우측 하단 웹캠 PiP 모니터 (240×180): 좌우 반전 영상 + 21-랜드마크 스켈레톤 + 인식 상태 배지.
import { useEffect, useRef } from 'react';
import { HAND } from '../config';
import { handTracker, type TrackerStatus } from '../input/handTracker';
import { useAppStore } from '../store';

const W = 240;
const H = 180;

const CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const BADGE: Record<TrackerStatus, { label: string; color: string; blink?: boolean }> = {
  off: { label: 'CAMERA OFF', color: '#64748B' },
  starting: { label: 'LOADING', color: '#38BDF8', blink: true },
  'no-hand': { label: 'NO HAND', color: '#FBBF24', blink: true },
  tracking: { label: 'TRACKING', color: '#10B981' },
  pinched: { label: 'PINCHED', color: '#F97316' },
};

function KeyboardGuide() {
  const row = (keys: string[], text: string) => (
    <div className="flex items-center justify-between gap-2">
      <span className="flex gap-1">
        {keys.map((k) => (
          <kbd key={k}>{k}</kbd>
        ))}
      </span>
      <span className="text-[11.5px] text-slate-300">{text}</span>
    </div>
  );
  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-[7px] px-3.5">
      <div className="hud-label mb-0.5">Keyboard Control</div>
      {row(['W', 'S'], '전 / 후 (Z축)')}
      {row(['A', 'D'], '좌 / 우 (X축)')}
      {row(['Q', 'E'], '상 / 하 (Y축)')}
      {row(['Space'], '집기 / 놓기')}
      {row(['Shift'], '정밀 이동')}
    </div>
  );
}

export function WebcamPip() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const distRef = useRef<HTMLSpanElement>(null);
  const handStatus = useAppStore((s) => s.handStatus);
  const controlMode = useAppStore((s) => s.controlMode);
  const webcam = controlMode === 'webcam';
  const badge = BADGE[handStatus];
  const pinched = webcam && handStatus === 'pinched';

  useEffect(() => {
    handTracker.attachVideo(videoRef.current);
    return () => handTracker.attachVideo(null);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let lastText = 0;

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const video = videoRef.current;
      const hands = handTracker.hands;
      if (!video || !handTracker.active) return;

      // object-fit: cover 와 같은 매핑 (카메라가 4:3 이 아닐 때 스켈레톤이 어긋나지 않게)
      const vw = video.videoWidth || 640;
      const vh = video.videoHeight || 480;
      const scale = Math.max(W / vw, H / vh);
      const ox = (W - vw * scale) / 2;
      const oy = (H - vh * scale) / 2;
      const px = (x: number) => x * vw * scale + ox;
      const py = (y: number) => y * vh * scale + oy;

      // 작업 공간 전체로 매핑되는 유효 영역
      ctx.strokeStyle = 'rgba(148,163,184,0.5)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      // 캔버스가 CSS 로 좌우 반전되므로 원본 좌표계 기준으로 그린다
      const ax0 = px(1 - HAND.activeX[1]);
      const ax1 = px(1 - HAND.activeX[0]);
      ctx.strokeRect(ax0, py(HAND.activeY[0]), ax1 - ax0, py(HAND.activeY[1]) - py(HAND.activeY[0]));
      ctx.setLineDash([]);

      hands.forEach((hand, index) => {
        const primary = index === handTracker.primaryIndex;
        const isPinched = primary && handTracker.sample.pinched;
        // EC-03: Primary 가 아닌 손은 흐리게 표시해 무시되고 있음을 보여 준다
        ctx.globalAlpha = primary ? 1 : 0.35;
        ctx.strokeStyle = primary ? (isPinched ? '#F97316' : '#E2E8F0') : '#94A3B8';
        ctx.lineWidth = primary ? 2 : 1.5;
        ctx.beginPath();
        for (const [a, b] of CONNECTIONS) {
          ctx.moveTo(px(hand[a].x), py(hand[a].y));
          ctx.lineTo(px(hand[b].x), py(hand[b].y));
        }
        ctx.stroke();

        ctx.fillStyle = primary ? '#10B981' : '#94A3B8';
        for (let i = 0; i < hand.length; i++) {
          const tip = i === 4 || i === 8;
          ctx.beginPath();
          ctx.arc(px(hand[i].x), py(hand[i].y), tip && primary ? 3.6 : 2.2, 0, Math.PI * 2);
          if (tip && primary) ctx.fillStyle = '#F97316';
          ctx.fill();
          if (tip && primary) ctx.fillStyle = '#10B981';
        }

        if (primary) {
          // 엄지–검지 핀치 거리 선
          ctx.strokeStyle = isPinched ? '#F97316' : 'rgba(249,115,22,0.55)';
          ctx.lineWidth = isPinched ? 3 : 1.5;
          ctx.setLineDash(isPinched ? [] : [3, 3]);
          ctx.beginPath();
          ctx.moveTo(px(hand[4].x), py(hand[4].y));
          ctx.lineTo(px(hand[8].x), py(hand[8].y));
          ctx.stroke();
          ctx.setLineDash([]);

          // 손바닥 기준점 (손목 0 ↔ 중지 MCP 9 중점) = End-Effector 목표
          const cx = px((hand[0].x + hand[9].x) / 2);
          const cy = py((hand[0].y + hand[9].y) / 2);
          ctx.strokeStyle = '#F97316';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, 6, 0, Math.PI * 2);
          ctx.moveTo(cx - 10, cy);
          ctx.lineTo(cx + 10, cy);
          ctx.moveTo(cx, cy - 10);
          ctx.lineTo(cx, cy + 10);
          ctx.stroke();
        }
      });
      ctx.globalAlpha = 1;

      const now = performance.now();
      if (now - lastText > 200) {
        lastText = now;
        if (fpsRef.current) fpsRef.current.textContent = `${Math.round(handTracker.fps)} FPS`;
        if (distRef.current) {
          distRef.current.textContent = handTracker.sample.present
            ? `d ${handTracker.sample.pinchDistance.toFixed(3)}`
            : 'd -.---';
        }
      }
    };

    const unsubscribe = handTracker.subscribe(draw);
    return () => {
      unsubscribe();
    };
  }, []);

  return (
    <section
      className="relative overflow-hidden rounded-[10px] transition-[border-color,box-shadow] duration-150"
      style={{
        width: W,
        height: H,
        background: 'rgba(15,23,42,0.78)',
        backdropFilter: 'blur(8px)',
        border: `1.5px solid ${pinched ? '#F97316' : '#334155'}`,
        boxShadow: pinched ? '0 0 0 3px rgba(249,115,22,0.25), 0 0 24px rgba(249,115,22,0.35)' : 'none',
      }}
      aria-label="웹캠 모니터"
    >
      <video
        ref={videoRef}
        muted
        playsInline
        className="absolute inset-0 h-full w-full object-cover opacity-80"
        style={{ transform: 'scaleX(-1)', visibility: webcam ? 'visible' : 'hidden' }}
      />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full"
        style={{ transform: 'scaleX(-1)', visibility: webcam ? 'visible' : 'hidden' }}
      />

      {webcam ? (
        <>
          <div className="absolute left-2 top-2 flex items-center gap-1.5 rounded bg-ink/80 px-1.5 py-0.5">
            <span
              className={`h-1.5 w-1.5 rounded-full ${badge.blink ? 'anim-blink' : ''}`}
              style={{ background: badge.color }}
            />
            <span className="num text-[10.5px] font-bold tracking-wider" style={{ color: badge.color }}>
              {badge.label}
            </span>
          </div>
          <span ref={fpsRef} className="num absolute right-2 top-2 rounded bg-ink/80 px-1.5 py-0.5 text-[10px] text-slate-300">
            -- FPS
          </span>
          <span ref={distRef} className="num absolute bottom-2 left-2 rounded bg-ink/80 px-1.5 py-0.5 text-[10px] text-slate-300">
            d -.---
          </span>
          <span className="num absolute bottom-2 right-2 rounded bg-ink/80 px-1.5 py-0.5 text-[10px] text-slate-400">
            집기 &lt; {HAND.pinchClose} · 놓기 &gt; {HAND.pinchOpen}
          </span>
          {handStatus === 'starting' && (
            <div className="absolute inset-0 flex items-center justify-center text-[12px] text-slate-300">
              카메라 · 추론 모델 준비 중…
            </div>
          )}
          {handStatus === 'no-hand' && (
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-[12px] font-medium text-amber-200 drop-shadow">
              손을 화면에 보여 주세요
              <div className="mt-0.5 text-[10.5px] font-normal text-slate-300">로봇은 마지막 위치를 유지합니다</div>
            </div>
          )}
        </>
      ) : (
        <KeyboardGuide />
      )}
    </section>
  );
}
