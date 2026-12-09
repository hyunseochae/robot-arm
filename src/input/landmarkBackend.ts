// 손 랜드마크 추론 백엔드.
//  1순위: Web Worker (OffscreenCanvas) — 렌더 루프와 분리
//  2순위: 메인 스레드 — 워커/OffscreenCanvas 를 쓸 수 없는 브라우저용 폴백
import type { Landmark } from './handProcessing';
import type { WorkerRequest, WorkerResponse } from './handWorker';
import type { LandmarkerConfig } from './landmarker';
import type { Delegate } from './perfTuner';

export type { Delegate };

export interface BackendOptions {
  /** 시도할 추론 장치 순서 */
  delegates: Delegate[];
  numHands: number;
}

export interface DetectResult {
  landmarks: Landmark[][];
  worldLandmarks: Landmark[][];
  /** 순수 추론 시간 (ms) */
  inferMs: number;
}

export interface LandmarkBackend {
  readonly kind: 'worker' | 'main';
  /** 실제로 선택된 추론 장치 */
  readonly delegate: Delegate;
  detect(video: HTMLVideoElement, timestamp: number): Promise<DetectResult>;
  /** 추론 장치(delegates[0])와 손 개수를 바꿔 추론 그래프를 다시 구성한다 */
  configure(options: BackendOptions): Promise<void>;
  dispose(): void;
}

const REMOTE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const INIT_TIMEOUT = 45_000;

let modelOrder: Promise<string[]> | null = null;

/** 같은 오리진에 모델 파일이 있으면 그것을, 없으면 공식 CDN 을 먼저 시도하도록 순서를 정한다 */
function resolveModelOrder(): Promise<string[]> {
  if (!modelOrder) {
    const local = new URL('models/hand_landmarker.task', document.baseURI).href;
    modelOrder = fetch(local, { method: 'HEAD' })
      .then((res) => {
        const type = res.headers.get('content-type') ?? '';
        // 개발 서버/SPA 호스팅은 없는 파일에도 index.html(200)을 돌려주므로 타입까지 확인한다
        return res.ok && !type.includes('text/html');
      })
      .catch(() => false)
      .then((hasLocal) => (hasLocal ? [local, REMOTE_MODEL_URL] : [REMOTE_MODEL_URL, local]));
  }
  return modelOrder;
}

async function buildConfig(options: BackendOptions, useModule: boolean): Promise<LandmarkerConfig> {
  return {
    wasmBase: new URL('mediapipe/wasm', document.baseURI).href,
    models: await resolveModelOrder(),
    numHands: options.numHands,
    delegates: options.delegates,
    useModule,
  };
}

type Pending = { resolve: (value: WorkerResponse) => void; reject: (reason: unknown) => void };
type RequestBody = WorkerRequest extends infer R
  ? R extends { id: number }
    ? Omit<R, 'id'>
    : never
  : never;

class WorkerBackend implements LandmarkBackend {
  readonly kind = 'worker' as const;
  delegate: Delegate = 'GPU';
  private readonly worker: Worker;
  private readonly pending = new Map<number, Pending>();
  private seq = 0;

  constructor() {
    this.worker = new Worker(new URL('./handWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.type === 'error') p.reject(new Error(msg.message));
      else p.resolve(msg);
    };
    this.worker.onerror = (e) => this.failAll(new Error(e.message || 'hand worker crashed'));
    this.worker.onmessageerror = () => this.failAll(new Error('hand worker message error'));
  }

  private failAll(err: Error) {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  private request(body: RequestBody, transfer: Transferable[] = []): Promise<WorkerResponse> {
    const id = ++this.seq;
    return new Promise<WorkerResponse>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...body, id } as WorkerRequest, transfer);
    });
  }

  async configure(options: BackendOptions): Promise<void> {
    const res = await this.request({
      type: 'options',
      delegate: options.delegates[0],
      numHands: options.numHands,
    });
    if (res.type === 'ready') this.delegate = res.delegate;
  }

  async init(options: BackendOptions): Promise<void> {
    let timer = 0;
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error('hand worker init timed out')), INIT_TIMEOUT);
    });
    try {
      const config = await buildConfig(options, true);
      const res = await Promise.race([this.request({ type: 'init', config }), timeout]);
      if (res.type === 'ready') this.delegate = res.delegate;
    } finally {
      window.clearTimeout(timer);
    }
  }

  async detect(video: HTMLVideoElement, timestamp: number): Promise<DetectResult> {
    const bitmap = await createImageBitmap(video);
    const res = await this.request({ type: 'frame', bitmap, timestamp }, [bitmap]);
    if (res.type !== 'result') throw new Error('unexpected worker response');
    return { landmarks: res.landmarks, worldLandmarks: res.worldLandmarks, inferMs: res.inferMs };
  }

  dispose() {
    this.failAll(new Error('hand worker disposed'));
    this.worker.terminate();
  }
}

class MainThreadBackend implements LandmarkBackend {
  readonly kind = 'main' as const;
  delegate: Delegate = 'GPU';
  private landmarker: import('@mediapipe/tasks-vision').HandLandmarker | null = null;

  async configure(options: BackendOptions): Promise<void> {
    if (!this.landmarker) throw new Error('landmarker is not initialised');
    await this.landmarker.setOptions({
      baseOptions: { delegate: options.delegates[0] },
      numHands: options.numHands,
    });
    this.delegate = options.delegates[0];
  }

  async init(options: BackendOptions): Promise<void> {
    const { createHandLandmarker } = await import('./landmarker');
    const created = await createHandLandmarker(await buildConfig(options, false));
    this.landmarker = created.landmarker;
    this.delegate = created.delegate;
  }

  detect(video: HTMLVideoElement, timestamp: number): Promise<DetectResult> {
    try {
      if (!this.landmarker) throw new Error('landmarker is not initialised');
      const t0 = performance.now();
      const r = this.landmarker.detectForVideo(video, timestamp);
      return Promise.resolve({
        landmarks: r.landmarks as Landmark[][],
        worldLandmarks: r.worldLandmarks as Landmark[][],
        inferMs: performance.now() - t0,
      });
    } catch (err) {
      return Promise.reject(err);
    }
  }

  dispose() {
    this.landmarker?.close();
    this.landmarker = null;
  }
}

export async function createLandmarkBackend(options: BackendOptions): Promise<LandmarkBackend> {
  const canUseWorker =
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap === 'function';
  if (canUseWorker) {
    let worker: WorkerBackend | null = null;
    try {
      worker = new WorkerBackend();
      await worker.init(options);
      return worker;
    } catch (err) {
      worker?.dispose();
      console.warn('[HandTwin] hand worker unavailable — falling back to main thread', err);
    }
  }
  const main = new MainThreadBackend();
  await main.init(options);
  return main;
}
