// MediaPipe 랜드마크 → 제어 신호 변환 (FR-01). 브라우저 API 에 의존하지 않는 순수 로직.
import { HAND, WORKSPACE } from '../config';

export interface Landmark {
  x: number;
  y: number;
  z: number;
}

/** 한 프레임에서 추출한 Primary Hand 의 제어 신호 */
export interface HandSample {
  present: boolean;
  /** 손바닥 기준점 (손목 0번과 중지 MCP 9번의 중점), 좌우 반전된 정규화 좌표 */
  x: number;
  y: number;
  /** 손 스케일: 화면 높이 정규화 거리 / 실제 거리(m). 카메라에 가까울수록 커진다. */
  scale: number;
  /** 정규화된 엄지(4)–검지(8) 끝 거리 d */
  pinchDistance: number;
  pinched: boolean;
}

export interface TrackState {
  hasPrimary: boolean;
  cx: number;
  cy: number;
  /** Primary Hand 를 놓친 누적 시간 (초) */
  lost: number;
  pinched: boolean;
  dSmooth: number | null;
  openStreak: number;
}

export const createTrackState = (): TrackState => ({
  hasPrimary: false,
  cx: 0,
  cy: 0,
  lost: 0,
  pinched: false,
  dSmooth: null,
  openStreak: 0,
});

export const emptySample = (): HandSample => ({
  present: false,
  x: 0.5,
  y: 0.5,
  scale: HAND.depthScaleRef,
  pinchDistance: 1,
  pinched: false,
});

const dist2 = (a: Landmark, b: Landmark, aspect: number) =>
  Math.hypot((a.x - b.x) * aspect, a.y - b.y);
const dist3 = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function bboxCenter(hand: Landmark[]): [number, number] {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of hand) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

/**
 * EC-03: 여러 손이 보여도 가장 먼저 추적된 손(Primary Hand)만 따라간다.
 * 직전 프레임의 바운딩 박스 중심에서 가장 가까운 손을 같은 손으로 간주한다.
 * @returns Primary Hand 의 인덱스, 없으면 -1
 */
export function selectPrimary(
  hands: Landmark[][],
  state: TrackState,
  aspect: number,
  dt: number,
): number {
  const loseOne = () => {
    state.lost += dt;
    if (state.lost > HAND.primaryLostTimeout) state.hasPrimary = false;
    return -1;
  };
  if (hands.length === 0) return loseOne();

  if (!state.hasPrimary) {
    const [cx, cy] = bboxCenter(hands[0]);
    state.hasPrimary = true;
    state.cx = cx;
    state.cy = cy;
    state.lost = 0;
    return 0;
  }

  let best = -1;
  let bestD = Infinity;
  let bestC: [number, number] = [0, 0];
  hands.forEach((hand, i) => {
    const c = bboxCenter(hand);
    const d = Math.hypot((c[0] - state.cx) * aspect, c[1] - state.cy);
    if (d < bestD) {
      bestD = d;
      best = i;
      bestC = c;
    }
  });
  // 손을 잠깐 놓쳤다가 다시 잡는 경우를 위해 놓친 시간만큼 허용 거리를 넓힌다
  const allowed = HAND.primaryMaxJump * (1 + state.lost * 4);
  if (bestD > allowed) return loseOne();
  state.cx = bestC[0];
  state.cy = bestC[1];
  state.lost = 0;
  return best;
}

/**
 * 핀치 히스테리시스: d < 0.045 → 집기, d > 0.060 → 놓기.
 * 들고 있던 블록을 한 프레임짜리 노이즈로 떨어뜨리지 않도록, 놓기는 2프레임 연속일 때만 확정한다.
 */
export function updatePinch(state: TrackState, d: number): boolean {
  state.dSmooth = state.dSmooth === null ? d : state.dSmooth + 0.6 * (d - state.dSmooth);
  const ds = state.dSmooth;
  if (!state.pinched) {
    if (ds < HAND.pinchClose) {
      state.pinched = true;
      state.openStreak = 0;
    }
  } else if (ds > HAND.pinchOpen) {
    state.openStreak += 1;
    if (state.openStreak >= 2) {
      state.pinched = false;
      state.openStreak = 0;
    }
  } else {
    state.openStreak = 0;
  }
  return state.pinched;
}

const SCALE_PAIRS: Array<[number, number]> = [
  [0, 5],
  [0, 9],
  [0, 17],
  [5, 17],
];

/**
 * Primary Hand 의 랜드마크에서 제어 신호를 추출한다.
 * @param image  정규화 이미지 랜드마크 21개
 * @param world  미터 단위 월드 랜드마크 21개 (없으면 2D 로 폴백)
 * @param aspect 영상 가로/세로 비
 */
export function extractSample(
  image: Landmark[],
  world: Landmark[] | undefined,
  aspect: number,
  state: TrackState,
  out: HandSample,
): HandSample {
  const wrist = image[0];
  const middleMcp = image[9];
  out.present = true;
  out.x = 1 - (wrist.x + middleMcp.x) / 2; // 좌우 반전(Mirroring)
  out.y = (wrist.y + middleMcp.y) / 2;

  const palm2d = Math.max(1e-4, dist2(wrist, middleMcp, aspect));

  // 깊이 추정: 같은 랜드마크 쌍의 (화면상 거리 / 실제 거리) 비율 → 손 기울기에 덜 민감하다
  let scale = palm2d / 0.09;
  if (world && world.length >= 21) {
    let img = 0;
    let wld = 0;
    for (const [a, b] of SCALE_PAIRS) {
      img += dist2(image[a], image[b], aspect);
      wld += Math.hypot(world[a].x - world[b].x, world[a].y - world[b].y);
    }
    if (wld > 1e-3) scale = img / wld;
  }
  out.scale = scale;

  // 핀치 거리: 손 크기로 정규화해 카메라와의 거리에 무관하게 같은 임계값을 쓴다
  let d: number;
  if (world && world.length >= 21) {
    const palm3d = Math.max(1e-4, dist3(world[0], world[9]));
    d = (dist3(world[4], world[8]) / palm3d) * HAND.refPalm;
  } else {
    d = (dist2(image[4], image[8], aspect) / palm2d) * HAND.refPalm;
  }
  out.pinchDistance = d;
  out.pinched = updatePinch(state, d);
  return out;
}

export interface MappingOptions {
  depthScaleRef: number;
  invertDepth: boolean;
}

const invLerp = (a: number, b: number, v: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));

/** 손 깊이 → [-1, 1]. +1 = 기준보다 카메라에 가까움 */
export function depthRatio(scale: number, scaleRef: number): number {
  const r = Math.log(Math.max(1e-6, scale) / scaleRef) / Math.log(HAND.depthRangeFactor);
  return Math.min(1, Math.max(-1, r));
}

/**
 * 정규화 비전 좌표 → 3D 작업 공간 월드 좌표 (PRD 2.2 Coordinate Mapping).
 *  - 화면 가로 x → X [-2.5, 2.5]
 *  - 화면 세로 y → Y [0.2, 3.0] (화면 위쪽이 높은 곳)
 *  - 손 스케일   → Z [-2.0, 2.0] (손을 화면 쪽으로 밀면 로봇도 화면 안쪽(-Z)으로 전진)
 */
export function mapHandToWorkspace(
  sample: HandSample,
  opts: MappingOptions,
  out: { x: number; y: number; z: number },
) {
  const tx = invLerp(HAND.activeX[0], HAND.activeX[1], sample.x);
  const ty = invLerp(HAND.activeY[0], HAND.activeY[1], sample.y);
  out.x = WORKSPACE.xMin + tx * (WORKSPACE.xMax - WORKSPACE.xMin);
  out.y = WORKSPACE.yMax - ty * (WORKSPACE.yMax - WORKSPACE.yMin);
  const ratio = depthRatio(sample.scale, opts.depthScaleRef) * (opts.invertDepth ? -1 : 1);
  const zMid = (WORKSPACE.zMin + WORKSPACE.zMax) / 2;
  const zHalf = (WORKSPACE.zMax - WORKSPACE.zMin) / 2;
  out.z = zMid - ratio * zHalf;
}

/** 깊이 영점 보정: 현재 손 거리가 작업 구역 중앙(Z = zTarget)에 대응하도록 기준 스케일을 계산 */
export function calibrateScaleRef(scale: number, invertDepth: boolean, zTarget = 1.2): number {
  const zHalf = (WORKSPACE.zMax - WORKSPACE.zMin) / 2;
  const ratio = (-zTarget / zHalf) * (invertDepth ? -1 : 1);
  return scale / Math.pow(HAND.depthRangeFactor, ratio);
}
