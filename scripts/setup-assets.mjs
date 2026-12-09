// 설치 후 자동 실행: MediaPipe WASM 런타임과 Hand Landmarker 모델을 public/ 아래로 가져와
// 외부 CDN 없이 같은 오리진에서 서빙할 수 있게 한다. (실패해도 앱은 CDN 경로로 폴백한다.)
import { cp, mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmDst = join(root, 'public', 'mediapipe', 'wasm');
const modelDst = join(root, 'public', 'models', 'hand_landmarker.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function copyWasm() {
  if (!(await exists(wasmSrc))) {
    console.warn('[setup-assets] @mediapipe/tasks-vision wasm 폴더를 찾지 못했습니다 — 건너뜁니다.');
    return;
  }
  await mkdir(wasmDst, { recursive: true });
  await cp(wasmSrc, wasmDst, { recursive: true });
  console.log('[setup-assets] MediaPipe WASM → public/mediapipe/wasm');
}

async function fetchModel() {
  if (await exists(modelDst)) {
    console.log('[setup-assets] hand_landmarker.task 이미 존재 — 건너뜁니다.');
    return;
  }
  try {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    await mkdir(dirname(modelDst), { recursive: true });
    await writeFile(modelDst, bytes);
    console.log(`[setup-assets] hand_landmarker.task 다운로드 완료 (${(bytes.length / 1e6).toFixed(1)} MB)`);
  } catch (err) {
    console.warn(
      `[setup-assets] 모델 다운로드 실패 (${err.message}) — 런타임에 CDN 경로로 폴백합니다.`,
    );
  }
}

await copyWasm();
await fetchModel();
