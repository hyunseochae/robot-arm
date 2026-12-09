// MediaPipe Hand Landmarker 생성 로직 — 메인 스레드와 Web Worker 양쪽에서 공유한다.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

export interface LandmarkerConfig {
  /** vision_wasm_internal.{js,wasm} 가 있는 디렉터리의 절대 URL */
  wasmBase: string;
  /** 시도할 모델 URL 목록 (앞에서부터) */
  models: string[];
  numHands: number;
  /** 시도할 추론 장치 순서 */
  delegates: Array<'GPU' | 'CPU'>;
  /** ES 모듈 워커에서는 importScripts 를 쓸 수 없으므로 모듈 빌드의 WASM 로더를 사용한다 */
  useModule: boolean;
}

/** 같은 오리진의 모델 → 공식 CDN, 지정한 추론 장치 순으로 시도해 처음 성공한 인스턴스를 돌려준다 */
export interface CreatedLandmarker {
  landmarker: HandLandmarker;
  delegate: 'GPU' | 'CPU';
}

export async function createHandLandmarker(cfg: LandmarkerConfig): Promise<CreatedLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(cfg.wasmBase, cfg.useModule);
  let lastError: unknown = null;
  let attempt = 0;
  for (const model of cfg.models) {
    for (const delegate of cfg.delegates) {
      // ES 모듈 로더는 한 번 import 되면 캐시되어 재실행되지 않는다(ModuleFactory 가 다시 설정되지 않음).
      // 재시도할 때는 URL 에 쿼리를 붙여 로더가 새로 평가되게 한다.
      const files =
        cfg.useModule && attempt > 0
          ? { ...fileset, wasmLoaderPath: `${fileset.wasmLoaderPath}?retry=${attempt}` }
          : fileset;
      attempt++;
      try {
        const landmarker = await HandLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: model, delegate },
          runningMode: 'VIDEO',
          numHands: cfg.numHands,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        return { landmarker, delegate };
      } catch (err) {
        lastError = err;
      }
    }
  }
  throw lastError ?? new Error('failed to create HandLandmarker');
}
