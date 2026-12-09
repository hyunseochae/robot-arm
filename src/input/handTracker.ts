// 웹캠 스트림 + MediaPipe Hand Landmarker 래퍼 (FR-01).
// 모든 추론은 브라우저 안에서 실행되며 영상은 어디로도 전송되지 않는다.
import {
  createTrackState,
  emptySample,
  extractSample,
  selectPrimary,
  type HandSample,
  type Landmark,
  type TrackState,
} from './handProcessing';
import { createLandmarkBackend, type DetectResult, type LandmarkBackend } from './landmarkBackend';
import { PerfTuner, type Delegate, type TunerAction } from './perfTuner';

export type TrackerStatus = 'off' | 'starting' | 'no-hand' | 'tracking' | 'pinched';

/** start() 실패 사유 — camera: 웹캠 미연결/권한 거부(EC-01), model: 추론 모델 로드 실패 */
export class TrackerError extends Error {
  readonly reason: 'camera' | 'model';
  readonly detail: unknown;
  constructor(reason: 'camera' | 'model', detail: unknown) {
    super(`hand tracker ${reason} error`);
    this.name = 'TrackerError';
    this.reason = reason;
    this.detail = detail;
  }
}

/**
 * 시작 설정: GPU 추론 · 두 손 감지(EC-03). 이후 PerfTuner 가 실측 성능에 맞춰 조정한다.
 * 문제 해결용으로 URL 파라미터 ?delegate=gpu|cpu, ?hands=1|2 로 고정할 수 있다.
 */
function initialTuning(): { delegate: Delegate; numHands: number; locked: boolean } {
  let delegate: Delegate = 'GPU';
  let numHands = 2;
  let locked = false;
  try {
    const params = new URLSearchParams(window.location.search);
    const d = params.get('delegate')?.toUpperCase();
    if (d === 'GPU' || d === 'CPU') {
      delegate = d;
      locked = true;
    }
    const h = params.get('hands');
    if (h === '1' || h === '2') {
      numHands = Number(h);
      locked = true;
    }
  } catch {
    // window 가 없는 환경 — 기본값 사용
  }
  return { delegate, numHands, locked };
}

class HandTracker {
  /** 최신 제어 신호 — 매 프레임 같은 객체를 갱신한다 */
  readonly sample: HandSample = emptySample();
  /** 감지된 모든 손의 정규화 랜드마크 (PiP 스켈레톤용) */
  hands: Landmark[][] = [];
  primaryIndex = -1;
  /** 초당 추론 횟수 */
  fps = 0;
  /** 최근 추론 1회에 걸린 시간 (ms, 지수 평균) */
  inferMs = 0;
  status: TrackerStatus = 'off';
  onStatus: ((status: TrackerStatus) => void) | null = null;
  /** 사용 중 카메라가 뽑히거나 스트림이 끊겼을 때 */
  onStreamLost: (() => void) | null = null;

  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private backend: LandmarkBackend | null = null;
  private backendPromise: Promise<LandmarkBackend> | null = null;
  private tuner: PerfTuner | null = null;
  private reconfiguring = false;
  private state: TrackState = createTrackState();
  private session = 0;
  private running = false;
  private busy = false;
  private raf = 0;
  private lastVideoTime = -1;
  private lastResultAt = 0;
  private errorStreak = 0;
  private readonly frameListeners = new Set<() => void>();

  get active(): boolean {
    return this.running;
  }

  get videoElement(): HTMLVideoElement | null {
    return this.video;
  }

  /** 추론이 실행되는 위치 (디버그/표시용) */
  get backendKind(): 'worker' | 'main' | null {
    return this.backend?.kind ?? null;
  }

  /** 현재 추론 설정 (적응 결과) */
  get tuning(): { delegate: Delegate; numHands: number; settled: boolean } | null {
    const t = this.tuner;
    return t ? { ...t.config, settled: t.phase === 'settled' } : null;
  }

  /** PiP 의 <video> 요소를 연결한다 */
  attachVideo(el: HTMLVideoElement | null) {
    this.video = el;
    if (el && this.stream && el.srcObject !== this.stream) {
      el.srcObject = this.stream;
      void el.play().catch(() => undefined);
    }
  }

  /** 새 추론 프레임이 처리될 때마다 호출될 콜백 등록 */
  subscribe(listener: () => void): () => void {
    this.frameListeners.add(listener);
    return () => this.frameListeners.delete(listener);
  }

  /** @returns 시작에 성공하면 true, 도중에 stop() 으로 취소되면 false */
  async start(): Promise<boolean> {
    const session = ++this.session;
    this.setStatus('starting');

    // 모델 로드는 카메라 권한 요청과 병렬로 진행
    const backendReady = this.ensureBackend();
    backendReady.catch(() => undefined);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new DOMException('getUserMedia is not available', 'NotSupportedError');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 },
        audio: false,
      });
      if (session !== this.session) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      this.stream = stream;
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (this.stream === stream) {
          this.stop();
          this.onStreamLost?.();
        }
      });
      const video = this.video ?? this.createDetachedVideo();
      video.srcObject = stream;
      await video.play();
    } catch (err) {
      if (session !== this.session) return false;
      this.stop();
      throw new TrackerError('camera', err);
    }

    try {
      this.backend = await backendReady;
    } catch (err) {
      if (session !== this.session) return false;
      this.stop();
      throw new TrackerError('model', err);
    }
    if (session !== this.session) return false;

    this.state = createTrackState();
    this.lastVideoTime = -1;
    this.lastResultAt = performance.now();
    this.errorStreak = 0;
    this.busy = false;
    this.running = true;
    this.setStatus('no-hand');
    this.raf = requestAnimationFrame(this.loop);
    return true;
  }

  stop() {
    this.session++;
    this.running = false;
    this.busy = false;
    cancelAnimationFrame(this.raf);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) this.video.srcObject = null;
    this.sample.present = false;
    this.hands = [];
    this.primaryIndex = -1;
    this.fps = 0;
    this.setStatus('off');
    this.emitFrame();
  }

  private createDetachedVideo(): HTMLVideoElement {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    this.video = video;
    return video;
  }

  private ensureBackend(): Promise<LandmarkBackend> {
    if (!this.backendPromise) {
      const init = initialTuning();
      const other: Delegate = init.delegate === 'GPU' ? 'CPU' : 'GPU';
      this.backendPromise = createLandmarkBackend({
        delegates: [init.delegate, other],
        numHands: init.numHands,
      }).then(
        (backend) => {
          this.tuner = new PerfTuner(
            { delegate: backend.delegate, numHands: init.numHands },
            init.locked,
          );
          return backend;
        },
        (err) => {
          this.backendPromise = null; // 다음 시도에서 다시 로드할 수 있게
          throw err;
        },
      );
    }
    return this.backendPromise;
  }

  private loop = () => {
    if (!this.running) return;
    const video = this.video;
    const backend = this.backend;
    // 추론이 끝나기 전에는 다음 프레임을 보내지 않는다 (항상 최신 프레임만 처리)
    if (
      video &&
      backend &&
      !this.busy &&
      !this.reconfiguring &&
      video.readyState >= 2 &&
      video.currentTime !== this.lastVideoTime
    ) {
      this.lastVideoTime = video.currentTime;
      this.busy = true;
      const session = this.session;
      backend.detect(video, performance.now()).then(
        (result) => {
          if (session !== this.session) return;
          this.busy = false;
          this.errorStreak = 0;
          this.process(result, video);
        },
        (err) => {
          if (session !== this.session) return;
          this.busy = false;
          // 일시적인 추론 오류는 건너뛰되, 계속 실패하면 손을 놓친 것으로 처리한다 (로봇은 Hold)
          this.errorStreak++;
          if (this.errorStreak === 30) console.warn('[HandTwin] hand tracking keeps failing', err);
          if (this.errorStreak >= 5) {
            this.sample.present = false;
            this.setStatus('no-hand');
          }
        },
      );
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private process(result: DetectResult, video: HTMLVideoElement) {
    const now = performance.now();
    const dtMs = Math.min(200, Math.max(1, now - this.lastResultAt));
    this.lastResultAt = now;
    const instFps = 1000 / dtMs;
    this.fps = this.fps === 0 ? instFps : this.fps + 0.1 * (instFps - this.fps);
    this.inferMs =
      this.inferMs === 0 ? result.inferMs : this.inferMs + 0.1 * (result.inferMs - this.inferMs);

    const hands = result.landmarks;
    const aspect = video.videoWidth > 0 ? video.videoWidth / video.videoHeight : 4 / 3;
    const index = selectPrimary(hands, this.state, aspect, dtMs / 1000);
    this.hands = hands;
    this.primaryIndex = index;

    if (index >= 0) {
      extractSample(hands[index], result.worldLandmarks?.[index], aspect, this.state, this.sample);
      this.setStatus(this.sample.pinched ? 'pinched' : 'tracking');
    } else {
      // EC-02: 손이 사라지면 present=false 만 알린다 — 시뮬레이션은 마지막 좌표/그리퍼 상태를 유지
      this.sample.present = false;
      this.setStatus('no-hand');
    }

    if (hands.length > 0 && this.tuner && !this.reconfiguring) {
      const action = this.tuner.push(result.inferMs);
      if (action) this.reconfigure(action);
    }
    this.emitFrame();
  }

  /** PerfTuner 가 요청한 설정으로 랜드마커를 다시 만든다. 그동안(약 1초) 로봇은 마지막 좌표를 유지한다. */
  private reconfigure(action: TunerAction) {
    const backend = this.backend;
    const tuner = this.tuner;
    if (!backend || !tuner) return;
    this.reconfiguring = true;
    console.info(
      `[HandTwin] hand inference ${this.inferMs.toFixed(0)}ms/frame — retuning to ${action.delegates[0]} · ${action.numHands} hand(s)`,
    );
    backend
      .configure(action)
      .then(
        () => tuner.applied(backend.delegate),
        (err) => {
          console.warn('[HandTwin] hand tracker retune failed', err);
          tuner.settle();
        },
      )
      .finally(() => {
        this.reconfiguring = false;
        this.inferMs = 0;
      });
  }

  private emitFrame() {
    this.frameListeners.forEach((fn) => fn());
  }

  private setStatus(status: TrackerStatus) {
    if (status === this.status) return;
    this.status = status;
    this.onStatus?.(status);
  }
}

export const handTracker = new HandTracker();
