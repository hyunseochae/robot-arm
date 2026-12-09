import { describe, expect, it } from 'vitest';
import { HAND, WORKSPACE } from '../config';
import {
  calibrateScaleRef,
  createTrackState,
  emptySample,
  mapHandToWorkspace,
  selectPrimary,
  updatePinch,
  type Landmark,
} from './handProcessing';

const handAt = (cx: number, cy: number): Landmark[] =>
  Array.from({ length: 21 }, (_, i) => ({
    x: cx + ((i % 5) - 2) * 0.02,
    y: cy + (Math.floor(i / 5) - 2) * 0.02,
    z: 0,
  }));

describe('핀치 히스테리시스', () => {
  it('d < 0.045 에서 닫히고 d > 0.060 에서만 열린다', () => {
    const s = createTrackState();
    s.dSmooth = 0.1;
    const feed = (d: number, n = 8) => {
      let r = false;
      for (let i = 0; i < n; i++) r = updatePinch(s, d);
      return r;
    };
    expect(feed(0.08)).toBe(false);
    expect(feed(0.05)).toBe(false); // 닫힘 임계값보다 큼 → 여전히 열림
    expect(feed(0.03)).toBe(true);
    expect(feed(0.055)).toBe(true); // 경계 구간에서는 상태 유지
    expect(feed(0.07)).toBe(false);
    expect(feed(0.055)).toBe(false);
  });

  it('한 프레임짜리 튐으로는 놓지 않는다', () => {
    const s = createTrackState();
    for (let i = 0; i < 10; i++) updatePinch(s, 0.02);
    expect(s.pinched).toBe(true);
    updatePinch(s, 0.11); // 스파이크 1프레임
    expect(s.pinched).toBe(true);
    for (let i = 0; i < 5; i++) updatePinch(s, 0.02);
    expect(s.pinched).toBe(true);
  });
});

describe('EC-03 Primary Hand 고정', () => {
  it('두 번째 손이 나타나도 처음 잡은 손을 계속 추적한다', () => {
    const s = createTrackState();
    const dt = 1 / 30;
    expect(selectPrimary([handAt(0.3, 0.5)], s, 4 / 3, dt)).toBe(0);
    // 다른 손이 배열 앞쪽에 끼어들어도 가까운 쪽(원래 손)을 고른다
    expect(selectPrimary([handAt(0.8, 0.4), handAt(0.32, 0.5)], s, 4 / 3, dt)).toBe(1);
    expect(selectPrimary([handAt(0.34, 0.52), handAt(0.8, 0.4)], s, 4 / 3, dt)).toBe(0);
  });

  it('Primary 가 사라지면 일정 시간 Hold 한 뒤에야 다른 손으로 넘어간다', () => {
    const s = createTrackState();
    const dt = 1 / 30;
    selectPrimary([handAt(0.2, 0.5)], s, 4 / 3, dt);
    // 멀리 있는 다른 손만 남음 → 즉시 넘어가지 않는다
    expect(selectPrimary([handAt(0.85, 0.5)], s, 4 / 3, dt)).toBe(-1);
    let idx = -1;
    for (let i = 0; i < 30 && idx === -1; i++) idx = selectPrimary([handAt(0.85, 0.5)], s, 4 / 3, dt);
    expect(idx).toBe(0);
  });

  it('손이 없으면 -1 (EC-02)', () => {
    const s = createTrackState();
    expect(selectPrimary([], s, 4 / 3, 1 / 30)).toBe(-1);
  });
});

describe('좌표 매핑', () => {
  const opts = { depthScaleRef: HAND.depthScaleRef, invertDepth: false };

  it('화면 중앙·기준 거리 → 작업 공간 중앙', () => {
    const out = { x: 0, y: 0, z: 0 };
    mapHandToWorkspace({ ...emptySample(), present: true, x: 0.5, y: 0.5 }, opts, out);
    expect(out.x).toBeCloseTo(0, 6);
    expect(out.y).toBeCloseTo((WORKSPACE.yMin + WORKSPACE.yMax) / 2, 6);
    expect(out.z).toBeCloseTo(0, 6);
  });

  it('작업 공간 범위로 클램핑되고, 화면 위쪽이 높은 곳이다', () => {
    const out = { x: 0, y: 0, z: 0 };
    mapHandToWorkspace({ ...emptySample(), present: true, x: 1.2, y: -0.3, scale: 100 }, opts, out);
    expect(out.x).toBeCloseTo(WORKSPACE.xMax, 6);
    expect(out.y).toBeCloseTo(WORKSPACE.yMax, 6);
    expect(out.z).toBeCloseTo(WORKSPACE.zMin, 6); // 카메라에 가까울수록 화면 안쪽(-Z)
    mapHandToWorkspace({ ...emptySample(), present: true, x: 0, y: 1, scale: 0.01 }, opts, out);
    expect(out.x).toBeCloseTo(WORKSPACE.xMin, 6);
    expect(out.y).toBeCloseTo(WORKSPACE.yMin, 6);
    expect(out.z).toBeCloseTo(WORKSPACE.zMax, 6);
  });

  it('깊이 보정 후 현재 손 거리가 작업 구역 깊이(Z=1.2)에 대응한다', () => {
    for (const invertDepth of [false, true]) {
      const scale = 2.1;
      const ref = calibrateScaleRef(scale, invertDepth);
      const out = { x: 0, y: 0, z: 0 };
      mapHandToWorkspace(
        { ...emptySample(), present: true, scale },
        { depthScaleRef: ref, invertDepth },
        out,
      );
      expect(out.z).toBeCloseTo(1.2, 6);
    }
  });
});
