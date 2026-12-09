// 3-DOF (Base Yaw θ1, Shoulder Pitch θ2, Elbow Pitch θ3) 해석적 역기구학 솔버.
// 그리퍼는 항상 수평을 유지하므로, 손목 피벗 = TCP + (0, tcpDrop, 0) 을 2-링크 평면 문제로 푼다.
import { FLOOR_LIMIT_Y, ROBOT, WORKSPACE } from '../config';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface JointAngles {
  /** Base Yaw — atan2(X, Z). 0 이면 팔이 +Z 를 향한다. */
  theta1: number;
  /** Shoulder Pitch — 수평 기준 상완의 올림각 */
  theta2: number;
  /** Elbow Pitch — 상완 기준 전완의 상대각 (Elbow-up 해이므로 항상 ≤ 0) */
  theta3: number;
}

const { L1, L2, shoulderHeight, tcpDrop } = ROBOT;

/** PRD: 최대 팔 길이 (L1 + L2) × 0.95 */
export const MAX_REACH = (L1 + L2) * ROBOT.reachFactor;
/** 팔이 완전히 접히는 특이점 회피용 최소 거리 */
export const MIN_REACH = Math.abs(L1 - L2) + 0.4;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 높이에 따른 최소 수평 반경 — 낮을수록 베이스를 피해 크게, 높을수록 회전축 근처까지 허용 */
export function minRadiusAt(y: number): number {
  const t = clamp((y - ROBOT.keepOutLowY) / (ROBOT.keepOutHighY - ROBOT.keepOutLowY), 0, 1);
  const s = t * t * (3 - 2 * t);
  return ROBOT.baseKeepOutRadius + (ROBOT.axisMinRadius - ROBOT.baseKeepOutRadius) * s;
}

/**
 * 작업 반경 제한(Workspace Clamping).
 * 목표 좌표를 작업 공간 박스 → 바닥 한계 → 베이스 간섭 영역 → 최대 도달 거리 순으로 보정한다.
 * @returns 보정이 일어났으면 true
 */
export function clampTarget(input: Vec3Like, fallbackYaw: number, out: Vec3Like): boolean {
  let x = clamp(input.x, WORKSPACE.xMin, WORKSPACE.xMax);
  const y = clamp(input.y, FLOOR_LIMIT_Y, WORKSPACE.yMax);
  let z = clamp(input.z, WORKSPACE.zMin, WORKSPACE.zMax);

  let r = Math.hypot(x, z);
  let dirX: number;
  let dirZ: number;
  if (r < 1e-5) {
    dirX = Math.sin(fallbackYaw);
    dirZ = Math.cos(fallbackYaw);
  } else {
    dirX = x / r;
    dirZ = z / r;
  }

  // 손목 피벗의 숄더 기준 높이
  const h = y + tcpDrop - shoulderHeight;
  const rMax = Math.sqrt(Math.max(0, MAX_REACH * MAX_REACH - h * h));
  let rMin = minRadiusAt(y);
  if (Math.abs(h) < MIN_REACH) {
    rMin = Math.max(rMin, Math.sqrt(MIN_REACH * MIN_REACH - h * h));
  }
  rMin = Math.min(rMin, rMax);

  if (r > rMax) r = rMax;
  if (r < rMin) r = rMin;
  x = dirX * r;
  z = dirZ * r;

  const changed =
    Math.abs(x - input.x) > 1e-6 || Math.abs(y - input.y) > 1e-6 || Math.abs(z - input.z) > 1e-6;
  out.x = x;
  out.y = y;
  out.z = z;
  return changed;
}

/**
 * 해석적 IK: θ1 = atan2(X, Z), 이후 수직 평면의 2-링크를 코사인 법칙으로 푼다 (Elbow-up).
 * target 은 clampTarget 을 거친 도달 가능 좌표라고 가정하지만, 수치 오차에 대비해 내부에서도 클램프한다.
 */
export function solveIK(target: Vec3Like, fallbackYaw: number, out?: JointAngles): JointAngles {
  const res = out ?? { theta1: 0, theta2: 0, theta3: 0 };
  const r = Math.hypot(target.x, target.z);
  const theta1 = r > 1e-5 ? Math.atan2(target.x, target.z) : fallbackYaw;
  const h = target.y + tcpDrop - shoulderHeight;

  const d = clamp(Math.hypot(r, h), Math.abs(L1 - L2) + 1e-4, L1 + L2 - 1e-4);
  const cosElbow = clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
  const bend = Math.acos(cosElbow); // 0 = 완전히 편 상태
  const theta3 = -bend;
  const theta2 = Math.atan2(h, r) + Math.atan2(L2 * Math.sin(bend), L1 + L2 * Math.cos(bend));

  res.theta1 = theta1;
  res.theta2 = theta2;
  res.theta3 = theta3;
  return res;
}

export interface FKResult {
  elbow: Vec3Like;
  wrist: Vec3Like;
  tcp: Vec3Like;
}

/** 순기구학 — 관절각으로부터 엘보/손목/TCP 월드 좌표 계산 (검증 및 렌더링 보조용) */
export function forwardKinematics(a: JointAngles): FKResult {
  const sx = Math.sin(a.theta1);
  const sz = Math.cos(a.theta1);
  const r1 = L1 * Math.cos(a.theta2);
  const y1 = shoulderHeight + L1 * Math.sin(a.theta2);
  const r2 = r1 + L2 * Math.cos(a.theta2 + a.theta3);
  const y2 = y1 + L2 * Math.sin(a.theta2 + a.theta3);
  return {
    elbow: { x: sx * r1, y: y1, z: sz * r1 },
    wrist: { x: sx * r2, y: y2, z: sz * r2 },
    tcp: { x: sx * r2, y: y2 - tcpDrop, z: sz * r2 },
  };
}

/** 각도 차이를 (-π, π] 로 정규화 */
export function wrapAngle(a: number): number {
  let v = a % (Math.PI * 2);
  if (v > Math.PI) v -= Math.PI * 2;
  if (v <= -Math.PI) v += Math.PI * 2;
  return v;
}
