import { describe, expect, it } from 'vitest';
import { FLOOR_LIMIT_Y, ROBOT, WORKSPACE } from '../config';
import { MAX_REACH, clampTarget, forwardKinematics, minRadiusAt, solveIK } from './ik';

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('IK solver', () => {
  it('FK(IK(target)) 가 클램프된 목표와 일치한다', () => {
    const rnd = mulberry32(42);
    for (let i = 0; i < 2000; i++) {
      const raw = {
        x: -4 + rnd() * 8,
        y: -1 + rnd() * 5,
        z: -4 + rnd() * 8,
      };
      const t = { x: 0, y: 0, z: 0 };
      clampTarget(raw, 0, t);
      const a = solveIK(t, 0);
      const fk = forwardKinematics(a);
      expect(fk.tcp.x).toBeCloseTo(t.x, 5);
      expect(fk.tcp.y).toBeCloseTo(t.y, 5);
      expect(fk.tcp.z).toBeCloseTo(t.z, 5);
    }
  });

  it('θ1 = atan2(X, Z), Elbow-up 해 (θ3 ≤ 0)', () => {
    const a = solveIK({ x: 1, y: 1, z: 1 }, 0);
    expect(a.theta1).toBeCloseTo(Math.PI / 4, 6);
    expect(a.theta3).toBeLessThanOrEqual(0);
    const fk = forwardKinematics(a);
    // 엘보가 손목보다 위쪽으로 꺾인다
    expect(fk.elbow.y).toBeGreaterThan(ROBOT.shoulderHeight);
  });

  it('최대 도달 거리 (L1+L2)×0.95 를 넘지 않는다', () => {
    const rnd = mulberry32(7);
    for (let i = 0; i < 1000; i++) {
      const raw = { x: -6 + rnd() * 12, y: rnd() * 6, z: -6 + rnd() * 12 };
      const t = { x: 0, y: 0, z: 0 };
      clampTarget(raw, 0, t);
      const h = t.y + ROBOT.tcpDrop - ROBOT.shoulderHeight;
      const d = Math.hypot(Math.hypot(t.x, t.z), h);
      expect(d).toBeLessThanOrEqual(MAX_REACH + 1e-6);
    }
  });

  it('바닥(Y < 0.15) 아래와 작업 공간 밖 목표를 경계로 보정한다', () => {
    const t = { x: 0, y: 0, z: 0 };
    const changed = clampTarget({ x: 1.0, y: -3, z: 1.0 }, 0, t);
    expect(changed).toBe(true);
    expect(t.y).toBeCloseTo(FLOOR_LIMIT_Y, 9);

    clampTarget({ x: 99, y: 1, z: 0.5 }, 0, t);
    expect(t.x).toBeLessThanOrEqual(WORKSPACE.xMax);
    clampTarget({ x: 0.2, y: 1, z: 99 }, 0, t);
    expect(t.z).toBeLessThanOrEqual(WORKSPACE.zMax);
  });

  it('도달 가능한 목표는 건드리지 않는다', () => {
    const t = { x: 0, y: 0, z: 0 };
    const changed = clampTarget({ x: 1.2, y: 0.8, z: 1.1 }, 0, t);
    expect(changed).toBe(false);
    expect(t).toEqual({ x: 1.2, y: 0.8, z: 1.1 });
  });

  it('베이스 회전축 근처 목표는 최소 반경 밖으로 밀어낸다', () => {
    const t = { x: 0, y: 0, z: 0 };
    clampTarget({ x: 0, y: 0.5, z: 0 }, Math.PI / 2, t);
    expect(Math.hypot(t.x, t.z)).toBeGreaterThanOrEqual(minRadiusAt(0.5) - 1e-9);
    // 방향을 알 수 없으면 직전 Yaw 방향으로 밀어낸다
    expect(t.x).toBeGreaterThan(0);
    expect(Math.abs(t.z)).toBeLessThan(1e-9);
  });
});
