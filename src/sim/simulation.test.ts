// 헤드리스 통합 테스트: 키보드 입력만으로 각 스테이지를 실제 물리 엔진 위에서 클리어해 본다.
import { describe, expect, it } from 'vitest';
import { Simulation, type ClearResult } from './simulation';

const DT = 1 / 60;

function seeded(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clearKeys(sim: Simulation) {
  const k = sim.keys;
  k.forward = k.back = k.left = k.right = k.up = k.down = k.slow = false;
}

function wait(sim: Simulation, seconds: number) {
  clearKeys(sim);
  for (let i = 0; i < Math.round(seconds / DT); i++) sim.update(DT);
}

/** 키 입력만으로 목표 좌표까지 이동 (null 인 축은 무시) */
function moveTo(sim: Simulation, x: number | null, y: number | null, z: number | null) {
  const tol = 0.012;
  let stalled = 0;
  for (let i = 0; i < 1200; i++) {
    const bx = sim.target.x;
    const by = sim.target.y;
    const bz = sim.target.z;
    const ex = x === null ? 0 : x - sim.target.x;
    const ey = y === null ? 0 : y - sim.target.y;
    const ez = z === null ? 0 : z - sim.target.z;
    if (Math.abs(ex) < tol && Math.abs(ey) < tol && Math.abs(ez) < tol) break;
    const k = sim.keys;
    k.slow = Math.max(Math.abs(ex), Math.abs(ey), Math.abs(ez)) < 0.12;
    k.right = ex > tol;
    k.left = ex < -tol;
    k.back = ez > tol;
    k.forward = ez < -tol;
    k.up = ey > tol;
    k.down = ey < -tol;
    sim.update(DT);
    // 클램핑에 막혀 더 이상 움직이지 않으면 중단
    const moved =
      Math.abs(sim.target.x - bx) + Math.abs(sim.target.y - by) + Math.abs(sim.target.z - bz);
    stalled = moved < 1e-6 ? stalled + 1 : 0;
    if (stalled > 20) break;
  }
  clearKeys(sim);
}

function blockPos(sim: Simulation, id: string) {
  const b = sim.physics.blocks.find((x) => x.def.id === id);
  if (!b) throw new Error(`block ${id} not found`);
  return b.body.position;
}

/** 블록 위로 이동 → 하강 → 집기 → 들어올리기 */
function pick(sim: Simulation, id: string, carryY = 1.0) {
  const p = blockPos(sim, id);
  moveTo(sim, null, carryY, null);
  moveTo(sim, p.x, null, p.z);
  moveTo(sim, null, Math.max(0.16, p.y), null);
  sim.toggleGripper();
  wait(sim, 0.25);
  expect(sim.gripperState).toBe('GRASPED');
  moveTo(sim, null, carryY, null);
}

/** 지정 위치로 운반 → 하강 → 놓기 → 상승 */
function place(sim: Simulation, x: number, z: number, releaseY: number, carryY = 1.0) {
  moveTo(sim, x, null, z);
  moveTo(sim, null, releaseY, null);
  wait(sim, 0.15);
  sim.toggleGripper();
  wait(sim, 0.3);
  expect(sim.gripperState).toBe('OPEN');
  moveTo(sim, null, carryY, null);
}

describe('Simulation — 키보드 폴백으로 미션 수행', () => {
  it('Stage 1: 큐브를 집어 목표 존에 내려놓으면 1초 뒤 클리어된다', () => {
    const sim = new Simulation(seeded(1));
    let result: ClearResult | null = null;
    sim.onCleared = (r) => (result = r);
    sim.loadStage('stage1');
    expect(sim.status).toBe('ready');
    wait(sim, 0.5);

    pick(sim, 's1-cube');
    expect(sim.status).toBe('running');
    // 들어 올린 큐브가 그리퍼를 따라온다
    const p = blockPos(sim, 's1-cube');
    expect(p.y).toBeGreaterThan(0.8);
    expect(Math.hypot(p.x - sim.target.x, p.z - sim.target.z)).toBeLessThan(0.05);

    const zone = sim.layout.zones[0];
    place(sim, zone.center[0], zone.center[1], 0.22);
    wait(sim, 2.0);

    expect(sim.status).toBe('cleared');
    expect(result).not.toBeNull();
    expect(result!.stageId).toBe('stage1');
    expect(result!.time).toBeGreaterThan(1);
    const q = blockPos(sim, 's1-cube');
    expect(Math.hypot(q.x - zone.center[0], q.z - zone.center[1])).toBeLessThan(0.2);
    expect(q.y).toBeCloseTo(0.2, 1);
  });

  it('Stage 2: 큰 큐브 위에 작은 큐브를 쌓고 2초 유지하면 클리어된다', () => {
    const sim = new Simulation(seeded(2));
    let result: ClearResult | null = null;
    sim.onCleared = (r) => (result = r);
    sim.loadStage('stage2');
    wait(sim, 0.5);
    const zone = sim.layout.zones[0];

    pick(sim, 's2-base', 1.2);
    place(sim, zone.center[0], zone.center[1], 0.27, 1.4);
    wait(sim, 0.5);
    expect(sim.evaluation.done).toBe(1);

    pick(sim, 's2-top', 1.4);
    const base = blockPos(sim, 's2-base');
    place(sim, base.x, base.z, 0.5 + 0.17 + 0.02, 1.4);
    wait(sim, 3.0);

    const top = blockPos(sim, 's2-top');
    expect(top.y).toBeCloseTo(0.67, 1);
    expect(sim.status).toBe('cleared');
    expect(result).not.toBeNull();
  });

  it('Stage 3: 색상별로 트레이에 분류하면 클리어된다', () => {
    const sim = new Simulation(seeded(3));
    let result: ClearResult | null = null;
    sim.onCleared = (r) => (result = r);
    sim.loadStage('stage3');
    wait(sim, 0.5);

    const slots: Record<string, Array<[number, number]>> = {
      red: [
        [-0.25, -0.2],
        [0.25, 0.2],
      ],
      blue: [
        [-0.25, -0.2],
        [0.25, 0.2],
      ],
    };
    for (const block of [...sim.physics.blocks]) {
      const tag = block.def.tag as 'red' | 'blue';
      const tray = sim.layout.trays.find((t) => t.tag === tag)!;
      const [ox, oz] = slots[tag].shift()!;
      pick(sim, block.def.id);
      place(sim, tray.center[0] + ox, tray.center[1] + oz, 0.26);
    }
    wait(sim, 1.0);
    expect(sim.evaluation.done).toBe(4);
    expect(sim.status).toBe('cleared');
    expect(result!.time).toBeLessThan(60);
  });

  it('Stage 3: 60초가 지나면 실패 처리된다', () => {
    const sim = new Simulation(seeded(4));
    let failed = false;
    sim.onFailed = () => (failed = true);
    sim.loadStage('stage3');
    sim.toggleGripper(); // 타이머 시작
    wait(sim, 61);
    expect(sim.status).toBe('failed');
    expect(failed).toBe(true);
  });

  it('EC-04: 작업대 밖으로 떨어진 블록은 스폰 위치로 리스폰된다', () => {
    const sim = new Simulation(seeded(5));
    let respawned = 0;
    sim.onRespawn = () => respawned++;
    sim.loadStage('stage1');
    const body = sim.physics.blocks[0].body;
    body.position.set(5, 0.5, 0); // 테이블 밖
    wait(sim, 2.0);
    expect(respawned).toBe(1);
    expect(body.position.x).toBeCloseTo(-1.4, 1);
    expect(body.position.y).toBeCloseTo(0.2, 1);
  });

  it('그리퍼는 블록 위로 내려와도 블록을 짓누르지 않는다', () => {
    const sim = new Simulation(seeded(6));
    sim.loadStage('stage1');
    const p = blockPos(sim, 's1-cube');
    // 한쪽 핑거가 큐브 윗면에 걸리도록 어긋나게 접근
    moveTo(sim, p.x + 0.45, 1.0, p.z);
    moveTo(sim, null, 0.15, null);
    wait(sim, 0.5);
    // 핑거 끝(TCP - 0.15)이 큐브 윗면(0.4) 위에서 멈춘다
    expect(sim.target.y).toBeGreaterThan(0.4 + 0.15);
    const q = blockPos(sim, 's1-cube');
    expect(q.y).toBeCloseTo(0.2, 2);
    expect(Math.hypot(q.x - -1.4, q.z - 1.2)).toBeLessThan(0.02);
  });

  it('EC-02: 손이 사라져도 목표 좌표와 그리퍼 상태를 유지한다', () => {
    const sim = new Simulation(seeded(7));
    sim.loadStage('sandbox');
    sim.setControlMode('webcam');
    const hand = { present: true, x: 0.6, y: 0.5, scale: 2.4, pinchDistance: 0.1, pinched: false };
    sim.hand = hand;
    for (let i = 0; i < 180; i++) sim.update(DT);
    const before = { ...sim.target };
    expect(before.x).toBeGreaterThan(0.2);

    hand.pinched = true;
    for (let i = 0; i < 10; i++) sim.update(DT);
    expect(sim.gripperClosed).toBe(true);

    hand.present = false;
    hand.pinched = false;
    for (let i = 0; i < 120; i++) sim.update(DT);
    expect(sim.gripperClosed).toBe(true);
    expect(sim.target.x).toBeCloseTo(before.x, 2);
    expect(sim.target.y).toBeCloseTo(before.y, 2);
  });
});
