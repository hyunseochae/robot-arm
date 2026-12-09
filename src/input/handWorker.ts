// 손 랜드마크 추론 전용 Web Worker.
// 추론(수십 ms)이 메인 스레드를 막지 않으므로 3D 렌더링과 물리는 항상 화면 주사율로 돈다.
import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { createHandLandmarker, type LandmarkerConfig } from './landmarker';

export type WorkerRequest =
  | { type: 'init'; id: number; config: LandmarkerConfig }
  /** 추론 장치/손 개수 변경 — 랜드마커를 새로 만들지 않고 그래프만 다시 구성한다 */
  | { type: 'options'; id: number; delegate: 'GPU' | 'CPU'; numHands: number }
  | { type: 'frame'; id: number; bitmap: ImageBitmap; timestamp: number };

export type WorkerResponse =
  | { type: 'ready'; id: number; delegate: 'GPU' | 'CPU' }
  | {
      type: 'result';
      id: number;
      landmarks: Array<Array<{ x: number; y: number; z: number }>>;
      worldLandmarks: Array<Array<{ x: number; y: number; z: number }>>;
      inferMs: number;
    }
  | { type: 'error'; id: number; message: string };

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};

let landmarker: HandLandmarker | null = null;

ctx.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'init') {
      const created = await createHandLandmarker(msg.config);
      landmarker = created.landmarker;
      ctx.postMessage({ type: 'ready', id: msg.id, delegate: created.delegate });
      return;
    }

    if (!landmarker) throw new Error('landmarker is not initialised');

    if (msg.type === 'options') {
      // 모듈 워커에서는 WASM 로더를 두 번 불러올 수 없으므로(모듈 캐시) setOptions 로 재구성한다
      await landmarker.setOptions({
        baseOptions: { delegate: msg.delegate },
        numHands: msg.numHands,
      });
      ctx.postMessage({ type: 'ready', id: msg.id, delegate: msg.delegate });
      return;
    }

    const t0 = performance.now();
    let result;
    try {
      result = landmarker.detectForVideo(msg.bitmap, msg.timestamp);
    } finally {
      msg.bitmap.close();
    }
    ctx.postMessage({
      type: 'result',
      id: msg.id,
      landmarks: result.landmarks,
      worldLandmarks: result.worldLandmarks,
      inferMs: performance.now() - t0,
    });
  } catch (err) {
    ctx.postMessage({
      type: 'error',
      id: msg.id,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
