// 손 추적 성능 적응기 — 목표 30 FPS (PRD 2.1) 를 기기 성능에 맞춰 확보한다.
//
// 내장 GPU 노트북에서는 3D 렌더링과 GPU 추론이 같은 GPU 를 나눠 써서 추론이 느려질 수 있고,
// 두 손 감지 모드는 손이 하나만 보일 때 매 프레임 손바닥 검출을 다시 돌려 비용이 크다.
// 실제 추론 시간을 재면서 다음 순서로 설정을 낮춘다:
//   ① GPU · 두 손  →  ② 한 손 추적  →  ③ CPU(WASM) 추론과 비교해 더 빠른 쪽 선택
export type Delegate = 'GPU' | 'CPU';

export interface TunerConfig {
  delegate: Delegate;
  numHands: number;
}

export interface TunerAction {
  delegates: Delegate[];
  numHands: number;
}

type Phase = 'initial' | 'single' | 'cpu' | 'settled';

const WINDOW = 30;
/** 랜드마커를 새로 만든 직후의 느린 프레임(셰이더 컴파일 등)은 측정에서 제외 */
const WARMUP = 6;

const median = (values: number[]) => {
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export class PerfTuner {
  phase: Phase;
  readonly config: TunerConfig;
  private samples: number[] = [];
  private skip = WARMUP;
  private gpuMedian = Infinity;
  private readonly targetMs: number;

  /**
   * @param initial 시작 설정
   * @param locked  true 면 측정만 하고 설정을 바꾸지 않는다 (URL 파라미터로 고정한 경우)
   * @param targetMs 추론 1회 목표 시간 — 기본 30ms (≈ 30 FPS)
   */
  constructor(initial: TunerConfig, locked = false, targetMs = 30) {
    this.config = { ...initial };
    this.phase = locked ? 'settled' : 'initial';
    this.targetMs = targetMs;
  }

  /**
   * 손이 보이는 프레임의 추론 시간을 넣는다.
   * @returns 설정을 바꿔야 하면 새 설정, 아니면 null
   */
  push(inferMs: number): TunerAction | null {
    if (this.phase === 'settled') return null;
    if (this.skip > 0) {
      this.skip--;
      return null;
    }
    this.samples.push(inferMs);
    if (this.samples.length < WINDOW) return null;
    const med = median(this.samples);
    this.samples = [];
    this.skip = WARMUP;

    if (this.phase === 'initial') {
      if (med <= this.targetMs) return this.settle();
      if (this.config.numHands > 1) {
        this.phase = 'single';
        this.config.numHands = 1;
        return this.action();
      }
      this.phase = 'single';
    }

    if (this.phase === 'single') {
      if (med <= this.targetMs || this.config.delegate === 'CPU') return this.settle();
      this.gpuMedian = med;
      this.phase = 'cpu';
      this.config.delegate = 'CPU';
      return this.action();
    }

    // phase === 'cpu': CPU 가 충분히 더 빠를 때만 유지
    this.phase = 'settled';
    if (med < this.gpuMedian * 0.9) return null;
    this.config.delegate = 'GPU';
    return this.action();
  }

  /** 재설정이 끝난 뒤 실제로 선택된 추론 장치를 알려 준다 */
  applied(delegate: Delegate) {
    if (delegate !== this.config.delegate) {
      // 요청한 장치를 만들 수 없었다 → 더 시도하지 않는다
      this.config.delegate = delegate;
      this.phase = 'settled';
    }
    this.samples = [];
    this.skip = WARMUP;
  }

  /** 재설정 실패 등으로 튜닝을 중단 */
  settle(): null {
    this.phase = 'settled';
    this.samples = [];
    return null;
  }

  private action(): TunerAction {
    const d = this.config.delegate;
    return { delegates: [d, d === 'GPU' ? 'CPU' : 'GPU'], numHands: this.config.numHands };
  }
}
